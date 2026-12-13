import { billStatus, paidSatang, remainingSatang, type BillPayment, type PossiblePayment } from '../bills';
import { dueBucket, fingerprint, type Draft, type IssuerId, type Network } from '../domain';
import type { StatementDto } from '../store';

export type StoredConnection = {
  userId: string;
  googleSub: string;
  email: string;
  refreshTokenEncrypted: string;
  historyId: string | null;
  watchExpiration: string | null;
};

export type StoredCard = {
  id: string;
  userId: string;
  issuer: IssuerId;
  nameEn: string;
  nameTh: string;
  network: Network;
  last4: string;
  statementDay: number | null;
};

export type StoredSyncedStatement = {
  id: string;
  userId: string;
  cardId: string;
  gmailMessageId: string;
  fingerprint: string;
  draft: Draft;
  reviewState: 'needs_review' | 'confirmed';
  settlementState: 'open' | 'payment_pending' | 'settled' | 'payment_failed';
  payments: BillPayment[];
};

export type StoredAlert = {
  id: string;
  userId: string;
  issuer: IssuerId;
  last4: string;
  cycle: string;
  kind: 'statement_missing';
};

export type SaveStatementResult =
  | { created: true; statement: StoredSyncedStatement }
  | { created: false; reason: 'duplicate_message' | 'duplicate_statement'; statement: StoredSyncedStatement };

export interface GmailRepository {
  getConnection(userId: string): Promise<StoredConnection | null>;
  listConnections(): Promise<StoredConnection[]>;
  findConnectionByEmail(email: string): Promise<StoredConnection | null>;
  saveConnection(connection: StoredConnection): Promise<void>;
  deleteConnection(userId: string): Promise<void>;
  setPassword(userId: string, issuer: IssuerId, passwordEncrypted: string): Promise<void>;
  getPassword(userId: string, issuer: IssuerId): Promise<string | null>;
  deletePassword(userId: string, issuer: IssuerId): Promise<void>;
  listPasswordIssuers(userId: string): Promise<IssuerId[]>;
  upsertCard(card: StoredCard): Promise<StoredCard>;
  listCards(userId: string): Promise<StoredCard[]>;
  statementDates(userId: string, cardId: string): Promise<string[]>;
  setStatementDay(cardId: string, day: number): Promise<void>;
  hasMessage(userId: string, gmailMessageId: string): Promise<boolean>;
  saveStatement(statement: StoredSyncedStatement): Promise<SaveStatementResult>;
  listStatements(userId: string): Promise<StoredSyncedStatement[]>;
  getStatement(userId: string, id: string): Promise<StoredSyncedStatement | null>;
  updateStatement(
    userId: string,
    id: string,
    patch: Partial<Pick<StoredSyncedStatement, 'draft' | 'reviewState'>>,
  ): Promise<StoredSyncedStatement | null>;
  saveAlert(alert: StoredAlert): Promise<boolean>;
  listAlerts(userId: string): Promise<StoredAlert[]>;
  addStatementPayment(userId: string, statementId: string, payment: BillPayment): Promise<boolean>;
  rejectManualPayments(userId: string, statementId: string): Promise<number>;
  rejectDetectedPayment(userId: string, paymentId: string): Promise<boolean>;
  savePossible(possible: PossiblePayment): Promise<void>;
  listPossibles(userId: string): Promise<PossiblePayment[]>;
  getPossible(userId: string, id: string): Promise<PossiblePayment | null>;
  updatePossible(userId: string, id: string, state: PossiblePayment['state'], statementId?: string): Promise<PossiblePayment | null>;
  hasPaymentMessage(userId: string, gmailMessageId: string): Promise<boolean>;
}

export class MemoryGmailRepository implements GmailRepository {
  private readonly connections = new Map<string, StoredConnection>();
  private readonly passwords = new Map<string, string>();
  private readonly cards = new Map<string, StoredCard>();
  private readonly statements = new Map<string, StoredSyncedStatement>();
  private readonly alerts = new Map<string, StoredAlert>();
  private readonly possibles = new Map<string, PossiblePayment>();

  async getConnection(userId: string): Promise<StoredConnection | null> {
    return this.connections.get(userId) ?? null;
  }

  async listConnections(): Promise<StoredConnection[]> {
    return [...this.connections.values()];
  }

  async findConnectionByEmail(email: string): Promise<StoredConnection | null> {
    const needle = email.toLowerCase();
    return [...this.connections.values()].find((row) => row.email.toLowerCase() === needle) ?? null;
  }

  async saveConnection(connection: StoredConnection): Promise<void> {
    this.connections.set(connection.userId, { ...connection });
  }

  async deleteConnection(userId: string): Promise<void> {
    this.connections.delete(userId);
  }

  async setPassword(userId: string, issuer: IssuerId, passwordEncrypted: string): Promise<void> {
    this.passwords.set(`${userId}|${issuer}`, passwordEncrypted);
  }

  async getPassword(userId: string, issuer: IssuerId): Promise<string | null> {
    return this.passwords.get(`${userId}|${issuer}`) ?? null;
  }

  async deletePassword(userId: string, issuer: IssuerId): Promise<void> {
    this.passwords.delete(`${userId}|${issuer}`);
  }

  async listPasswordIssuers(userId: string): Promise<IssuerId[]> {
    const prefix = `${userId}|`;
    return [...this.passwords.keys()]
      .filter((key) => key.startsWith(prefix))
      .map((key) => key.slice(prefix.length) as IssuerId);
  }

  async upsertCard(card: StoredCard): Promise<StoredCard> {
    const existing = [...this.cards.values()].find(
      (row) => row.userId === card.userId && row.issuer === card.issuer && row.last4 === card.last4,
    );
    if (existing) {
      existing.nameEn = card.nameEn;
      existing.nameTh = card.nameTh;
      existing.network = card.network;
      if (card.statementDay !== null) existing.statementDay = card.statementDay;
      return existing;
    }
    this.cards.set(card.id, { ...card });
    return card;
  }

  async listCards(userId: string): Promise<StoredCard[]> {
    return [...this.cards.values()].filter((card) => card.userId === userId);
  }

  async statementDates(userId: string, cardId: string): Promise<string[]> {
    return [...this.statements.values()]
      .filter((row) => row.userId === userId && row.cardId === cardId)
      .map((row) => row.draft.statementDate);
  }

  async setStatementDay(cardId: string, day: number): Promise<void> {
    const card = this.cards.get(cardId);
    if (card) card.statementDay = day;
  }

  async hasMessage(userId: string, gmailMessageId: string): Promise<boolean> {
    return [...this.statements.values()].some(
      (row) => row.userId === userId && row.gmailMessageId === gmailMessageId,
    );
  }

  async saveStatement(statement: StoredSyncedStatement): Promise<SaveStatementResult> {
    const byMessage = [...this.statements.values()].find(
      (row) => row.userId === statement.userId && row.gmailMessageId === statement.gmailMessageId,
    );
    if (byMessage) return { created: false, reason: 'duplicate_message', statement: byMessage };
    const byFingerprint = [...this.statements.values()].find(
      (row) => row.userId === statement.userId && row.fingerprint === statement.fingerprint,
    );
    if (byFingerprint) return { created: false, reason: 'duplicate_statement', statement: byFingerprint };
    this.statements.set(statement.id, statement);
    return { created: true, statement };
  }

  async listStatements(userId: string): Promise<StoredSyncedStatement[]> {
    return [...this.statements.values()].filter((row) => row.userId === userId);
  }

  async getStatement(userId: string, id: string): Promise<StoredSyncedStatement | null> {
    const row = this.statements.get(id);
    if (!row || row.userId !== userId) return null;
    return row;
  }

  async updateStatement(
    userId: string,
    id: string,
    patch: Partial<Pick<StoredSyncedStatement, 'draft' | 'reviewState'>>,
  ): Promise<StoredSyncedStatement | null> {
    const row = await this.getStatement(userId, id);
    if (!row) return null;
    if (patch.draft) row.draft = patch.draft;
    if (patch.reviewState) row.reviewState = patch.reviewState;
    row.fingerprint = fingerprint(row.draft.issuer, row.draft.last4, row.draft.periodEnd);
    return row;
  }

  async saveAlert(alert: StoredAlert): Promise<boolean> {
    const key = `${alert.userId}|${alert.issuer}|${alert.last4}|${alert.cycle}|${alert.kind}`;
    if (this.alerts.has(key)) return false;
    this.alerts.set(key, alert);
    return true;
  }

  async listAlerts(userId: string): Promise<StoredAlert[]> {
    return [...this.alerts.values()].filter((alert) => alert.userId === userId);
  }

  async addStatementPayment(userId: string, statementId: string, payment: BillPayment): Promise<boolean> {
    const row = await this.getStatement(userId, statementId);
    if (!row) return false;
    if (row.payments.some((item) => item.gmailMessageId && item.gmailMessageId === payment.gmailMessageId)) return false;
    row.payments.push(payment);
    return true;
  }

  async rejectManualPayments(userId: string, statementId: string): Promise<number> {
    const row = await this.getStatement(userId, statementId);
    if (!row) return 0;
    let count = 0;
    for (const payment of row.payments) {
      if (payment.kind === 'manual' && payment.state === 'applied') {
        payment.state = 'rejected';
        count += 1;
      }
    }
    return count;
  }

  async rejectDetectedPayment(userId: string, paymentId: string): Promise<boolean> {
    for (const row of await this.listStatements(userId)) {
      const payment = row.payments.find((item) => item.id === paymentId && item.kind === 'detected' && item.state === 'applied');
      if (payment) {
        payment.state = 'rejected';
        return true;
      }
    }
    return false;
  }

  async savePossible(possible: PossiblePayment): Promise<void> {
    const existing = [...this.possibles.values()].find(
      (row) => row.userId === possible.userId && row.gmailMessageId === possible.gmailMessageId,
    );
    if (existing) return;
    this.possibles.set(possible.id, possible);
  }

  async listPossibles(userId: string): Promise<PossiblePayment[]> {
    return [...this.possibles.values()].filter((row) => row.userId === userId && row.state === 'open');
  }

  async getPossible(userId: string, id: string): Promise<PossiblePayment | null> {
    const row = this.possibles.get(id);
    if (!row || row.userId !== userId) return null;
    return row;
  }

  async updatePossible(
    userId: string,
    id: string,
    state: PossiblePayment['state'],
    statementId?: string,
  ): Promise<PossiblePayment | null> {
    const row = await this.getPossible(userId, id);
    if (!row) return null;
    row.state = state;
    if (statementId) row.candidateStatementIds = [statementId];
    return row;
  }

  async hasPaymentMessage(userId: string, gmailMessageId: string): Promise<boolean> {
    if ([...this.possibles.values()].some((row) => row.userId === userId && row.gmailMessageId === gmailMessageId)) {
      return true;
    }
    const statements = await this.listStatements(userId);
    return statements.some((row) => row.payments.some((payment) => payment.gmailMessageId === gmailMessageId));
  }
}

export function toStatementDto(row: StoredSyncedStatement, card: StoredCard, today: string): StatementDto {
  return {
    id: row.id,
    cardId: card.id,
    issuer: card.issuer,
    issuerNameEn: card.nameEn,
    issuerNameTh: card.nameTh,
    network: card.network,
    last4: card.last4,
    periodStart: row.draft.periodStart,
    periodEnd: row.draft.periodEnd,
    statementDate: row.draft.statementDate,
    dueDate: row.draft.dueDate,
    fullDueSatang: row.draft.fullDueSatang,
    minDueSatang: row.draft.minDueSatang,
    currency: 'THB',
    reviewState: row.reviewState,
    status: billStatus(
      { id: row.id, dueDate: row.draft.dueDate, fullDueSatang: row.draft.fullDueSatang },
      row.payments,
      today,
    ),
    paidSatang: paidSatang(row.id, row.payments),
    remainingSatang: remainingSatang(
      { id: row.id, fullDueSatang: row.draft.fullDueSatang },
      row.payments,
    ),
    payments: row.payments,
    source: 'gmail',
    dueBucket: dueBucket(row.draft.dueDate, today),
    creditLimitSatang: null,
  };
}
