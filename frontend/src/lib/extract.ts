// Finds identifiers in evidence text that are worth tracking as entities: phones, cards, links,
// @handles, e-mails, crypto wallets, IBANs. Runs in the browser only; nothing is sent anywhere.
import type { EntityType } from '../services/types';

export interface Candidate {
  type: EntityType;
  label: string;
  /** Text as it appears in the evidence. */
  match: string;
}

const PHONE = /(?:\+7|8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]?\d{2}[\s-]?\d{2}\b/g;
const CARD = /\b(?:\d{4}[\s-]?){3}\d{4}\b/g;
const MASKED_CARD = /\b\d{4}[\s-]?[\d*]{2}\*{2}[\s-]?\*{4}[\s-]?\d{4}\b/g;
const URL_RE = /\b(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s"'<>«»]*)?/gi;
const HANDLE = /(?<![\w.@])@[a-z0-9_]{4,32}\b/gi;
const EMAIL = /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g;
const WALLET = /\b(?:T[1-9A-HJ-NP-Za-km-z]{33}|0x[a-fA-F0-9]{40}|bc1[a-z0-9]{25,59}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})\b/g;
const IBAN = /\bKZ\d{2}[A-Z0-9]{3}\d{13}\b/g;

export const normalizePhone = (s: string) => {
  const d = s.replace(/\D/g, '').replace(/^8/, '7');
  return d.length === 11 ? `+${d[0]} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}` : s.trim();
};

/** Full card numbers are masked to the first 6 and last 4 digits, the usual safe form. */
export const maskCard = (s: string) => {
  const d = s.replace(/\D/g, '');
  return d.length === 16 ? `${d.slice(0, 4)} ${d.slice(4, 6)}** **** ${d.slice(12)}` : s.trim();
};

const key = (type: EntityType, label: string) => `${type}:${label.toLowerCase().replace(/\s+/g, '')}`;

export function extractCandidates(text: string): Candidate[] {
  const found = new Map<string, Candidate>();
  const add = (type: EntityType, label: string, match: string) => {
    const k = key(type, label);
    if (!found.has(k)) found.set(k, { type, label, match });
  };
  const emails = new Set<string>();
  for (const m of text.matchAll(EMAIL)) {
    emails.add(m[0]);
    add('account', m[0].toLowerCase(), m[0]);
  }
  for (const m of text.matchAll(MASKED_CARD)) add('card', m[0].replace(/-/g, ' '), m[0]);
  for (const m of text.matchAll(CARD)) add('card', maskCard(m[0]), m[0]);
  for (const m of text.matchAll(PHONE)) add('phone', normalizePhone(m[0]), m[0]);
  for (const m of text.matchAll(IBAN)) add('account', m[0], m[0]);
  for (const m of text.matchAll(WALLET)) add('wallet', m[0], m[0]);
  for (const m of text.matchAll(HANDLE)) if (![...emails].some((e) => e.includes(m[0]))) add('account', m[0], m[0]);
  for (const m of text.matchAll(URL_RE)) {
    const v = m[0].replace(/[.,;:!?)]+$/, '');
    if ([...emails].some((e) => e.includes(v))) continue;
    if (/^\d+(\.\d+)+$/.test(v)) continue; // amounts like 15.000
    add('link', v, m[0]);
  }
  return [...found.values()];
}

/** Candidates from several texts, minus those that already exist as entities. */
const hostOf = (s: string) => {
  try {
    return new URL(/^https?:\/\//i.test(s) ? s : `http://${s}`).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return s.toLowerCase();
  }
};

export function newCandidates(texts: { id: number; text: string }[], existing: { type: EntityType; label: string }[]) {
  const have = new Set(existing.map((e) => key(e.type, e.type === 'phone' ? normalizePhone(e.label) : e.label)));
  // A link entity usually names the site: any URL on the same host is already covered.
  const hosts = new Set(existing.filter((e) => e.type === 'link').map((e) => hostOf(e.label)));
  const out = new Map<string, Candidate & { evidenceIds: number[] }>();
  for (const { id, text } of texts) {
    for (const c of extractCandidates(text)) {
      const k = key(c.type, c.label);
      if (have.has(k) || (c.type === 'link' && hosts.has(hostOf(c.label)))) continue;
      const prev = out.get(k);
      if (prev) prev.evidenceIds.push(id);
      else out.set(k, { ...c, evidenceIds: [id] });
    }
  }
  return [...out.values()];
}

/** Suggests an evidence type from its content (only when the user has not chosen one). */
export function guessEvidenceType(text: string): 'link' | 'payment' | 'account' | null {
  const t = text.trim();
  if (/^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(t)) return 'link';
  if (/(перев[её]л|оплат|заплатил|₸|тенге|тг\b|руб|\$|сумм)/i.test(t) && /\d/.test(t)) return 'payment';
  if (/^@[a-z0-9_]{3,}$/i.test(t)) return 'account';
  return null;
}

/** Amount in tenge mentioned in a payment text, e.g. "15 000 ₸" -> 15000. */
export function guessAmount(text: string): number | null {
  const m = text.match(/(\d{1,3}(?:[\s ]\d{3})+|\d+)\s*(?:₸|тг|тенге|kzt)/i);
  if (!m) return null;
  const n = Number(m[1]!.replace(/\D/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}
