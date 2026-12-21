# ovote

[한국어 모의 선거 안내](README.ko.md)

ovote lets organizations run elections and verify the published tally. You can try it locally with an in-memory bulletin board or connect the API to a Hyperledger Fabric network.

> **Use ovote only for internal elections.** Examples include union ballots, university elections, shareholder votes, cooperatives, professional societies and internal party primaries. Do not use it for elections to public office at any level. [ADR 0001](docs/adr/0001-scope-and-compliance.md) explains the risks of internet voting and the role of paper ballots and risk-limiting audits.

![A voter chooses Yes, prepares and casts a ballot, then checks the bulletin board](docs/media/cast-and-check.gif)

In this mock vote on Sunday library hours, the voter checks that the tracking code appears on the bulletin board. This check confirms the code’s presence only. The demo hides the code.

## Local rehearsal

With Node.js 24 and pnpm 10.33.1 installed, run `pnpm install --frozen-lockfile`
and `pnpm demo`. Open http://127.0.0.1:5173 and sign in as
`admin@example.test`. Use fictional @example.test addresses and read the
codes in your own terminal. Ctrl+C discards the temporary election.

Set `OVOTE_CHAIN_DRIVER=sqlite` when starting the API separately to persist a
rehearsal across restarts. Keep the SQLite data directory and its key together.
The operator can edit the local board. Use memory and SQLite only for testing.
The web client omits session credentials from ballot submission and lookup.
Timing and network metadata may still link requests. The tracking-code check
confirms only that an ID is listed. Check before retrying an uncertain submission.

## Quick start

For a local demo on macOS or Linux, install [mise](https://mise.jdx.dev/) and review [`.mise.toml`](.mise.toml) before trusting it. From the repository root, run the following commands.

```sh
mise trust
mise run bootstrap
mise exec -- pnpm install --frozen-lockfile
mise exec -- pnpm -r --if-present build
```

Start the API with a test administrator account. Leave `OVOTE_SMTP_URL` unset for this demo.

```sh
mise exec -- env OVOTE_ADMIN_BOOTSTRAP_EMAIL=admin@example.test pnpm --filter @ovote/api run dev
```

In a second terminal at the repository root, check the API and start the web client.

```sh
curl -fsS http://127.0.0.1:3000/health
mise run web:dev
```

The health check should return `{"status":"ok","chain":"memory"}`. Open [the web client](http://localhost:5173), enter `admin@example.test` and use the six-digit code printed in the API terminal. Keep those logs private. Restarting the API clears the in-memory bulletin board.

See the [election walkthrough](docs/OPERATIONS.md), [Docker Compose guide](deploy/compose/README.md) or [Fabric network setup](deploy/fabric/README.md) for the next steps.

## Finding a vote

The agenda list puts open votes first, ordered by the nearest deadline.
Times use your device’s time zone. The API checks the deadline again when
you cast. Refresh the list after an organizer changes the agenda status.

Choose **Sign in to vote** to return to that agenda after entering the
six-digit code. Preparing a ballot leaves it unsubmitted. **Cast ballot**
submits it. Auditing discards the prepared ballot and displays sensitive
choice details on your screen. Inspect them privately and prepare a new
ballot before submitting. Keep the tracking code for your own records.

![Reviewing the Yes choice before casting the ballot or auditing and discarding it](docs/media/ballot-review.png)

## How voting works

The voter’s browser encrypts each choice and supplies proofs that the ballot selects exactly one option. The registrar checks the proofs before submitting the ballot. In Fabric mode, the chaincode stores encrypted ballots and proofs on the consortium ledger and checks the published tally. Keep personal information off the ledger.

Trustees from separate organizations contribute decryption shares for the aggregate tally. Ballot secrecy depends on fewer than the required number of trustees colluding. The normal tally process never decrypts individual ballots.

## Security and privacy claims

[ADR 0002](docs/adr/0002-security-properties.md) lists the assumptions behind ballot integrity, secrecy, end-to-end verification, ledger immutability and eligibility checks. It also covers Sybil resistance, the use of blind signatures to separate voter identities from ballots, and the limits of receipt-freeness.

The design offers no protection against a compromised voter device, coercion or denial of service. It does not provide network anonymity.

## Repository layout

```
packages/
  shared/           Zod schemas + canonical JSON; type-level contract for the wire
  crypto/           Ristretto255, ElGamal, Schnorr/Chaum-Pedersen, disjunctive,
                    threshold (trusted-dealer Shamir), RSA-BSSA blind signatures
apps/
  api/              Fastify registrar — OTP auth, blind-sig issuance, ballot
                    verification, trustee bulletin board, tally publication
  web/              Vue 3 voter UI — login, ballot construction, Benaloh audit,
                    trustee partial decryption (in-browser), admin pages
chaincode/
  ovote/            Hyperledger Fabric Go contract — agenda lifecycle, ballot
                    storage, decryption-share board, full on-chain tally
                    re-verification (ports the subset of @ovote/crypto needed)
  ovote/crypto/     Go ristretto255 + Schnorr + Lagrange + dlog port; byte-
                    parity-tested against @ovote/crypto via JSON fixtures
deploy/
  compose/          Docker Compose for local API+Web (memory or fabric driver)
  fabric/           Minimal Fabric 2.5 LTS test-network (1 orderer, 2 peer orgs)
docs/
  API.md            HTTP endpoint reference (every route, payload, rate limit)
  OPERATIONS.md     Architecture, deployment, end-to-end election walkthrough,
                    production hardening, GDPR/PIPA mapping
  DEVELOPMENT.md    Local setup with mise, common pnpm/go workflows
  adr/              Architecture Decision Records (scope, security properties,
                    crypto scheme, voter authentication, on-chain verification)
.github/workflows/  CI — typecheck, build, test (TS + Go), Docker images,
                    cross-language crypto parity check
```

---

## Run the tests

After the build, run both suites from the repository root.

```sh
mise exec -- pnpm -r --if-present test
mise run chaincode:test
```

## Documentation index

| Audience | Read |
|---|---|
| Voters / Operators / Admin | [docs/OPERATIONS.md](docs/OPERATIONS.md) |
| Frontend / API consumers | [docs/API.md](docs/API.md) |
| Contributors | [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) |
| Auditors / Security reviewers | [docs/adr/0002-security-properties.md](docs/adr/0002-security-properties.md), [docs/adr/0003-cryptographic-scheme.md](docs/adr/0003-cryptographic-scheme.md), [docs/adr/0005-on-chain-proof-verification.md](docs/adr/0005-on-chain-proof-verification.md) |
| Architecture overview | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |

Package guides are available for
[packages/shared](packages/shared/README.md), [packages/crypto](packages/crypto/README.md), [apps/api](apps/api/README.md), [apps/web](apps/web/README.md), [chaincode/ovote](chaincode/ovote/README.md).

---

## License

Apache-2.0. See [LICENSE](LICENSE).

## Security disclosure

See [SECURITY.md](SECURITY.md).
