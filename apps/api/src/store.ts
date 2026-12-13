import {
  billStatus,
  paidSatang,
  remainingSatang,
  type BillPayment,
  type BillStatus,
} from './bills';
import {
  draftSchema,
  dueBucket,
  fingerprint,
  formatBangkokIso,
  isRealDate,
  zodDetails,
  type Draft,
  type DueBucket,
  type IssuerId,
  type Network,
  type ReviewState,
  type SettlementState,
  type StatementSource,
} from './domain';
import { HttpError } from './errors';
import { loadFixture, type DemoFixture } from './fixture';

export type Clock = () => Date;

export type CardRecord = {
  id: string;
  issuer: IssuerId;
  network: Network;
  last4: string;
  creditLimitSatang: number | null;
};

export type StatementRecord = {
  id: string;
  cardId: string;
  periodStart: string;
  periodEnd: string;
  statementDate: string;
  dueDate: string;
  fullDueSatang: number;
  minDueSatang: number;
  currency: 'THB';
  reviewState: ReviewState;
  settlementState: SettlementState;
  source: StatementSource;
  fingerprint: string;
};

export type StatementDto = {
  id: string;
  cardId: string;
  issuer: IssuerId;
  issuerNameEn: string;
  issuerNameTh: string;
  network: Network;
  last4: string;
  periodStart: string;
  periodEnd: string;
  statementDate: string;
  dueDate: string;
  fullDueSatang: number;
  minDueSatang: number;
  currency: 'THB';
  reviewState: ReviewState;
  status: BillStatus;
  paidSatang: number;
  remainingSatang: number;
  payments: BillPayment[];
  source: StatementSource;
  dueBucket: DueBucket;
  creditLimitSatang: number | null;
};

const bucketRank: Record<DueBucket, number> = {
  overdue: 0,
  due_soon: 1,
  later: 2,
};

export class MemoryStore {
  readonly cards = new Map<string, CardRecord>();
  readonly statements = new Map<string, StatementRecord>();
  readonly billPayments: BillPayment[] = [];
  private importSeq = 1;
  private paymentSeq = 1;

  constructor(
    private readonly fixture: DemoFixture,
    readonly today: string,
    private readonly clock: Clock,
  ) {
    if (!isRealDate(today)) {
      throw new Error(`DEMO_TODAY must be a real calendar date, received ${today}`);
    }
    this.reset();
  }

  reset(): void {
    this.cards.clear();
    this.statements.clear();
    this.billPayments.length = 0;
    this.importSeq = 1;
    this.paymentSeq = 1;
    const data = structuredClone(this.fixture);
    for (const card of data.cards) {
      this.cards.set(card.id, { ...card, creditLimitSatang: card.creditLimitSatang ?? null });
    }
    for (const statement of data.statements) {
      const card = this.cards.get(statement.cardId);
      if (!card) {
        throw new Error(`Seed statement ${statement.id} references missing card ${statement.cardId}`);
      }
      const record: StatementRecord = {
        ...statement,
        fingerprint: fingerprint(card.issuer, card.last4, statement.periodEnd),
      };
      this.statements.set(record.id, record);
      if (statement.settlementState === 'settled') {
        this.billPayments.push({
          id: `manual_${statement.id}`,
          statementId: statement.id,
          userId: 'demo',
          kind: 'manual',
          state: 'applied',
          amountSatang: statement.fullDueSatang,
          paidOn: statement.dueDate,
          gmailMessageId: null,
        });
      }
    }
    const seen = new Set<string>();
    for (const statement of this.statements.values()) {
      if (seen.has(statement.fingerprint)) {
        throw new Error(`Duplicate seed fingerprint ${statement.fingerprint}`);
      }
      seen.add(statement.fingerprint);
    }
  }

  meta(): {
    service: 'billo-api';
    demo: true;
    noRealMoney: true;
    timeZone: 'Asia/Bangkok';
    today: string;
    currency: 'THB';
    amountUnit: 'satang';
    gmail: 'not_connected';
    billPay: 'not_connected';
    pdfExtraction: 'marked-uncompressed-sample-only';
    issuers: Array<{ issuer: IssuerId; nameEn: string; nameTh: string }>;
  } {
    const issuers = Object.entries(this.fixture.issuers) as Array<
      [IssuerId, DemoFixture['issuers']['kbank']]
    >;
    return {
      service: 'billo-api',
      demo: true,
      noRealMoney: true,
      timeZone: 'Asia/Bangkok',
      today: this.today,
      currency: 'THB',
      amountUnit: 'satang',
      gmail: 'not_connected',
      billPay: 'not_connected',
      pdfExtraction: 'marked-uncompressed-sample-only',
      issuers: issuers.map(([issuer, info]) => ({
        issuer,
        nameEn: info.nameEn,
        nameTh: info.nameTh,
      })),
    };
  }

  home(): {
    demo: {
      today: string;
      timeZone: 'Asia/Bangkok';
      noRealMoney: true;
      currency: 'THB';
      amountUnit: 'satang';
    };
    totals: {
      openFullDueSatang: number;
      openMinDueSatang: number;
      openCount: number;
      dueSoonFullDueSatang: number;
      dueSoonCount: number;
      overdueFullDueSatang: number;
      overdueCount: number;
      pendingFullDueSatang: number;
      pendingCount: number;
      needsReviewCount: number;
    };
    bills: StatementDto[];
  } {
    const bills = [...this.statements.values()]
      .map((statement) => this.statementDto(statement))
      .filter((statement) => statement.remainingSatang > 0)
      .sort((left, right) => {
        const rank = bucketRank[left.dueBucket] - bucketRank[right.dueBucket];
        if (rank !== 0) return rank;
        if (left.dueDate !== right.dueDate) return left.dueDate < right.dueDate ? -1 : 1;
        return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
      });
    const open = bills.filter((statement) => statement.remainingSatang > 0);
    const dueSoon = open.filter((statement) => statement.dueBucket === 'due_soon');
    const overdue = open.filter((statement) => statement.status === 'overdue');
    return {
      demo: {
        today: this.today,
        timeZone: 'Asia/Bangkok',
        noRealMoney: true,
        currency: 'THB',
        amountUnit: 'satang',
      },
      totals: {
        openFullDueSatang: sum(open, (statement) => statement.remainingSatang),
        openMinDueSatang: sum(open, (statement) => statement.minDueSatang),
        openCount: open.length,
        dueSoonFullDueSatang: sum(dueSoon, (statement) => statement.remainingSatang),
        dueSoonCount: dueSoon.length,
        overdueFullDueSatang: sum(overdue, (statement) => statement.remainingSatang),
        overdueCount: overdue.length,
        pendingFullDueSatang: 0,
        pendingCount: 0,
        needsReviewCount: open.filter((statement) => statement.reviewState === 'needs_review').length,
      },
      bills,
    };
  }

  listCards(): Array<CardRecord & { issuerNameEn: string; issuerNameTh: string; openFullDueSatang: number; openStatementCount: number }> {
    return [...this.cards.values()]
      .map((card) => {
        const open = [...this.statements.values()]
          .filter((statement) => statement.cardId === card.id)
          .map((statement) => this.statementDto(statement))
          .filter((statement) => statement.remainingSatang > 0);
        const issuer = this.fixture.issuers[card.issuer];
        return {
          ...card,
          issuerNameEn: issuer.nameEn,
          issuerNameTh: issuer.nameTh,
          openFullDueSatang: sum(open, (statement) => statement.remainingSatang),
          creditLimitSatang: card.creditLimitSatang,
          openStatementCount: open.length,
        };
      })
      .sort((left, right) => (left.id < right.id ? -1 : 1));
  }

  getCard(id: string): {
    card: CardRecord & { issuerNameEn: string; issuerNameTh: string };
    statements: StatementDto[];
  } {
    const card = this.cards.get(id);
    if (!card) {
      throw new HttpError(404, 'not_found', 'Card not found.');
    }
    const issuer = this.fixture.issuers[card.issuer];
    return {
      card: { ...card, issuerNameEn: issuer.nameEn, issuerNameTh: issuer.nameTh },
      statements: [...this.statements.values()]
        .filter((statement) => statement.cardId === id)
        .map((statement) => this.statementDto(statement))
        .sort((left, right) => (left.dueDate < right.dueDate ? -1 : 1)),
    };
  }

  listStatements(): StatementDto[] {
    return [...this.statements.values()]
      .map((statement) => this.statementDto(statement))
      .sort((left, right) => (left.dueDate < right.dueDate ? -1 : left.dueDate > right.dueDate ? 1 : 0));
  }

  getStatement(id: string): StatementDto {
    return this.statementDto(this.requireStatement(id));
  }

  listSamples(): Array<DemoFixture['samples'][number] & { alreadyImported: boolean }> {
    return this.fixture.samples.map((sample) => ({
      ...sample,
      alreadyImported: [...this.statements.values()].some(
        (statement) => statement.fingerprint === fingerprint(sample.issuer, sample.last4, sample.periodEnd),
      ),
    }));
  }

  importSample(sampleId: string): StatementRecord {
    const sample = this.fixture.samples.find((item) => item.id === sampleId);
    if (!sample) {
      throw new HttpError(404, 'unknown_sample', 'Unknown sample statement.');
    }
    const { id: _id, ...draft } = sample;
    return this.importDraft(draft, 'sample_import');
  }

  importDraft(draft: Draft, source: 'sample_import' | 'pdf_import'): StatementRecord {
    const parsed = draftSchema.safeParse(draft);
    if (!parsed.success) {
      throw new HttpError(400, 'validation_error', 'Statement draft is invalid.', zodDetails(parsed.error));
    }
    const value = parsed.data;
    const fp = fingerprint(value.issuer, value.last4, value.periodEnd);
    const existing = [...this.statements.values()].find((statement) => statement.fingerprint === fp);
    if (existing) {
      throw new HttpError(
        409,
        'duplicate_statement',
        'A statement for this card and period is already in the ledger.',
        { existingStatementId: existing.id },
      );
    }
    const card = this.upsertCard(value);
    const statement: StatementRecord = {
      id: `stmt_import_${this.importSeq}`,
      cardId: card.id,
      periodStart: value.periodStart,
      periodEnd: value.periodEnd,
      statementDate: value.statementDate,
      dueDate: value.dueDate,
      fullDueSatang: value.fullDueSatang,
      minDueSatang: value.minDueSatang,
      currency: 'THB',
      reviewState: 'needs_review',
      settlementState: 'open',
      source,
      fingerprint: fp,
    };
    this.importSeq += 1;
    this.statements.set(statement.id, statement);
    return statement;
  }

  patchStatement(
    id: string,
    patch: {
      fullDueSatang?: number;
      minDueSatang?: number;
      dueDate?: string;
      statementDate?: string;
    },
  ): StatementRecord {
    const statement = this.requireStatement(id);
    if (statement.reviewState !== 'needs_review') {
      throw new HttpError(409, 'not_editable', 'Confirmed statements cannot be edited.');
    }
    const card = this.requireCard(statement.cardId);
    const merged = {
      issuer: card.issuer,
      last4: card.last4,
      network: card.network,
      periodStart: statement.periodStart,
      periodEnd: statement.periodEnd,
      statementDate: patch.statementDate ?? statement.statementDate,
      dueDate: patch.dueDate ?? statement.dueDate,
      fullDueSatang: patch.fullDueSatang ?? statement.fullDueSatang,
      minDueSatang: patch.minDueSatang ?? statement.minDueSatang,
    };
    const parsed = draftSchema.safeParse(merged);
    if (!parsed.success) {
      throw new HttpError(400, 'validation_error', 'Statement update is invalid.', zodDetails(parsed.error));
    }
    statement.statementDate = parsed.data.statementDate;
    statement.dueDate = parsed.data.dueDate;
    statement.fullDueSatang = parsed.data.fullDueSatang;
    statement.minDueSatang = parsed.data.minDueSatang;
    return statement;
  }

  confirmStatement(id: string): StatementRecord {
    const statement = this.requireStatement(id);
    statement.reviewState = 'confirmed';
    return statement;
  }

  markPaid(id: string, input: { amountSatang?: number; paidOn?: string }): StatementDto {
    const statement = this.requireStatement(id);
    const dto = this.statementDto(statement);
    const amount = input.amountSatang ?? dto.remainingSatang;
    const paidOn = input.paidOn ?? this.today;
    if (!isRealDate(paidOn)) throw new HttpError(400, 'validation_error', 'Paid date must be YYYY-MM-DD.');
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new HttpError(400, 'validation_error', 'Amount must be a positive number of satang.');
    }
    if (amount > dto.remainingSatang) {
      throw new HttpError(400, 'validation_error', 'Amount is above the remaining balance.');
    }
    this.paymentSeq += 1;
    this.billPayments.push({
      id: `manual_${this.paymentSeq}`,
      statementId: id,
      userId: 'demo',
      kind: 'manual',
      state: 'applied',
      amountSatang: amount,
      paidOn,
      gmailMessageId: null,
    });
    return this.statementDto(statement);
  }

  rejectDetection(id: string): boolean {
    const payment = this.billPayments.find((item) => item.id === id && item.kind === 'detected' && item.state === 'applied');
    if (!payment) return false;
    payment.state = 'rejected';
    return true;
  }

  insightBills() {
    return [...this.statements.values()].map((statement) => {
      const dto = this.statementDto(statement);
      const card = this.requireCard(statement.cardId);
      return {
        id: dto.id,
        userId: 'demo',
        issuer: dto.issuer,
        issuerNameEn: dto.issuerNameEn,
        issuerNameTh: dto.issuerNameTh,
        last4: dto.last4,
        network: dto.network,
        cardId: dto.cardId,
        statementDate: dto.statementDate,
        dueDate: dto.dueDate,
        fullDueSatang: dto.fullDueSatang,
        minDueSatang: dto.minDueSatang,
        reviewState: dto.reviewState,
        source: dto.source,
        creditLimitSatang: card.creditLimitSatang,
        status: dto.status,
        paidSatang: dto.paidSatang,
        remainingSatang: dto.remainingSatang,
        dueBucket: dto.dueBucket,
        paidOn: dto.payments.find((payment) => payment.state === 'applied')?.paidOn ?? null,
      };
    });
  }

  undoPaid(id: string): StatementDto {
    const statement = this.requireStatement(id);
    const manual = this.billPayments.filter(
      (payment) => payment.statementId === id && payment.kind === 'manual' && payment.state === 'applied',
    );
    if (manual.length === 0) {
      throw new HttpError(409, 'nothing_to_undo', 'There is no manual payment to undo.');
    }
    for (const payment of manual) payment.state = 'rejected';
    return this.statementDto(statement);
  }

  statementDto(statement: StatementRecord): StatementDto {
    const card = this.requireCard(statement.cardId);
    const issuer = this.fixture.issuers[card.issuer];
    const payments = this.billPayments.filter((payment) => payment.statementId === statement.id);
    const ref = {
      id: statement.id,
      dueDate: statement.dueDate,
      fullDueSatang: statement.fullDueSatang,
    };
    return {
      id: statement.id,
      cardId: card.id,
      issuer: card.issuer,
      issuerNameEn: issuer.nameEn,
      issuerNameTh: issuer.nameTh,
      network: card.network,
      last4: card.last4,
      periodStart: statement.periodStart,
      periodEnd: statement.periodEnd,
      statementDate: statement.statementDate,
      dueDate: statement.dueDate,
      fullDueSatang: statement.fullDueSatang,
      minDueSatang: statement.minDueSatang,
      currency: 'THB',
      reviewState: statement.reviewState,
      status: billStatus(ref, payments, this.today),
      paidSatang: paidSatang(statement.id, payments),
      remainingSatang: remainingSatang(ref, payments),
      payments,
      source: statement.source,
      dueBucket: dueBucket(statement.dueDate, this.today, this.fixture.dueSoonDays),
      creditLimitSatang: card.creditLimitSatang,
    };
  }

  private requireStatement(id: string): StatementRecord {
    const statement = this.statements.get(id);
    if (!statement) {
      throw new HttpError(404, 'not_found', 'Statement not found.');
    }
    return statement;
  }

  private requireCard(id: string): CardRecord {
    const card = this.cards.get(id);
    if (!card) {
      throw new Error(`Missing card ${id}`);
    }
    return card;
  }

  private upsertCard(draft: Draft): CardRecord {
    const existing = [...this.cards.values()].find(
      (card) => card.issuer === draft.issuer && card.last4 === draft.last4,
    );
    if (existing) {
      return existing;
    }
    const card: CardRecord = {
      id: `card_${draft.issuer}`,
      issuer: draft.issuer,
      network: draft.network,
      last4: draft.last4,
      creditLimitSatang: null,
    };
    this.cards.set(card.id, card);
    return card;
  }
}

function sum<T>(items: readonly T[], pick: (item: T) => number): number {
  return items.reduce((total, item) => total + pick(item), 0);
}

export function createStore(options?: { today?: string; clock?: Clock; fixture?: DemoFixture }): MemoryStore {
  const fixture = options?.fixture ?? loadFixture();
  return new MemoryStore(fixture, options?.today ?? fixture.demoToday, options?.clock ?? (() => new Date()));
}
