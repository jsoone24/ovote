import type { Agenda, Ballot, TallyProof, TrusteeDecryptionShare } from '@ovote/shared';
import type { DB } from '../db.js';
import { checkTally, CredentialAlreadyUsedError, type ChainGateway } from './chain.js';

// A local rehearsal board. The operator controls the file and can change it.
// Keep eligibility and voter identifiers out of the public board records.
export class LocalBoard implements ChainGateway {
  constructor(private readonly db: DB) {
    db.pragma('synchronous = FULL');
    db.exec(`
      CREATE TABLE IF NOT EXISTS board_agendas (
        id TEXT PRIMARY KEY, data TEXT NOT NULL, result TEXT
      );
      CREATE TABLE IF NOT EXISTS board_ballots (
        agenda TEXT NOT NULL REFERENCES board_agendas(id),
        id TEXT NOT NULL, signature TEXT NOT NULL, data TEXT NOT NULL,
        PRIMARY KEY (agenda, id), UNIQUE (agenda, signature)
      );
      CREATE TABLE IF NOT EXISTS board_shares (
        agenda TEXT NOT NULL REFERENCES board_agendas(id),
        choice TEXT NOT NULL, trustee INTEGER NOT NULL, data TEXT NOT NULL,
        PRIMARY KEY (agenda, choice, trustee)
      );
    `);
  }

  private agenda(id: string, status?: Agenda['status']): Agenda {
    const row = this.db.prepare('SELECT data FROM board_agendas WHERE id=?').get(id) as {data: string} | undefined;
    if (!row) throw Object.assign(new Error('Agenda not found'), {statusCode: 404});
    const agenda: Agenda = JSON.parse(row.data);
    if (status && agenda.status !== status) {
      throw Object.assign(new Error(`Expected a ${status} agenda`), {statusCode: 409});
    }
    return agenda;
  }

  private list<T>(table: 'board_agendas' | 'board_ballots' | 'board_shares', id?: string): T[] {
    const stmt = this.db.prepare(`SELECT data FROM ${table} ${id === undefined ? '' : 'WHERE agenda=?'} ORDER BY rowid`);
    const rows = stmt.all(...(id === undefined ? [] : [id])) as {data: string}[];
    return rows.map(row => JSON.parse(row.data));
  }

  async createAgenda(agenda: Agenda) {
    this.db.prepare('INSERT INTO board_agendas(id,data) VALUES(?,?)')
      .run(agenda.id, JSON.stringify({...agenda, status:'draft'}));
  }

  private transition(id: string, from: Agenda['status'], to: Agenda['status']) {
    this.db.transaction(() => {
      const next = {...this.agenda(id, from), status:to};
      this.db.prepare('UPDATE board_agendas SET data=? WHERE id=?').run(JSON.stringify(next), id);
    }).immediate();
  }

  async openAgenda(id: string) { this.transition(id, 'draft', 'open'); }
  async closeAgenda(id: string) { this.transition(id, 'open', 'closed'); }

  async castBallot(ballot: Ballot) {
    this.db.transaction(() => {
      this.agenda(ballot.agendaId, 'open');
      const inserted = this.db.prepare(`
        INSERT INTO board_ballots(agenda,id,signature,data) VALUES(?,?,?,?)
        ON CONFLICT DO NOTHING
      `).run(ballot.agendaId, ballot.id, ballot.credential.signature, JSON.stringify(ballot));
      if (!inserted.changes) throw new CredentialAlreadyUsedError('Ballot ID or credential already recorded');
    }).immediate();
  }

  async submitDecryptionShare(share: TrusteeDecryptionShare) {
    this.db.transaction(() => {
      this.agenda(share.agendaId, 'closed');
      const inserted = this.db.prepare(`
        INSERT INTO board_shares(agenda,choice,trustee,data) VALUES(?,?,?,?)
        ON CONFLICT DO NOTHING
      `).run(share.agendaId, share.optionId, share.trusteeIndex, JSON.stringify(share));
      if (!inserted.changes) throw Object.assign(new Error('Share already submitted'), { statusCode: 409 });
    }).immediate();
  }

  async publishResult(result: TallyProof) {
    this.db.transaction(() => {
      const a = this.agenda(result.agendaId, 'closed');
      const count = this.db.prepare('SELECT count(*) FROM board_ballots WHERE agenda=?').pluck().get(a.id);
      checkTally(a, result, this.list<TrusteeDecryptionShare>('board_shares', a.id), Number(count));
      this.db.prepare('UPDATE board_agendas SET data=?,result=? WHERE id=?')
        .run(JSON.stringify({...a, status:'tallied'}), JSON.stringify(result), a.id);
    }).immediate();
  }

  async getAgenda(id: string) { return this.agenda(id); }
  async listAgendas() { return this.list<Agenda>('board_agendas'); }
  async listBallots(id: string) { return this.list<Ballot>('board_ballots', id); }
  async listDecryptionShares(id: string) { return this.list<TrusteeDecryptionShare>('board_shares', id); }
  async getResult(id: string): Promise<TallyProof | null> {
    const row = this.db.prepare('SELECT result FROM board_agendas WHERE id=?').get(id) as {result: string | null} | undefined;
    return row?.result ? JSON.parse(row.result) : null;
  }
}
