import { decryptString, encryptString } from '../crypto';
import { classifyPayment, parsePaymentEmail, type BillRef } from '../bills';
import { fingerprint, formatBangkokIso, type Draft, type IssuerId } from '../domain';
import { HttpError } from '../errors';
import type { GmailGateway } from './gateway';
import { buildSearchQuery, issuerFromText, loadPaymentRules, type IssuerCatalog, type IssuerRule } from './issuers';
import { parseIssuerStatement } from './parseStatement';
import type { PdfTextExtractor } from './pdfText';
import {
  toStatementDto,
  type GmailRepository,
  type StoredConnection,
  type StoredSyncedStatement,
} from './repository';
import { listDueUserIds } from './dueUsers';
import { learnStatementDay, syncWindow } from './statementDay';
import type { StatementDto } from '../store';

export type SyncReport = {
  created: number;
  duplicates: number;
  unparsed: number;
  needsPassword: IssuerId[];
  badPassword: IssuerId[];
  alerts: number;
  detected: number;
  possible: number;
};

export class GmailSyncService {
  constructor(
    private readonly repo: GmailRepository,
    private readonly gmail: GmailGateway,
    private readonly pdf: PdfTextExtractor,
    private readonly encryptionKey: Buffer,
    private readonly catalog: IssuerCatalog,
    private readonly clock: () => Date,
    private readonly pubsubTopic: string | null,
  ) {}

  configured(): true {
    return true;
  }

  async status(userId: string): Promise<{
    configured: true;
    connected: boolean;
    email: string | null;
    passwordIssuers: IssuerId[];
    alerts: Array<{ issuer: IssuerId; last4: string; cycle: string; kind: 'statement_missing' }>;
  }> {
    const connection = await this.repo.getConnection(userId);
    const alerts = await this.repo.listAlerts(userId);
    return {
      configured: true,
      connected: Boolean(connection),
      email: connection?.email ?? null,
      passwordIssuers: await this.repo.listPasswordIssuers(userId),
      alerts: alerts.map((alert) => ({
        issuer: alert.issuer,
        last4: alert.last4,
        cycle: alert.cycle,
        kind: alert.kind,
      })),
    };
  }

  async connect(userId: string, serverAuthCode: string): Promise<{ email: string }> {
    const account = await this.gmail.exchangeServerCode(serverAuthCode);
    await this.repo.saveConnection({
      userId,
      googleSub: account.googleSub,
      email: account.email,
      refreshTokenEncrypted: encryptString(account.refreshToken, this.encryptionKey),
      historyId: null,
      watchExpiration: null,
    });
    return { email: account.email };
  }

  async disconnect(userId: string): Promise<{ revoked: boolean }> {
    const connection = await this.repo.getConnection(userId);
    if (!connection) return { revoked: false };
    let revoked = false;
    try {
      await this.gmail.revoke(decryptString(connection.refreshTokenEncrypted, this.encryptionKey));
      revoked = true;
    } catch {
      revoked = false;
    }
    await this.repo.deleteConnection(userId);
    return { revoked };
  }

  async setIssuerPassword(userId: string, issuer: IssuerId, pdfPassword: string): Promise<void> {
    await this.repo.setPassword(userId, issuer, encryptString(pdfPassword, this.encryptionKey));
  }

  async clearIssuerPassword(userId: string, issuer: IssuerId): Promise<void> {
    await this.repo.deletePassword(userId, issuer);
  }

  async markManual(userId: string, statementId: string, amountSatang?: number, paidOn?: string): Promise<StatementDto | null> {
    const rows = await this.listStatementDtos(userId, this.today());
    const current = rows.find((bill) => bill.id === statementId);
    if (!current) return null;
    const amount = amountSatang ?? current.remainingSatang;
    if (amount <= 0 || amount > current.remainingSatang) {
      throw new HttpError(400, 'validation_error', 'Amount is above the remaining balance.');
    }
    await this.repo.addStatementPayment(userId, statementId, {
      id: `manual_${userId}_${statementId}_${current.payments.length + 1}`,
      statementId,
      userId,
      kind: 'manual',
      state: 'applied',
      amountSatang: amount,
      paidOn: paidOn ?? this.today(),
      gmailMessageId: null,
    });
    return (await this.listStatementDtos(userId, this.today())).find((bill) => bill.id === statementId) ?? null;
  }

  async undoManual(userId: string, statementId: string): Promise<StatementDto | null> {
    const row = await this.repo.getStatement(userId, statementId);
    if (!row) return null;
    const rejected = await this.repo.rejectManualPayments(userId, statementId);
    if (rejected === 0) throw new HttpError(409, 'nothing_to_undo', 'There is no manual payment to undo.');
    return (await this.listStatementDtos(userId, this.today())).find((bill) => bill.id === statementId) ?? null;
  }

  async rejectDetection(userId: string, paymentId: string): Promise<boolean> {
    return this.repo.rejectDetectedPayment(userId, paymentId);
  }

  async listPossibles(userId: string) {
    return this.repo.listPossibles(userId);
  }

  async confirmPossible(userId: string, id: string, statementId: string) {
    const possible = await this.repo.getPossible(userId, id);
    if (!possible || possible.state !== 'open') throw new HttpError(404, 'not_found', 'Possible payment not found.');
    if (!possible.candidateStatementIds.includes(statementId) && possible.candidateStatementIds.length > 0) {
      throw new HttpError(409, 'not_a_candidate', 'That bill is not one of the possible matches.');
    }
    const amount = possible.amountSatang;
    if (!amount || !possible.paidOn) throw new HttpError(400, 'validation_error', 'This notice has no amount or date to apply.');
    const applied = await this.repo.addStatementPayment(userId, statementId, {
      id: `det_${userId}_${possible.gmailMessageId}`,
      statementId,
      userId,
      kind: 'detected',
      state: 'applied',
      amountSatang: amount,
      paidOn: possible.paidOn,
      gmailMessageId: possible.gmailMessageId,
    });
    if (!applied) throw new HttpError(404, 'not_found', 'Statement not found.');
    await this.repo.updatePossible(userId, id, 'confirmed', statementId);
    return { confirmed: true, statementId };
  }

  async rejectPossible(userId: string, id: string) {
    const updated = await this.repo.updatePossible(userId, id, 'rejected');
    if (!updated) throw new HttpError(404, 'not_found', 'Possible payment not found.');
    return { rejected: true };
  }

  async insightBills(userId: string, today: string) {
    const dtos = await this.listStatementDtos(userId, today);
    return dtos.map((bill) => ({
      id: bill.id,
      userId,
      issuer: bill.issuer,
      issuerNameEn: bill.issuerNameEn,
      issuerNameTh: bill.issuerNameTh,
      last4: bill.last4,
      network: bill.network,
      cardId: bill.cardId,
      statementDate: bill.statementDate,
      dueDate: bill.dueDate,
      fullDueSatang: bill.fullDueSatang,
      minDueSatang: bill.minDueSatang,
      reviewState: bill.reviewState,
      source: bill.source,
      creditLimitSatang: bill.creditLimitSatang,
      status: bill.status,
      paidSatang: bill.paidSatang,
      remainingSatang: bill.remainingSatang,
      dueBucket: bill.dueBucket,
      paidOn: bill.payments.find((payment) => payment.state === 'applied')?.paidOn ?? null,
    }));
  }

  async listStatementDtos(userId: string, today: string): Promise<StatementDto[]> {
    const cards = await this.repo.listCards(userId);
    const byId = new Map(cards.map((card) => [card.id, card]));
    const rows = await this.repo.listStatements(userId);
    return rows.flatMap((row) => {
      const card = byId.get(row.cardId);
      return card ? [toStatementDto(row, card, today)] : [];
    });
  }

  async patchStatement(
    userId: string,
    id: string,
    draft: Draft,
  ): Promise<StoredSyncedStatement | null> {
    const existing = await this.repo.getStatement(userId, id);
    if (!existing) return null;
    if (existing.reviewState !== 'needs_review') {
      throw new HttpError(409, 'not_editable', 'Confirmed statements cannot be edited.');
    }
    return this.repo.updateStatement(userId, id, { draft });
  }

  async confirmStatement(userId: string, id: string): Promise<StoredSyncedStatement | null> {
    const existing = await this.repo.getStatement(userId, id);
    if (!existing) return null;
    return this.repo.updateStatement(userId, id, { reviewState: 'confirmed' });
  }

  async syncUser(userId: string): Promise<SyncReport> {
    const connection = await this.repo.getConnection(userId);
    if (!connection) throw new HttpError(404, 'gmail_not_connected', 'Connect Gmail before syncing.');
    const refreshToken = decryptString(connection.refreshTokenEncrypted, this.encryptionKey);
    const report: SyncReport = {
      created: 0,
      duplicates: 0,
      unparsed: 0,
      needsPassword: [],
      badPassword: [],
      alerts: 0,
      detected: 0,
      possible: 0,
    };
    const { ids, historyId } = await this.messageIds(refreshToken, connection);
    for (const id of ids) {
      if (await this.repo.hasMessage(userId, id)) {
        report.duplicates += 1;
        continue;
      }
      await this.ingest(userId, refreshToken, id, report);
    }
    await this.ingestPayments(userId, refreshToken, report);
    await this.raiseMissingAlerts(userId, report);
    await this.renewWatch(connection, refreshToken, historyId);
    return report;
  }

  /**
   * Daily job: only users whose cards have an expected statement window today.
   * Uses stored refresh tokens — no interactive OAuth.
   */
  async runScheduled(): Promise<{ dueUsers: number; synced: number; failed: number }> {
    const today = this.today();
    const dueUsers = await listDueUserIds(this.repo, today, this.catalog.missingAfterDays);
    let synced = 0;
    let failed = 0;
    for (const userId of dueUsers) {
      try {
        await this.syncUser(userId);
        synced += 1;
      } catch (error: unknown) {
        failed += 1;
        const message = error instanceof Error ? error.message : 'Gmail sync failed';
        console.error(`Gmail sync failed for ${userId}: ${message}`);
      }
    }
    return { dueUsers: dueUsers.length, synced, failed };
  }

  async handlePush(email: string, historyId: string): Promise<void> {
    const connection = await this.repo.findConnectionByEmail(email);
    if (!connection) return;
    connection.historyId = historyId;
    await this.repo.saveConnection(connection);
    await this.syncUser(connection.userId);
  }

  private async ingestPayments(userId: string, refreshToken: string, report: SyncReport): Promise<void> {
    const rules = loadPaymentRules();
    const ids = await this.gmail.searchMessages(refreshToken, buildSearchQuery(rules));
    const today = this.today();
    for (const id of ids) {
      if (await this.repo.hasMessage(userId, id) || (await this.repo.hasPaymentMessage(userId, id))) continue;
      const message = await this.gmail.getMessage(refreshToken, id);
      const rule = rules.find((item) => {
        const from = message.from.toLowerCase();
        const subject = message.subject.toLowerCase();
        return (
          item.fromIncludes.some((needle) => from.includes(needle.toLowerCase())) &&
          item.subjectIncludes.some((needle) => subject.includes(needle.toLowerCase()))
        );
      });
      if (!rule) continue;
      const notice = parsePaymentEmail(`${message.subject}\n${message.text ?? ''}`);
      const issuer = rule.issuer ?? issuerFromText(`${message.subject}\n${message.text ?? ''}`);
      if (!issuer) {
        await this.repo.savePossible({
          id: `poss_${userId}_${id}`,
          userId,
          gmailMessageId: id,
          issuer: null,
          last4: notice.last4,
          amountSatang: notice.amountSatang,
          paidOn: notice.paidOn,
          candidateStatementIds: [],
          state: 'open',
        });
        report.possible += 1;
        continue;
      }
      const cards = await this.repo.listCards(userId);
      const bills: BillRef[] = [];
      for (const row of await this.repo.listStatements(userId)) {
        const card = cards.find((item) => item.id === row.cardId);
        if (!card) continue;
        const remaining = row.draft.fullDueSatang - row.payments.filter((item) => item.state === 'applied').reduce((sum, item) => sum + item.amountSatang, 0);
        if (remaining <= 0) continue;
        bills.push({
          id: row.id,
          userId,
          issuer: card.issuer,
          issuerNameEn: card.nameEn,
          issuerNameTh: card.nameTh,
          last4: card.last4,
          network: card.network,
          cardId: card.id,
          statementDate: row.draft.statementDate,
          dueDate: row.draft.dueDate,
          fullDueSatang: remaining,
          minDueSatang: row.draft.minDueSatang,
          reviewState: row.reviewState,
          source: 'gmail',
          creditLimitSatang: null,
        });
      }
      const decision = classifyPayment({ issuer, notice, bills, today });
      if (decision.action === 'apply') {
        const amount = notice.amountSatang ?? 0;
        await this.repo.addStatementPayment(userId, decision.statementId, {
          id: `det_${userId}_${id}`,
          statementId: decision.statementId,
          userId,
          kind: 'detected',
          state: 'applied',
          amountSatang: amount,
          paidOn: notice.paidOn ?? today,
          gmailMessageId: id,
        });
        report.detected += 1;
      } else if (decision.action === 'possible') {
        await this.repo.savePossible({
          id: `poss_${userId}_${id}`,
          userId,
          gmailMessageId: id,
          issuer,
          last4: notice.last4,
          amountSatang: notice.amountSatang,
          paidOn: notice.paidOn,
          candidateStatementIds: decision.candidateIds,
          state: 'open',
        });
        report.possible += 1;
      }
    }
  }

  private today(): string {
    return formatBangkokIso(this.clock()).slice(0, 10);
  }

  private async messageIds(
    refreshToken: string,
    connection: StoredConnection,
  ): Promise<{ ids: string[]; historyId: string | null }> {
    if (connection.historyId) {
      try {
        const history = await this.gmail.listHistory(refreshToken, connection.historyId);
        return { ids: history.messageIds, historyId: history.historyId };
      } catch {
        // History ids expire. Fall back to a bounded search.
      }
    }
    const ids = await this.gmail.searchMessages(refreshToken, buildSearchQuery(this.catalog.issuers));
    return { ids, historyId: connection.historyId };
  }

  private async ingest(userId: string, refreshToken: string, messageId: string, report: SyncReport): Promise<void> {
    const message = await this.gmail.getMessage(refreshToken, messageId);
    const rule = this.match(message.from, message.subject);
    if (!rule) return;
    const attachment = message.attachments[0];
    if (!attachment) {
      report.unparsed += 1;
      return;
    }
    const bytes = await this.gmail.getAttachment(refreshToken, messageId, attachment.attachmentId);
    const encrypted = await this.repo.getPassword(userId, rule.issuer);
    const password = encrypted ? decryptString(encrypted, this.encryptionKey) : undefined;
    const extracted = await this.pdf.extract(bytes, password);
    if (!extracted.ok) {
      if (extracted.reason === 'password_required' && !report.needsPassword.includes(rule.issuer)) {
        report.needsPassword.push(rule.issuer);
      } else if (extracted.reason === 'password_incorrect' && !report.badPassword.includes(rule.issuer)) {
        report.badPassword.push(rule.issuer);
      } else {
        report.unparsed += 1;
      }
      return;
    }
    const draft = parseIssuerStatement(rule.issuer, extracted.text);
    if (!draft) {
      report.unparsed += 1;
      return;
    }
    const card = await this.repo.upsertCard({
      id: `gcard_${userId}_${rule.issuer}_${draft.last4}`,
      userId,
      issuer: rule.issuer,
      nameEn: rule.nameEn,
      nameTh: rule.nameTh,
      network: draft.network,
      last4: draft.last4,
      statementDay: null,
    });
    const saved = await this.repo.saveStatement({
      id: `gst_${userId}_${messageId}`,
      userId,
      cardId: card.id,
      gmailMessageId: messageId,
      fingerprint: fingerprint(draft.issuer, draft.last4, draft.periodEnd),
      draft,
      reviewState: 'needs_review',
      settlementState: 'open',
      payments: [],
    });
    if (!saved.created) {
      report.duplicates += 1;
      return;
    }
    report.created += 1;
    const dates = await this.repo.statementDates(userId, card.id);
    const day = learnStatementDay(dates);
    if (day !== null) await this.repo.setStatementDay(card.id, day);
  }

  private match(from: string, subject: string): IssuerRule | null {
    const fromLower = from.toLowerCase();
    const subjectLower = subject.toLowerCase();
    for (const rule of this.catalog.issuers) {
      const fromHit = rule.fromIncludes.some((needle) => fromLower.includes(needle.toLowerCase()));
      const subjectHit = rule.subjectIncludes.some((needle) => subjectLower.includes(needle.toLowerCase()));
      if (fromHit && subjectHit) return rule;
    }
    return null;
  }

  private async raiseMissingAlerts(userId: string, report: SyncReport): Promise<void> {
    const today = this.today();
    for (const card of await this.repo.listCards(userId)) {
      if (card.statementDay === null) continue;
      const dates = await this.repo.statementDates(userId, card.id);
      const window = syncWindow({
        today,
        statementDay: card.statementDay,
        statementDates: dates,
        missingAfterDays: this.catalog.missingAfterDays,
      });
      if (window !== 'missing') continue;
      const created = await this.repo.saveAlert({
        id: `alert_${userId}_${card.issuer}_${card.last4}_${today.slice(0, 7)}`,
        userId,
        issuer: card.issuer,
        last4: card.last4,
        cycle: today.slice(0, 7),
        kind: 'statement_missing',
      });
      if (created) report.alerts += 1;
    }
  }

  private async renewWatch(connection: StoredConnection, refreshToken: string, historyId: string | null): Promise<void> {
    let watchExpiration = connection.watchExpiration;
    let nextHistory = historyId ?? connection.historyId;
    if (this.pubsubTopic && this.watchDue(watchExpiration)) {
      const watched = await this.gmail.watch(refreshToken, this.pubsubTopic);
      if (watched.historyId) nextHistory = watched.historyId;
      if (watched.expirationMs) {
        watchExpiration = new Date(Number(watched.expirationMs)).toISOString();
      }
    }
    await this.repo.saveConnection({
      ...connection,
      historyId: nextHistory,
      watchExpiration,
    });
  }

  private watchDue(expiration: string | null): boolean {
    if (!expiration) return true;
    const expires = Date.parse(expiration);
    if (Number.isNaN(expires)) return true;
    return expires - this.clock().getTime() < 24 * 60 * 60 * 1000;
  }
}
