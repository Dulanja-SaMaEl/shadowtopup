import crypto from 'crypto';
import { parseDialogEzCashSms } from './ezcashSmsParser';

export interface BankParserRule {
  code: string;
  name: string;
  senderIds: string[]; // Official alphanumeric sender IDs / app package keywords
  enabled: boolean;
}

export interface ParsedGatewayAlert {
  valid: boolean;
  kind: 'ezcash' | 'bank' | 'ignored';
  bankCode?: string;
  bankName?: string;
  trxId?: string | null; // eZ Cash RN or Bank TX Ref
  referenceCode?: string | null; // Short customer reference code (e.g. SH4829, PAY1234)
  amount?: number;
  senderPhone?: string | null;
  senderName?: string | null;
  accountLast4?: string | null;
  sanitizedMessage: string;
  dedupeHash?: string;
  ignoredReason?: string;
}

/**
 * Comprehensive Sri Lankan Bank & Mobile Wallet Registry (editable remotely from Admin!)
 */
export const DEFAULT_SRI_LANKA_BANK_RULES: BankParserRule[] = [
  { code: 'EZCASH', name: 'Dialog eZ Cash', senderIds: ['ezcash', 'dialog', 'ez cash', 'ez-cash', '888', '777'], enabled: true },
  { code: 'BOC', name: 'Bank of Ceylon (BOC)', senderIds: ['boc', 'bocalert', 'bocsmart', 'bankofceylon', 'boc_alert', 'boc_sms'], enabled: true },
  { code: 'COMBANK', name: 'Commercial Bank', senderIds: ['combank', 'commbank', 'commercial', 'com_bank', 'cbcl'], enabled: true },
  { code: 'SAMPATH', name: 'Sampath Bank', senderIds: ['sampath', 'sampathtxn', 'sampathbank', 'vishwa', 'sampath_bnk'], enabled: true },
  { code: 'HNB', name: 'Hatton National Bank (HNB)', senderIds: ['hnb', 'hnbalert', 'hnbsolo', 'hatton'], enabled: true },
  { code: 'PEOPLES', name: "People's Bank", senderIds: ['peoples', 'peoplesbank', 'pbank', 'pb_alert', 'peopleswave'], enabled: true },
  { code: 'NDB', name: 'NDB Bank', senderIds: ['ndb', 'ndbbank', 'ndbneos', 'ndb_alert'], enabled: true },
  { code: 'SEYLAN', name: 'Seylan Bank', senderIds: ['seylan', 'seylanbank', 'seylan_bnk'], enabled: true },
  { code: 'NTB', name: 'Nations Trust / FriMi', senderIds: ['ntb', 'nationstrust', 'frimi', 'ntb_alert'], enabled: true },
  { code: 'DFCC', name: 'DFCC Bank', senderIds: ['dfcc', 'dfccbank', 'dfcc_alert', 'df-alert', 'dfalert'], enabled: true },
  { code: 'PABC', name: 'Pan Asia Bank', senderIds: ['pabc', 'panasia', 'panasiabank'], enabled: true },
  { code: 'UNION', name: 'Union Bank', senderIds: ['unionbank', 'ubc', 'ubgo'], enabled: true },
  { code: 'NSB', name: 'National Savings Bank (NSB)', senderIds: ['nsb', 'nsbbank', 'nsbpay'], enabled: true },
  { code: 'CARGILLS', name: 'Cargills Bank', senderIds: ['cargills', 'cargillsbnk', 'cargillsbank'], enabled: true },
  { code: 'AMANA', name: 'Amana Bank', senderIds: ['amana', 'amanabank'], enabled: true },
  { code: 'SCB', name: 'Standard Chartered LK', senderIds: ['scb', 'stanchart', 'scbank'], enabled: true },
  { code: 'HSBC', name: 'HSBC Sri Lanka', senderIds: ['hsbc', 'hsbclk'], enabled: true },
  { code: 'MCASH', name: 'Mobitel mCash', senderIds: ['mcash', 'mobitel'], enabled: true },
  { code: 'GENIE', name: 'Dialog Genie / LankaQR', senderIds: ['genie', 'lankaqr', 'justpay'], enabled: true },
];

const DEBIT_OR_NON_CREDIT_KEYWORDS = [
  'debited',
  'debit of',
  'transfer debit',
  'outward',
  'withdrawn',
  'withdrawal',
  'paid to',
  'transferred to',
  'sent to',
  'you have sent',
  'purchase of',
  'pos purchase',
  'atm withdrawal',
  'one time password',
  'verification code',
  'otp is',
  'otp:',
  'failed',
  'unsuccessful',
  'declined',
  'reversed',
  'reversal',
  'insufficient',
  'bill payment',
];

const CREDIT_KEYWORDS = [
  'credited',
  'transfer credit',
  'credit of',
  'credit rs',
  'credit lkr',
  'cr rs',
  'cr lkr',
  'received',
  'deposited',
  'deposit of',
  'inward',
  'cr.',
  ' cr ',
  'transfer from',
  'cefts credit',
  'slips credit',
  'fund transfer received',
  'money received',
];

/**
 * HARD SECURITY CHECK: Rejects regular 9–12 digit mobile numbers (e.g. +94771234567, 0771234567)
 * so an attacker cannot spoof a bank/eZCash credit alert by texting from their personal SIM.
 */
export function isNumericPersonalPhoneSender(sender: string): boolean {
  const trimmed = String(sender || '').trim();
  if (!trimmed) return true;
  // Purely numeric senders longer than 6 digits (or starting with + / 07 / 947) are personal SIMs
  const digitsOnly = trimmed.replace(/[\s\-()]/g, '');
  if (/^\+?\d{7,15}$/.test(digitsOnly)) return true;
  if (/^(?:\+?94|0)7\d{8}$/.test(digitsOnly)) return true;
  return false;
}

/**
 * Strips personal account balance figures from bank/eZ Cash SMS before persisting to DB (privacy-first).
 */
export function stripBalanceFromMessage(rawText: string): string {
  return String(rawText || '')
    .replace(
      /(?:avail(?:able)?\s*bal(?:ance)?|avl\.?\s*bal\.?|new\s+(?:ez\s*cash\s+)?bal(?:ance)?|curr(?:ent)?\s*bal(?:ance)?|bal(?:ance)?\s*(?:avail(?:able)?|curr(?:ent)?|new)?)\s*(?:is|:|=|-)?\s*(?:lkr|rs\.?|රු\.?)?\s*[0-9,]+(?:\.\d{1,2})?/gi,
      '[Balance Hidden]'
    )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

/**
 * Matches sender string against active Sri Lankan Bank / Wallet registry.
 */
export function matchBankRuleBySender(
  sender: string,
  rules: BankParserRule[] = DEFAULT_SRI_LANKA_BANK_RULES
): BankParserRule | null {
  const clean = String(sender || '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '');
  if (!clean) return null;

  for (const rule of rules) {
    if (!rule.enabled) continue;
    for (const id of rule.senderIds) {
      const normId = id.toLowerCase().replace(/[^a-z0-9_]/g, '');
      if (!normId) continue;
      if (clean === normId || clean.includes(normId) || (normId.length >= 4 && normId.includes(clean))) {
        return rule;
      }
    }
  }
  return null;
}

/**
 * Extracts LKR amount from a bank credit SMS (after stripping balance text so we never read balance as amount!).
 */
function extractBankCreditAmount(sanitizedNoBalance: string): number | null {
  const patterns: RegExp[] = [
    /(?:transfer\s+credit|credited|received|deposited|credit\s+of|deposit\s+of|inward(?:\s+cefts)?)\s*(?:with|of|for|:)?\s*(?:lkr|rs\.?|රු\.?)\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i,
    /(?:lkr|rs\.?|රු\.?)\s*([0-9][0-9,]*(?:\.\d{1,2})?)\s*(?:has\s+been\s+)?(?:credited|received|deposited)/i,
    /(?:amount|amt)\s*[:=-]?\s*(?:lkr|rs\.?|රු\.?)\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i,
    /(?:lkr|rs\.?)\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i,
  ];

  for (const re of patterns) {
    const m = sanitizedNoBalance.match(re);
    if (m?.[1]) {
      const num = parseFloat(m[1].replace(/,/g, ''));
      if (Number.isFinite(num) && num > 0 && num < 50_000_000) {
        return Math.round(num * 100) / 100;
      }
    }
  }
  return null;
}

/**
 * Extracts our short alphanumeric payment reference code (e.g. SP4829, SH9102, PAY4829)
 * or explicit Remarks/Ref code from a bank credit SMS.
 */
function extractBankReferenceCode(text: string): string | null {
  // 1. High-confidence ShadowPay reference code pattern: SP + 4-8 alphanumeric chars (e.g. SP48K92)
  const directShadow = text.match(/\b(SP[A-Z0-9]{4,8})\b/i);
  if (directShadow?.[1]) return directShadow[1].toUpperCase();

  // 2. Explicit Remarks / Narrative / Ref label
  const labeled = text.match(
    /(?:rem(?:ark|arks)?|desc(?:ription)?|narr(?:ative)?|ref(?:erence)?(?:\s*no\.?)?|memo)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\-_]{3,24})/i
  );
  if (labeled?.[1]) {
    const val = labeled[1].toUpperCase();
    if (!['CEFTS', 'SLIPS', 'JUSTPAY', 'ONLINE', 'CREDIT', 'BANK', 'LKR'].includes(val)) {
      return val;
    }
  }
  return null;
}

function extractBankTxRef(text: string): string | null {
  const m = text.match(/(?:tx(?:n)?\s*id|ref(?:erence)?\s*(?:no|id|#)|tr(?:x|n)\s*(?:no|id)|rn)\s*[:#\-]?\s*([A-Z0-9]{6,26})/i);
  return m?.[1] ? m[1].toUpperCase() : null;
}

function extractAccountLast4(text: string): string | null {
  const m = text.match(/(?:a\/c|acc(?:ount)?|ac)\s*(?:no\.?)?\s*[:#\-]?\s*[xX*]*(\d{4,})\b/i);
  if (!m?.[1]) return null;
  return m[1].slice(-4);
}

function extractSenderName(text: string): string | null {
  const m = text.match(/\bfrom\s+([A-Za-z0-9 ._-]{3,40}?)(?:\s+(?:on|via|ref|rem|avl|bal|at)\b|[.,;]|$)/i);
  return m?.[1] ? m[1].trim() : null;
}

/**
 * Universal Gateway Alert Parser — handles BOTH Dialog eZ Cash AND all Sri Lankan Banks
 * from Android SMS or Bank App Push Notifications.
 */
export function parseGatewayAlert(
  rawMessage: string,
  smsSender: string,
  options?: {
    rules?: BankParserRule[];
    allowAnySender?: boolean;
    sourceChannel?: 'sms' | 'notification';
    receivedAtIso?: string;
  }
): ParsedGatewayAlert {
  const raw = String(rawMessage || '').trim();
  const sender = String(smsSender || '').trim();
  const sanitized = stripBalanceFromMessage(raw);
  const rules = options?.rules && options.rules.length > 0 ? options.rules : DEFAULT_SRI_LANKA_BANK_RULES;

  if (!raw || raw.length < 10) {
    return { valid: false, kind: 'ignored', sanitizedMessage: sanitized, ignoredReason: 'Empty or too short message.' };
  }

  // HARD ANTI-SPOOFING GUARD: Never trust SMS sent from personal 10-digit mobile numbers unless explicitly testing
  if (!options?.allowAnySender && options?.sourceChannel !== 'notification' && isNumericPersonalPhoneSender(sender)) {
    return {
      valid: false,
      kind: 'ignored',
      sanitizedMessage: sanitized,
      ignoredReason: `Blocked personal phone sender "${sender}" (anti-spoofing protection).`,
    };
  }

  // 1. Check Dialog eZ Cash first using dedicated eZ Cash parser
  const matchedRule = matchBankRuleBySender(sender, rules);
  const looksLikeEzCash =
    matchedRule?.code === 'EZCASH' ||
    /\bez\s*cash\b/i.test(raw) ||
    /\bref(?:erence)?\s*no\.?\s*[:#-]?\s*20\d{10,14}\b/i.test(raw);

  if (looksLikeEzCash && (!matchedRule || matchedRule.code === 'EZCASH')) {
    const ezParsed = parseDialogEzCashSms(raw, sender, { allowAnySender: options?.allowAnySender });
    if (ezParsed.valid && ezParsed.trxId && ezParsed.amount) {
      return {
        valid: true,
        kind: 'ezcash',
        bankCode: 'EZCASH',
        bankName: 'Dialog eZ Cash',
        trxId: ezParsed.trxId,
        amount: ezParsed.amount,
        senderPhone: ezParsed.senderPhone || null,
        sanitizedMessage: sanitized,
        dedupeHash: crypto.createHash('sha256').update(`EZCASH:${ezParsed.trxId}`).digest('hex').slice(0, 32),
      };
    }
    if (matchedRule?.code === 'EZCASH') {
      return {
        valid: false,
        kind: 'ignored',
        sanitizedMessage: sanitized,
        ignoredReason: ezParsed.ignoredReason || 'Not an incoming Dialog eZ Cash credit SMS.',
      };
    }
  }

  // 2. Bank Transfer / Wallet Credit Parsing (All Sri Lankan Banks)
  if (!matchedRule && !options?.allowAnySender) {
    return {
      valid: false,
      kind: 'ignored',
      sanitizedMessage: sanitized,
      ignoredReason: `Sender "${sender}" is not in the whitelisted Sri Lankan bank registry.`,
    };
  }

  const lower = sanitized.toLowerCase();

  // Reject OTPs, debits, withdrawals, failed transfers
  for (const kw of DEBIT_OR_NON_CREDIT_KEYWORDS) {
    if (lower.includes(kw)) {
      return {
        valid: false,
        kind: 'ignored',
        sanitizedMessage: sanitized,
        ignoredReason: `Ignored non-credit message (matched "${kw}").`,
      };
    }
  }

  // Require positive credit indicator
  const hasCredit = CREDIT_KEYWORDS.some((kw) => lower.includes(kw));
  if (!hasCredit) {
    return {
      valid: false,
      kind: 'ignored',
      sanitizedMessage: sanitized,
      ignoredReason: 'Message does not contain a bank credit/deposit indicator.',
    };
  }

  const amount = extractBankCreditAmount(sanitized);
  if (!amount || amount <= 0) {
    return {
      valid: false,
      kind: 'ignored',
      sanitizedMessage: sanitized,
      ignoredReason: 'Could not extract a valid LKR credit amount.',
    };
  }

  const bankCode = matchedRule?.code || 'BANK_GENERIC';
  const bankName = matchedRule?.name || sender || 'Sri Lankan Bank';
  const referenceCode = extractBankReferenceCode(sanitized);
  const bankTxRef = extractBankTxRef(sanitized);
  const accountLast4 = extractAccountLast4(sanitized);
  const senderName = extractSenderName(sanitized);

  // Build deterministic deduplication fingerprint (so Android 5-min inbox re-scan never duplicates a receipt!)
  const minuteBucket = options?.receivedAtIso
    ? new Date(options.receivedAtIso).toISOString().slice(0, 16)
    : new Date().toISOString().slice(0, 16);
  const fingerprintInput = bankTxRef
    ? `BANK:${bankCode}:TX:${bankTxRef}`
    : `BANK:${bankCode}:AMT:${amount.toFixed(2)}:REF:${referenceCode || ''}:AC:${accountLast4 || ''}:MIN:${minuteBucket}:${sanitized.slice(0, 80)}`;
  const dedupeHash = crypto.createHash('sha256').update(fingerprintInput).digest('hex').slice(0, 32);

  return {
    valid: true,
    kind: 'bank',
    bankCode,
    bankName,
    trxId: bankTxRef,
    referenceCode,
    amount,
    senderName,
    accountLast4,
    sanitizedMessage: sanitized,
    dedupeHash,
  };
}
