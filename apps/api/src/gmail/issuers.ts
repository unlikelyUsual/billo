import fs from 'node:fs';
import path from 'node:path';

import { ISSUER_IDS, type IssuerId } from '../domain';

export type IssuerRule = {
  issuer: IssuerId;
  nameEn: string;
  nameTh: string;
  fromIncludes: string[];
  subjectIncludes: string[];
};

export type IssuerCatalog = {
  missingAfterDays: number;
  issuers: IssuerRule[];
};

const issuerSet = new Set<string>(ISSUER_IDS);

export function loadIssuerCatalog(filePath?: string): IssuerCatalog {
  const resolved =
    filePath ??
    process.env.GMAIL_ISSUER_RULES_PATH ??
    path.resolve(__dirname, '../../../../packages/contracts/gmail-issuers.json');
  const raw = JSON.parse(fs.readFileSync(resolved, 'utf8')) as IssuerCatalog;
  for (const rule of raw.issuers) {
    if (!issuerSet.has(rule.issuer)) {
      throw new Error(`Unknown issuer rule ${rule.issuer}`);
    }
  }
  return raw;
}

export function matchIssuer(
  message: { from: string; subject: string },
  rules: readonly IssuerRule[],
): IssuerRule | null {
  const from = message.from.toLowerCase();
  const subject = message.subject.toLowerCase();
  for (const rule of rules) {
    const fromHit = rule.fromIncludes.some((needle) => from.includes(needle.toLowerCase()));
    const subjectHit = rule.subjectIncludes.some((needle) => subject.includes(needle.toLowerCase()));
    if (fromHit && subjectHit) return rule;
  }
  return null;
}

export type PaymentRule = Omit<IssuerRule, 'issuer'> & { issuer: IssuerId | null };

export function loadPaymentRules(filePath?: string): PaymentRule[] {
  const resolved =
    filePath ??
    process.env.GMAIL_PAYMENT_RULES_PATH ??
    path.resolve(__dirname, '../../../../packages/contracts/gmail-payments.json');
  const raw = JSON.parse(fs.readFileSync(resolved, 'utf8')) as { issuers: PaymentRule[] };
  return raw.issuers;
}

export function issuerFromText(text: string): IssuerId | null {
  const value = text.toLowerCase();
  if (value.includes('kasikorn') || value.includes('kbank') || value.includes('กสิกร')) return 'kbank';
  if (value.includes('scb') || value.includes('siam commercial') || value.includes('ไทยพาณิชย์')) return 'scb';
  if (value.includes('bangkok bank') || value.includes('กรุงเทพ')) return 'bbl';
  if (value.includes('krungsri') || value.includes('กรุงศรี')) return 'krungsri';
  if (value.includes('ktc') || value.includes('เคทีซี')) return 'ktc';
  if (value.includes('ttb') || value.includes('ทหารไทย')) return 'ttb';
  if (value.includes('uob') || value.includes('ยูโอบี')) return 'uob';
  if (value.includes('citi') || value.includes('ซิตี้')) return 'citi';
  return null;
}

export function buildSearchQuery(
  rules: readonly { fromIncludes: string[]; subjectIncludes: string[] }[],
): string {
  const froms = [...new Set(rules.flatMap((rule) => rule.fromIncludes))].map((value) => `from:${value}`);
  const subjects = [...new Set(rules.flatMap((rule) => rule.subjectIncludes))].map(
    (value) => `subject:${value.includes(' ') ? `"${value}"` : value}`,
  );
  return `(${froms.join(' OR ')}) (${subjects.join(' OR ')}) has:attachment filename:pdf newer_than:400d`;
}
