import { request } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { BlindSignature, ElGamal, Disjunctive, Ristretto, Schnorr, Threshold } from '@ovote/crypto';
import { toB64Url } from '@ovote/shared';
import { buildServer } from './server.js';
import { loadConfig } from './config.js';

const size = Number(process.env['OVOTE_TEST_VOTERS'] ?? 1);
const concurrency = Number(process.env['OVOTE_TEST_CONCURRENCY'] ?? 1);
if (![size, concurrency].every(n => Number.isInteger(n) && n >= 1 && n <= 5000) || concurrency > size) {
  throw new Error('Expected 1 <= concurrency <= voters <= 5000');
}

async function pool<T>(limit: number, work: (index: number) => Promise<T>) {
  let next = 0;
  const results: T[] = [];
  await Promise.all(Array.from({ length: Math.min(size, limit) }, async () => {
    while (next < size) {
      const i = next++;
      results[i] = await work(i);
    }
  }));
  return results;
}

describe.each(process.env['OVOTE_FABRIC_REHEARSAL'] === '1' ? ['fabric'] : ['memory', 'sqlite'])('API %s end-to-end: create agenda -> issue credential -> cast ballot -> close -> tally', (driver) => {
  let tmp: string;
  let app: FastifyInstance;
  const codes = new Map<string, string>();

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'ovote-api-test-'));
    const dbPath = join(tmp, 'test.sqlite');
    const config = loadConfig({
      ...Object.fromEntries(Object.entries(process.env).filter(([k]) => driver === 'fabric' && k.startsWith('OVOTE_FABRIC_'))),
      OVOTE_CHAIN_DRIVER: driver,
      OVOTE_API_PORT: '0',
      OVOTE_DB_PATH: dbPath,
      OVOTE_LOG_LEVEL: 'error',
      OVOTE_BLIND_RSA_MODULUS: '2048',
      OVOTE_ADMIN_BOOTSTRAP_EMAIL: 'admin@example.test',
    } as NodeJS.ProcessEnv);
    app = await buildServer({ config, mailer: { async sendOtp(email, code) { codes.set(email, code); } } });
  }, 30_000);

  afterAll(async () => {
    await app.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  async function login(email: string, remoteAddress = '127.0.0.1'): Promise<string> {
    const reqRes = await app.inject({
      method: 'POST',
      remoteAddress,
      url: '/auth/otp/request',
      payload: { email },
    });
    expect(reqRes.statusCode).toBe(202);
    const lastOtp = codes.get(email);
    expect(lastOtp).toBeTruthy();
    const verifyRes = await app.inject({
      method: 'POST',
      remoteAddress,
      url: '/auth/otp/verify',
      payload: { email, code: lastOtp },
    });
    expect(verifyRes.statusCode).toBe(200);
    const body = verifyRes.json() as { sessionToken: string };
    return body.sessionToken;
  }

  it('runs the full ballot lifecycle', async () => {
    expect((await app.inject({url: `/agendas/${randomUUID()}`})).statusCode).toBe(404);
    // 1) Admin bootstrap → log in as admin
    const adminToken = await login('admin@example.test');

    // 2) Trustees: generate t-of-n threshold key with trusted dealer
    const { publicParams, shares } = Threshold.trustedDealerKeygen(2, 3);
    const agendaCreateRes = await app.inject({
      method: 'POST',
      url: '/agendas',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        title: 'Test Election',
        description: 'vitest',
        openAt: new Date(Date.now() - 60_000).toISOString(),
        closeAt: new Date(Date.now() + 60 * 60_000).toISOString(),
        options: [
          { id: 'alice', label: 'Alice' },
          { id: 'bob', label: 'Bob' },
        ],
        key: {
          groupPk: Ristretto.pointToB64Url(publicParams.groupPk),
          threshold: publicParams.threshold,
          n: publicParams.n,
          trustees: publicParams.shares.map((s) => ({
            index: s.index,
            pk: Ristretto.pointToB64Url(s.pk),
          })),
        },
      },
    });
    expect(agendaCreateRes.statusCode).toBe(201);
    const agenda = agendaCreateRes.json() as { id: string; registrarBlindPk: string };

    const auth = { authorization: `Bearer ${adminToken}` };
    const open = () => app.inject({ method: 'POST', url: `/agendas/${agenda.id}/open`, headers: auth });
    expect((await open()).statusCode).toBe(409);
    const ambiguous = await app.inject({method: 'POST', url: `/agendas/${agenda.id}/eligibility`, headers: auth,
      payload: { emails: ['case@example.test', 'Case@example.test'] }});
    expect(ambiguous.statusCode).toBe(409);
    expect((await open()).statusCode).toBe(409); // first insertion rolled back too

    // 3) Admin adds a voter to eligibility (must happen while draft — once
    //    the agenda is open the eligibility roster is frozen).
    const emails = Array.from({length: size}, () => `voter-${randomUUID()}@example.test`);
    const eligRes = await app.inject({
      method: 'POST',
      url: `/agendas/${agenda.id}/eligibility`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { emails },
    });
    expect(eligRes.statusCode).toBe(200);

    // 3b) Adding eligibility after open must be rejected
    const openRes = await app.inject({
      method: 'POST',
      url: `/agendas/${agenda.id}/open`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(openRes.statusCode).toBe(200);

    const lateEligRes = await app.inject({
      method: 'POST',
      url: `/agendas/${agenda.id}/eligibility`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { emails: [`late-${randomUUID()}@example.test`] },
    });
    expect(lateEligRes.statusCode).toBe(409);

    const address = (i: number) => `127.1.${Math.floor(i/250)}.${i%250+1}`;
    expect((await app.inject({url: `/ballots/${agenda.id}`})).json()).toEqual({ballots: []});
    const prep = performance.now();
    const ballots = await pool(12, async i => {
      const remoteAddress = address(i);
      // 5) Voter logs in
      const voterToken = await login(emails[i]!, remoteAddress);

      // 6) Voter gets registrar's blind-signing public key from the agenda
      const registrarPk = await BlindSignature.importPublicKey(agenda.registrarBlindPk);

      // 7) Voter prepares a random credential token, blinds, asks registrar to sign
      const rawNonce = new Uint8Array(32);
      globalThis.crypto.getRandomValues(rawNonce);
      const preparedNonce = BlindSignature.prepareMessage(rawNonce);
      const { blindedMsg, inv } = await BlindSignature.blindMessage(registrarPk, preparedNonce);

      const signRes = await app.inject({
        method: 'POST',
        remoteAddress,
        url: '/credentials/blind-sign',
        headers: { authorization: `Bearer ${voterToken}` },
        payload: {
          agendaId: agenda.id,
          blindedMessage: toB64Url(blindedMsg),
        },
      });
      expect(signRes.statusCode).toBe(200);
      const { blindSignature } = signRes.json() as { blindSignature: string };

      // 8) Voter unblinds to get a valid signature on preparedNonce
      const blindSig = new Uint8Array(Buffer.from(blindSignature.replaceAll('-', '+').replaceAll('_', '/'), 'base64'));
      const signature = await BlindSignature.finalize(registrarPk, preparedNonce, blindSig, inv);

      // 9) Voter builds ballot: alternate between Alice and Bob
      const agendaRes = await app.inject({ method: 'GET', url: `/agendas/${agenda.id}` });
      const fetched = agendaRes.json() as { key: { groupPk: string } };
      const groupPkPoint = Ristretto.pointFromB64Url(fetched.key.groupPk);
      const pts = Disjunctive.zeroOrOneMessagePoints();

      const aliceVote = i % 2 === 0 ? 1 : 0;
      const bobVote = 1 - aliceVote;
      const aliceEnc = ElGamal.encryptPoint(groupPkPoint, pts[aliceVote]!);
      const bobEnc = ElGamal.encryptPoint(groupPkPoint, pts[bobVote]!);

      const aliceProof = Disjunctive.proveMembership({
        domain: 'ballot',
        pk: groupPkPoint,
        ct: aliceEnc.ct,
        messagePoints: pts,
        actualIndex: aliceVote,
        randomness: aliceEnc.r,
      });
      const bobProof = Disjunctive.proveMembership({
        domain: 'ballot',
        pk: groupPkPoint,
        ct: bobEnc.ct,
        messagePoints: pts,
        actualIndex: bobVote,
        randomness: bobEnc.r,
      });

      const ballotId = randomUUID();
      const sumR = Ristretto.scalarAdd(aliceEnc.r, bobEnc.r);
      const sumC1 = Ristretto.pointAdd(aliceEnc.ct.c1, bobEnc.ct.c1);
      const sumC2 = Ristretto.pointAdd(aliceEnc.ct.c2, bobEnc.ct.c2);
      const sumC2MinusOne = Ristretto.pointSub(sumC2, Ristretto.basePointMul(1n));
      const sumProof = Schnorr.proveEqualityOfDiscreteLogs({
        domain: `ballot-sum:${agenda.id}`,
        x: sumR,
        g1: Ristretto.BASE,
        h1: sumC1,
        g2: groupPkPoint,
        h2: sumC2MinusOne,
      });

      const ballot = {
        id: ballotId,
        agendaId: agenda.id,
        options: [
          {
            optionId: 'alice',
            ciphertext: {
              c1: Ristretto.pointToB64Url(aliceEnc.ct.c1),
              c2: Ristretto.pointToB64Url(aliceEnc.ct.c2),
            },
            proof: aliceProof.parts,
          },
          {
            optionId: 'bob',
            ciphertext: {
              c1: Ristretto.pointToB64Url(bobEnc.ct.c1),
              c2: Ristretto.pointToB64Url(bobEnc.ct.c2),
            },
            proof: bobProof.parts,
          },
        ],
        sumProof,
        credential: {
          nonce: toB64Url(preparedNonce),
          signature: toB64Url(signature),
        },
        castAt: new Date().toISOString(),
        transcript: '{}',
      };

      return ballot;
    });
    const ballot = ballots[0]!;
    const prepMs = Math.round(performance.now() - prep);
    if (size === 1 && process.env['OVOTE_TEST_RACE'] === '1') {
      const attempts = await Promise.all(Array.from({length: 10}, (_, i) =>
        app.inject({method: 'POST', url: '/ballots', remoteAddress: address(i), payload: ballot})));
      const statuses = attempts.map(r => r.statusCode).sort();
      console.log('Concurrent retries', statuses);
      expect(statuses).toEqual([201, ...Array(9).fill(409)]);
    } else if (size === 1) {
      expect((await app.inject({ method: 'POST', url: '/ballots', payload: ballot })).statusCode).toBe(201);
    } else {
      // Linux loopback only. Each synthetic voter has a distinct client IP.
      const base = await app.listen({ host: '127.0.0.1', port: 0 });
      const start = performance.now();
      const samples = await pool(concurrency, async i => {
        const t = performance.now();
        const status = await new Promise<number>((resolve, reject) => {
          const req = request(base + '/ballots', {
            method: 'POST', agent: false, localAddress: address(i),
            headers: { 'content-type': 'application/json' },
          }, res => {
            res.on('end', () => resolve(res.statusCode!)).on('error', reject);
            res.resume();
          });
          req.on('error', reject).setTimeout(120000, () => req.destroy(new Error('timeout')));
          req.end(JSON.stringify(ballots[i]));
        });
        return {status, ms: performance.now() - t};
      });
      const elapsed = performance.now() - start;
      const times = samples.map(x => x.ms).sort((a,b) => a-b);
      const percentile = (p: number) => Math.round(times[Math.ceil(p * size)-1]!);
      const ok = samples.filter(x => x.status === 201).length;
      console.log(JSON.stringify({driver, agenda: agenda.id, size, concurrency, prepMs, ok,
        statuses: Object.fromEntries([...new Set(samples.map(x => x.status))].map(status =>
          [status, samples.filter(x => x.status === status).length])),
        ms: Math.round(elapsed), tps: +(ok * 1000 / elapsed).toFixed(2),
        p50: percentile(.5), p95: percentile(.95), p99: percentile(.99), max: percentile(1)}));
      expect(ok).toBe(size);
    }

    if (driver === 'sqlite') {
      await app.close();
      app = await buildServer({config: loadConfig({
        OVOTE_CHAIN_DRIVER: driver, OVOTE_DB_PATH: join(tmp, 'test.sqlite'), OVOTE_LOG_LEVEL: 'error',
      }), mailer: { async sendOtp(_email, code) { codes.set(_email, code); } }});
    }
    // 10) Duplicate cast rejected
    const dupRes = await app.inject({
      method: 'POST',
      url: '/ballots',
      payload: { ...ballot, id: randomUUID() },
    });
    expect(dupRes.statusCode).toBe(409);

    // 11) List ballots — exactly the submitted IDs
    const listRes = await app.inject({ method: 'GET', url: `/ballots/${agenda.id}` });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().ballots.map((b: {id:string}) => b.id).sort())
      .toEqual(ballots.map(b => b.id).sort());

    // 12) Admin closes agenda
    const closeRes = await app.inject({
      method: 'POST',
      url: `/agendas/${agenda.id}/close`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(closeRes.statusCode).toBe(200);

    // 13) Register two trustees and promote them via the admin API (so the
    //     role-management endpoint is exercised end-to-end rather than us
    //     poking the DB directly).
    const trusteeEmails = [`t1-${randomUUID()}@example.test`, `t2-${randomUUID()}@example.test`];
    const trusteeTokens: string[] = [];
    for (const email of trusteeEmails) {
      trusteeTokens.push(await login(email));
    }
    for (const email of trusteeEmails) {
      const roleRes = await app.inject({
        method: 'POST',
        url: '/admin/voters/role',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { email, role: 'trustee' },
      });
      expect(roleRes.statusCode).toBe(200);
    }

    // Non-admin hitting the admin endpoint must be rejected
    const forbiddenRes = await app.inject({
      method: 'POST',
      url: '/admin/voters/role',
      headers: { authorization: `Bearer ${trusteeTokens[0]}` },
      payload: { email: trusteeEmails[1], role: 'voter' },
    });
    expect(forbiddenRes.statusCode).toBe(403);

    // 14) GET aggregate — public endpoint, returns the homomorphic sum of
    //     ciphertexts per option for the alternating synthetic votes.
    const aggRes = await app.inject({ method: 'GET', url: `/agendas/${agenda.id}/aggregate` });
    expect(aggRes.statusCode).toBe(200);
    const aggregate = (aggRes.json() as {
      options: { optionId: string; c1: string; c2: string }[];
    }).options;
    expect(aggregate).toHaveLength(2);

    // 15) Each trustee computes and submits decryption shares for every option
    for (let i = 0; i < 2; i++) {
      const trusteeShare = shares[i]!;
      for (const a of aggregate) {
        const ct = {
          c1: Ristretto.pointFromB64Url(a.c1),
          c2: Ristretto.pointFromB64Url(a.c2),
        };
        const partial = Threshold.partialDecrypt(trusteeShare, ct);
        const body = {
          share: {
            agendaId: agenda.id,
            optionId: a.optionId,
            trusteeIndex: trusteeShare.index,
            share: toB64Url(Ristretto.pointToBytes(partial.share)),
            proof: partial.proof,
            submittedAt: new Date().toISOString(),
          },
        };
        const subRes = await app.inject({
          method: 'POST',
          url: '/decryption-shares',
          headers: { authorization: `Bearer ${trusteeTokens[i]}` },
          payload: body,
        });
        expect(subRes.statusCode).toBe(201);
      }
    }

    // 16) A tampered share must be rejected by the proof check. We submit
    //     a well-formed share whose value is wrong (zero point) so the Chaum-
    //     Pedersen equality-of-DLogs verification fails.
    const realShare = Threshold.partialDecrypt(shares[2]!, {
      c1: Ristretto.pointFromB64Url(aggregate[0]!.c1),
      c2: Ristretto.pointFromB64Url(aggregate[0]!.c2),
    });
    const badShare = {
      share: {
        agendaId: agenda.id,
        optionId: aggregate[0]!.optionId,
        trusteeIndex: shares[2]!.index,
        share: toB64Url(Ristretto.pointToBytes(Ristretto.ZERO)),
        proof: realShare.proof,
        submittedAt: new Date().toISOString(),
      },
    };
    const badRes = await app.inject({
      method: 'POST',
      url: '/decryption-shares',
      headers: { authorization: `Bearer ${trusteeTokens[0]}` },
      payload: badShare,
    });
    expect(badRes.statusCode).toBe(400);

    // 17) Admin publishes the final tally — API combines shares off-chain,
    //     solves the small discrete log, and writes the result to the chain.
    const pubRes = await app.inject({
      method: 'POST',
      url: '/results/publish',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { agendaId: agenda.id },
    });
    expect(pubRes.statusCode).toBe(201);
    const tally = pubRes.json() as { results: { optionId: string; count: number }[] };
    const countFor = (id: string) => tally.results.find((r) => r.optionId === id)!.count;
    expect(countFor('alice')).toBe(Math.ceil(size/2));
    expect(countFor('bob')).toBe(Math.floor(size/2));

    if (driver === 'sqlite') {
      await app.close();
      app = await buildServer({config: loadConfig({
        OVOTE_CHAIN_DRIVER: driver, OVOTE_DB_PATH: join(tmp, 'test.sqlite'), OVOTE_LOG_LEVEL: 'error',
      })});
      expect((await app.inject({url: `/agendas/${agenda.id}`})).json().status).toBe('tallied');
      expect((await app.inject({url: `/results/${agenda.id}`})).json()).toEqual(tally);
    }
    // 18) GET result — the published tally is now publicly fetchable
    const getRes = await app.inject({ method: 'GET', url: `/results/${agenda.id}` });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json()).toEqual(tally);
  }, 900_000);
});
