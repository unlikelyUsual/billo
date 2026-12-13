import { Pool } from 'pg';

import type { BillPayment, PossiblePayment } from '../bills';
import { fingerprint, type IssuerId } from '../domain';
import type {
  GmailRepository,
  SaveStatementResult,
  StoredAlert,
  StoredCard,
  StoredConnection,
  StoredSyncedStatement,
} from './repository';

/** Used only when GMAIL_REPOSITORY=postgres and DATABASE_URL is set. Tests stay on the memory repository. */
export class PostgresGmailRepository implements GmailRepository {
  private readonly pool: Pool;

  constructor(databaseUrl: string) {
    this.pool = new Pool({ connectionString: databaseUrl });
  }

  async getConnection(userId: string): Promise<StoredConnection | null> {
    const result = await this.pool.query<{
      user_id: string;
      google_sub: string;
      email: string;
      refresh_token_encrypted: string;
      history_id: string | null;
      watch_expiration: Date | null;
    }>('select * from public.gmail_connections where user_id = $1', [userId]);
    const row = result.rows[0];
    if (!row) return null;
    return {
      userId: row.user_id,
      googleSub: row.google_sub,
      email: row.email,
      refreshTokenEncrypted: row.refresh_token_encrypted,
      historyId: row.history_id,
      watchExpiration: row.watch_expiration ? row.watch_expiration.toISOString() : null,
    };
  }

  async listConnections(): Promise<StoredConnection[]> {
    const result = await this.pool.query<{ user_id: string }>('select user_id from public.gmail_connections');
    const rows: StoredConnection[] = [];
    for (const row of result.rows) {
      const connection = await this.getConnection(row.user_id);
      if (connection) rows.push(connection);
    }
    return rows;
  }

  async findConnectionByEmail(email: string): Promise<StoredConnection | null> {
    const result = await this.pool.query<{ user_id: string }>(
      'select user_id from public.gmail_connections where lower(email) = lower($1)',
      [email],
    );
    const userId = result.rows[0]?.user_id;
    return userId ? this.getConnection(userId) : null;
  }

  async saveConnection(connection: StoredConnection): Promise<void> {
    await this.pool.query(
      `insert into public.gmail_connections
        (user_id, google_sub, email, refresh_token_encrypted, history_id, watch_expiration)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (user_id) do update set
        google_sub = excluded.google_sub,
        email = excluded.email,
        refresh_token_encrypted = excluded.refresh_token_encrypted,
        history_id = excluded.history_id,
        watch_expiration = excluded.watch_expiration`,
      [
        connection.userId,
        connection.googleSub,
        connection.email,
        connection.refreshTokenEncrypted,
        connection.historyId,
        connection.watchExpiration,
      ],
    );
  }

  async deleteConnection(userId: string): Promise<void> {
    await this.pool.query('delete from public.gmail_connections where user_id = $1', [userId]);
  }

  async setPassword(userId: string, issuer: IssuerId, passwordEncrypted: string): Promise<void> {
    await this.pool.query(
      `insert into public.issuer_pdf_passwords (user_id, issuer, password_encrypted)
       values ($1, $2, $3)
       on conflict (user_id, issuer) do update set password_encrypted = excluded.password_encrypted`,
      [userId, issuer, passwordEncrypted],
    );
  }

  async getPassword(userId: string, issuer: IssuerId): Promise<string | null> {
    const result = await this.pool.query<{ password_encrypted: string }>(
      'select password_encrypted from public.issuer_pdf_passwords where user_id = $1 and issuer = $2',
      [userId, issuer],
    );
    return result.rows[0]?.password_encrypted ?? null;
  }

  async deletePassword(userId: string, issuer: IssuerId): Promise<void> {
    await this.pool.query('delete from public.issuer_pdf_passwords where user_id = $1 and issuer = $2', [
      userId,
      issuer,
    ]);
  }

  async listPasswordIssuers(userId: string): Promise<IssuerId[]> {
    const result = await this.pool.query<{ issuer: IssuerId }>(
      'select issuer from public.issuer_pdf_passwords where user_id = $1',
      [userId],
    );
    return result.rows.map((row) => row.issuer);
  }

  async upsertCard(card: StoredCard): Promise<StoredCard> {
    const result = await this.pool.query<{ id: string; statement_day: number | null }>(
      `insert into public.synced_cards (id, user_id, issuer, name_en, name_th, network, last4, statement_day)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (user_id, issuer, last4) do update set
         name_en = excluded.name_en,
         name_th = excluded.name_th,
         network = excluded.network,
         statement_day = coalesce(excluded.statement_day, public.synced_cards.statement_day)
       returning id, statement_day`,
      [card.id, card.userId, card.issuer, card.nameEn, card.nameTh, card.network, card.last4, card.statementDay],
    );
    const row = result.rows[0];
    return { ...card, id: row?.id ?? card.id, statementDay: row?.statement_day ?? card.statementDay };
  }

  async listCards(userId: string): Promise<StoredCard[]> {
    const result = await this.pool.query<{
      id: string;
      user_id: string;
      issuer: IssuerId;
      name_en: string;
      name_th: string;
      network: StoredCard['network'];
      last4: string;
      statement_day: number | null;
    }>('select * from public.synced_cards where user_id = $1', [userId]);
    return result.rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      issuer: row.issuer,
      nameEn: row.name_en,
      nameTh: row.name_th,
      network: row.network,
      last4: row.last4,
      statementDay: row.statement_day,
    }));
  }

  async statementDates(userId: string, cardId: string): Promise<string[]> {
    const result = await this.pool.query<{ statement_date: Date }>(
      'select statement_date from public.synced_statements where user_id = $1 and card_id = $2',
      [userId, cardId],
    );
    return result.rows.map((row) => row.statement_date.toISOString().slice(0, 10));
  }

  async setStatementDay(cardId: string, day: number): Promise<void> {
    await this.pool.query('update public.synced_cards set statement_day = $2 where id = $1', [cardId, day]);
  }

  async hasMessage(userId: string, gmailMessageId: string): Promise<boolean> {
    const result = await this.pool.query('select 1 from public.synced_statements where user_id = $1 and gmail_message_id = $2', [
      userId,
      gmailMessageId,
    ]);
    return (result.rowCount ?? 0) > 0;
  }

  async saveStatement(statement: StoredSyncedStatement): Promise<SaveStatementResult> {
    const existingMessage = await this.pool.query<{ id: string }>(
      'select id from public.synced_statements where user_id = $1 and gmail_message_id = $2',
      [statement.userId, statement.gmailMessageId],
    );
    if (existingMessage.rows[0]) {
      const current = await this.getStatement(statement.userId, existingMessage.rows[0].id);
      if (!current) throw new Error('Missing synced statement');
      return { created: false, reason: 'duplicate_message', statement: current };
    }
    const existingFingerprint = await this.pool.query<{ id: string }>(
      'select id from public.synced_statements where user_id = $1 and fingerprint = $2',
      [statement.userId, statement.fingerprint],
    );
    if (existingFingerprint.rows[0]) {
      const current = await this.getStatement(statement.userId, existingFingerprint.rows[0].id);
      if (!current) throw new Error('Missing synced statement');
      return { created: false, reason: 'duplicate_statement', statement: current };
    }
    await this.pool.query(
      `insert into public.synced_statements (
         id, user_id, card_id, gmail_message_id, fingerprint, period_start, period_end,
         statement_date, due_date, full_due_satang, min_due_satang, network, review_state, settlement_state
       ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [
        statement.id,
        statement.userId,
        statement.cardId,
        statement.gmailMessageId,
        statement.fingerprint,
        statement.draft.periodStart,
        statement.draft.periodEnd,
        statement.draft.statementDate,
        statement.draft.dueDate,
        statement.draft.fullDueSatang,
        statement.draft.minDueSatang,
        statement.draft.network,
        statement.reviewState,
        statement.settlementState,
      ],
    );
    return { created: true, statement };
  }

  async listStatements(userId: string): Promise<StoredSyncedStatement[]> {
    const result = await this.pool.query<{ id: string }>('select id from public.synced_statements where user_id = $1', [userId]);
    const rows: StoredSyncedStatement[] = [];
    for (const row of result.rows) {
      const statement = await this.getStatement(userId, row.id);
      if (statement) rows.push(statement);
    }
    return rows;
  }

  async getStatement(userId: string, id: string): Promise<StoredSyncedStatement | null> {
    const result = await this.pool.query<{
      id: string;
      user_id: string;
      card_id: string;
      gmail_message_id: string;
      fingerprint: string;
      period_start: Date;
      period_end: Date;
      statement_date: Date;
      due_date: Date;
      full_due_satang: string;
      min_due_satang: string;
      network: StoredSyncedStatement['draft']['network'];
      review_state: StoredSyncedStatement['reviewState'];
      settlement_state: StoredSyncedStatement['settlementState'];
      issuer: IssuerId;
      last4: string;
    }>(
      `select s.*, c.issuer, c.last4
       from public.synced_statements s
       join public.synced_cards c on c.id = s.card_id
       where s.user_id = $1 and s.id = $2`,
      [userId, id],
    );
    const row = result.rows[0];
    if (!row) return null;
    const iso = (value: Date) => value.toISOString().slice(0, 10);
    const payments = await this.listPayments(userId, id);
    return {
      id: row.id,
      userId: row.user_id,
      cardId: row.card_id,
      gmailMessageId: row.gmail_message_id,
      fingerprint: row.fingerprint,
      reviewState: row.review_state,
      settlementState: row.settlement_state,
      payments,
      draft: {
        issuer: row.issuer,
        last4: row.last4,
        network: row.network,
        periodStart: iso(row.period_start),
        periodEnd: iso(row.period_end),
        statementDate: iso(row.statement_date),
        dueDate: iso(row.due_date),
        fullDueSatang: Number(row.full_due_satang),
        minDueSatang: Number(row.min_due_satang),
      },
    };
  }

  private async listPayments(userId: string, statementId: string): Promise<BillPayment[]> {
    const result = await this.pool.query<{
      id: string;
      user_id: string;
      statement_id: string;
      kind: BillPayment['kind'];
      state: BillPayment['state'];
      amount_satang: string;
      paid_on: Date;
      gmail_message_id: string | null;
    }>(
      `select * from public.bill_payment_events where user_id = $1 and statement_id = $2 order by created_at`,
      [userId, statementId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      statementId: row.statement_id,
      kind: row.kind,
      state: row.state,
      amountSatang: Number(row.amount_satang),
      paidOn: row.paid_on.toISOString().slice(0, 10),
      gmailMessageId: row.gmail_message_id,
    }));
  }

  async updateStatement(
    userId: string,
    id: string,
    patch: Partial<Pick<StoredSyncedStatement, 'draft' | 'reviewState'>>,
  ): Promise<StoredSyncedStatement | null> {
    const existing = await this.getStatement(userId, id);
    if (!existing) return null;
    const draft = patch.draft ?? existing.draft;
    const reviewState = patch.reviewState ?? existing.reviewState;
    await this.pool.query(
      `update public.synced_statements set
         period_start = $3, period_end = $4, statement_date = $5, due_date = $6,
         full_due_satang = $7, min_due_satang = $8, fingerprint = $9, review_state = $10
       where user_id = $1 and id = $2`,
      [
        userId,
        id,
        draft.periodStart,
        draft.periodEnd,
        draft.statementDate,
        draft.dueDate,
        draft.fullDueSatang,
        draft.minDueSatang,
        fingerprint(draft.issuer, draft.last4, draft.periodEnd),
        reviewState,
      ],
    );
    return this.getStatement(userId, id);
  }

  async saveAlert(alert: StoredAlert): Promise<boolean> {
    const result = await this.pool.query(
      `insert into public.statement_alerts (id, user_id, issuer, last4, cycle, kind)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (user_id, issuer, last4, cycle, kind) do nothing`,
      [alert.id, alert.userId, alert.issuer, alert.last4, alert.cycle, alert.kind],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async rejectManualPayments(userId: string, statementId: string): Promise<number> {
    const result = await this.pool.query(
      `update public.bill_payment_events
       set state = 'rejected'
       where user_id = $1 and statement_id = $2 and kind = 'manual' and state = 'applied'`,
      [userId, statementId],
    );
    return result.rowCount ?? 0;
  }

  async rejectDetectedPayment(userId: string, paymentId: string): Promise<boolean> {
    const result = await this.pool.query(
      `update public.bill_payment_events
       set state = 'rejected'
       where user_id = $1 and id = $2 and kind = 'detected' and state = 'applied'`,
      [userId, paymentId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async addStatementPayment(userId: string, statementId: string, payment: BillPayment): Promise<boolean> {
    const statement = await this.getStatement(userId, statementId);
    if (!statement) return false;
    if (payment.gmailMessageId) {
      const existing = await this.pool.query(
        `select 1 from public.bill_payment_events
         where user_id = $1 and gmail_message_id = $2 and state = 'applied'`,
        [userId, payment.gmailMessageId],
      );
      if ((existing.rowCount ?? 0) > 0) return false;
    }
    await this.pool.query(
      `insert into public.bill_payment_events
        (id, user_id, statement_id, kind, state, amount_satang, paid_on, gmail_message_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        payment.id,
        userId,
        statementId,
        payment.kind,
        payment.state,
        payment.amountSatang,
        payment.paidOn,
        payment.gmailMessageId,
      ],
    );
    return true;
  }

  async savePossible(possible: PossiblePayment): Promise<void> {
    await this.pool.query(
      `insert into public.possible_payments
        (id, user_id, gmail_message_id, issuer, last4, amount_satang, paid_on, candidate_statement_ids, state)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       on conflict (user_id, gmail_message_id) do nothing`,
      [
        possible.id,
        possible.userId,
        possible.gmailMessageId,
        possible.issuer,
        possible.last4,
        possible.amountSatang,
        possible.paidOn,
        possible.candidateStatementIds,
        possible.state,
      ],
    );
  }

  async listPossibles(userId: string): Promise<PossiblePayment[]> {
    const result = await this.pool.query<{
      id: string;
      user_id: string;
      gmail_message_id: string;
      issuer: IssuerId | null;
      last4: string | null;
      amount_satang: string | null;
      paid_on: Date | null;
      candidate_statement_ids: string[];
      state: PossiblePayment['state'];
    }>(
      `select * from public.possible_payments where user_id = $1 and state = 'open'`,
      [userId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      gmailMessageId: row.gmail_message_id,
      issuer: row.issuer,
      last4: row.last4,
      amountSatang: row.amount_satang === null ? null : Number(row.amount_satang),
      paidOn: row.paid_on ? row.paid_on.toISOString().slice(0, 10) : null,
      candidateStatementIds: row.candidate_statement_ids ?? [],
      state: row.state,
    }));
  }

  async getPossible(userId: string, id: string): Promise<PossiblePayment | null> {
    const result = await this.pool.query<{
      id: string;
      user_id: string;
      gmail_message_id: string;
      issuer: IssuerId | null;
      last4: string | null;
      amount_satang: string | null;
      paid_on: Date | null;
      candidate_statement_ids: string[];
      state: PossiblePayment['state'];
    }>(`select * from public.possible_payments where user_id = $1 and id = $2`, [userId, id]);
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      gmailMessageId: row.gmail_message_id,
      issuer: row.issuer,
      last4: row.last4,
      amountSatang: row.amount_satang === null ? null : Number(row.amount_satang),
      paidOn: row.paid_on ? row.paid_on.toISOString().slice(0, 10) : null,
      candidateStatementIds: row.candidate_statement_ids ?? [],
      state: row.state,
    };
  }

  async updatePossible(
    userId: string,
    id: string,
    state: PossiblePayment['state'],
    statementId?: string,
  ): Promise<PossiblePayment | null> {
    const candidates = statementId ? [statementId] : undefined;
    await this.pool.query(
      `update public.possible_payments set
         state = $3,
         candidate_statement_ids = coalesce($4, candidate_statement_ids)
       where user_id = $1 and id = $2`,
      [userId, id, state, candidates ?? null],
    );
    return this.getPossible(userId, id);
  }

  async hasPaymentMessage(userId: string, gmailMessageId: string): Promise<boolean> {
    const possible = await this.pool.query(
      `select 1 from public.possible_payments where user_id = $1 and gmail_message_id = $2`,
      [userId, gmailMessageId],
    );
    if ((possible.rowCount ?? 0) > 0) return true;
    const events = await this.pool.query(
      `select 1 from public.bill_payment_events where user_id = $1 and gmail_message_id = $2`,
      [userId, gmailMessageId],
    );
    return (events.rowCount ?? 0) > 0;
  }

  async listAlerts(userId: string): Promise<StoredAlert[]> {
    const result = await this.pool.query<StoredAlert & { user_id: string }>(
      'select id, user_id, issuer, last4, cycle, kind from public.statement_alerts where user_id = $1',
      [userId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      issuer: row.issuer,
      last4: row.last4,
      cycle: row.cycle,
      kind: 'statement_missing',
    }));
  }
}
