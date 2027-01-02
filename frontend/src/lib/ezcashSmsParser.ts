/**
 * Dialog eZ Cash Sri Lanka SMS Parser & Multi-App Payload Extractor
 * Supports Incoming SMS to URL Forwarder (bogkonstantin), SMS-Forwarder (ronylicha),
 * sms2webhook, MacroDroid, JSON webhooks, form-urlencoded, and plain text.
 */

export interface ExtractedSmsPayload {
  smsSender: string;
  rawMessage: string;
  receivedAtIso: string;
  isTestPing: boolean;
}

export interface ParsedEzCashSms {
  valid: boolean;
  ignoredReason?: string;
  trxId?: string;
  amount?: number;
  senderPhone?: string | null;
}

const TRUSTED_EZCASH_SENDERS = [
  'ezcash',
  'ez cash',
  'dialog',
  'genie',
  '444',
  '777',
  '0777',
  '94777',
  'mobitel',
  'mcash',
  'hutch',
];

const OUTGOING_OR_NON_PAYMENT_PATTERNS = [
  /\byou\s+have\s+sent\b/i,
  /\bsent\s+(?:rs\.?|lkr)\b/i,
  /\bpaid\s+(?:rs\.?|lkr)\b/i,
  /\byou\s+have\s+paid\b/i,
  /\btransferred\s+(?:rs\.?|lkr)\s*[0-9.,]+\s+to\b/i,
  /\bdebited\b/i,
  /\bwithdrawn\b/i,
  /\bcash\s*out\b/i,
  /\bbill\s+payment\s+of\b/i,
  /\breload\s+of\b/i,
  /\bone[\s-]?time\s+password\b/i,
  /\botp\b/i,
  /\bverification\s+code\b/i,
  /\bpin\s+(?:is|code|reset)\b/i,
];

const INCOMING_CREDIT_PATTERNS = [
  /\breceived\b/i,
  /\bnet\s+received\b/i,
  /\brecharged\b/i,
  /\bcredited\b/i,
  /\bcash[\s-]?in\b/i,
  /\bdeposited\b/i,
  /\bpayment\s+from\b/i,
  /\btransfer\s+from\b/i,
  /\badded\s+to\s+your\s+ez\s*cash\b/i,
];

export function normalizeTrxId(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^#+/, '')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .toUpperCase();
}

export function isTrustedEzCashSender(smsSender: string): boolean {
  const clean = String(smsSender || '').toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  if (!clean) return false;
  return TRUSTED_EZCASH_SENDERS.some((allowed) => clean.includes(allowed));
}

function parseTimestampToIso(val: unknown): string {
  if (val === undefined || val === null || val === '') {
    return new Date().toISOString();
  }
  const num = Number(val);
  if (Number.isFinite(num) && num > 1_000_000_000) {
    // Handle both Unix seconds and Unix milliseconds
    const ms = num < 10_000_000_000 ? num * 1000 : num;
    const d = new Date(ms);
    if (!isNaN(d.getTime())) return d.toISOString();
  }
  const d = new Date(String(val));
  if (!isNaN(d.getTime())) return d.toISOString();
  return new Date().toISOString();
}

/**
 * Extracts SMS sender, message body, and timestamp from any common Android forwarder payload
 */
export function extractSmsPayload(body: any): ExtractedSmsPayload {
  if (typeof body === 'string') {
    const trimmed = body.trim();
    return {
      smsSender: '',
      rawMessage: trimmed,
      receivedAtIso: new Date().toISOString(),
      isTestPing: trimmed.toLowerCase() === 'ping' || trimmed.toLowerCase() === 'test',
    };
  }

  const obj = body && typeof body === 'object' ? body : {};
  const nested = obj.data && typeof obj.data === 'object' ? obj.data : obj.payload && typeof obj.payload === 'object' ? obj.payload : obj;

  const smsSender = String(
    obj.from ??
      obj.sender ??
      obj.phone ??
      obj.address ??
      obj.originatingAddress ??
      obj.sms_sender ??
      nested.from ??
      nested.sender ??
      ''
  ).trim();

  const rawMessage = String(
    obj.text ??
      obj.message ??
      obj.content ??
      obj.body ??
      obj.msg ??
      obj.sms ??
      obj.raw_message ??
      nested.text ??
      nested.message ??
      nested.content ??
      nested.body ??
      ''
  ).trim();

  const receivedAtIso = parseTimestampToIso(
    obj.receivedStamp ??
      obj.sentStamp ??
      obj.receivedAt ??
      obj.timestamp ??
      obj.date ??
      nested.receivedAt ??
      nested.timestamp
  );

  const isTestPing =
    Boolean(obj.test === true || obj.test === 'true' || obj.ping === true) ||
    rawMessage.toLowerCase() === 'ping' ||
    rawMessage.toLowerCase() === 'test';

  return {
    smsSender,
    rawMessage,
    receivedAtIso,
    isTestPing,
  };
}

/**
 * Parses a Dialog eZ Cash incoming payment SMS into { trxId, amount, senderPhone }.
 * Strictly ignores outgoing transfers, OTPs, and non-payment SMS.
 */
export function parseDialogEzCashSms(
  rawMessage: string,
  smsSender: string = '',
  options: { allowAnySender?: boolean } = {}
): ParsedEzCashSms {
  const message = String(rawMessage || '').replace(/\s+/g, ' ').trim();
  if (!message || message.length < 10) {
    return { valid: false, ignoredReason: 'SMS body is empty or too short.' };
  }

  // 1. Optional strict SMS sender validation (unless merchant disabled it for testing)
  if (!options.allowAnySender && smsSender) {
    if (!isTrustedEzCashSender(smsSender)) {
      return {
        valid: false,
        ignoredReason: `Ignored SMS from non-eZ Cash sender "${smsSender}".`,
      };
    }
  }

  // 2. Reject outgoing payments, OTPs, and non-credit alerts
  for (const pat of OUTGOING_OR_NON_PAYMENT_PATTERNS) {
    if (pat.test(message)) {
      return {
        valid: false,
        ignoredReason: 'Ignored outgoing transfer, OTP, or non-credit SMS.',
      };
    }
  }

  // 3. Require incoming credit keyword
  const looksIncoming = INCOMING_CREDIT_PATTERNS.some((pat) => pat.test(message));
  if (!looksIncoming) {
    return {
      valid: false,
      ignoredReason: 'SMS does not match an incoming eZ Cash payment alert.',
    };
  }

  // 4. Strip balance & service charge figures (instead of slicing off the tail!) so
  //    real Dialog SMS formats like "Current Bal: 40069.55 Service Charge: 0.00 Net Received: 37.55 RN: 2026..."
  //    and on-device "[BAL MASKED]" strings parse 100% accurately!
  const cleanedForAmount = message
    .replace(/\[(?:bal(?:ance)?\s*(?:masked|hidden))\]/gi, ' ')
    .replace(
      /(?:your\s+new\s+|new\s+|avail(?:able)?\s+|avl\.?\s*|curr(?:ent)?\s+|e?z\s*cash\s+)?bal(?:ance)?\s*(?:is|:|=|-)?\s*(?:lkr|rs\.?|රු\.?)?\s*[0-9,]+(?:\.[0-9]{1,2})?/gi,
      ' '
    )
    .replace(/service\s*charge\s*[:=-]?\s*(?:lkr|rs\.?|රු\.?)?\s*[0-9,]+(?:\.[0-9]{1,2})?/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Priority extraction:
  // 1) "Net Received: 37.55" (real Dialog eZ Cash format — often has NO "Rs." / "LKR")
  // 2) "Rs. 500.00" / "LKR 500.00" / "500.00 LKR"
  // 3) "received 500.00" / "topup 37.55" / "credited with 500.00" / "amount: 500.00"
  const amountMatch =
    cleanedForAmount.match(/\bnet\s+received\s*[:=-]?\s*(?:rs\.?|lkr|රු\.?)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i) ||
    cleanedForAmount.match(/(?:rs\.?|lkr|රු\.?)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i) ||
    cleanedForAmount.match(/([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:rs\.?|lkr|රු\.?)/i) ||
    cleanedForAmount.match(
      /\b(?:received|credited|deposited|top[\s-]?up|recharge(?:d)?|cash[\s-]?in|amount)\s*(?:of|with|by|:|=)?\s*(?:rs\.?|lkr|රු\.?)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i
    );

  if (!amountMatch || !amountMatch[1]) {
    return { valid: false, ignoredReason: 'Could not extract LKR payment amount from SMS.' };
  }

  const parsedAmount = Number(amountMatch[1].replace(/,/g, ''));
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    return { valid: false, ignoredReason: 'Extracted payment amount is invalid.' };
  }

  // 5. Extract Reference / RN / Transaction ID
  const rnPatterns = [
    /\b(?:ref(?:erence)?\s*(?:no\.?|number|num|#)?|r\.?\s*n\.?|trx\s*id|txn\s*id|trans(?:action)?\s*(?:id|no\.?|ref)?|receipt\s*(?:no\.?|id)?)\s*[:#\-]?\s*([A-Za-z0-9]{6,32})\b/i,
    /\bRN\s*([0-9]{6,24})\b/i,
  ];

  let rawTrxId = '';
  for (const pat of rnPatterns) {
    const m = message.match(pat);
    if (m && m[1]) {
      rawTrxId = m[1];
      break;
    }
  }

  const trxId = normalizeTrxId(rawTrxId);
  if (!trxId || trxId.length < 6) {
    return { valid: false, ignoredReason: 'Could not extract a valid RN / Transaction ID from SMS.' };
  }

  // 6. Extract payer phone number OR retailer/shop name (e.g. "by Global Village Communication Rs.4050.00")
  let senderPhone: string | null = null;
  const senderPhoneMatch = message.match(/\b(?:from|by)\s+(\+?94\d{9}|0\d{9}|7\d{8})\b/i);
  if (senderPhoneMatch && senderPhoneMatch[1]) {
    senderPhone = senderPhoneMatch[1].trim();
  } else {
    const shopMatch = message.match(
      /\b(?:from|by)\s+([A-Za-z][A-Za-z0-9 &.,'-]{2,48}?)(?=\s+(?:rs\.?|lkr|dialog\s+pay|current\s+bal|\[bal|\d{2}\/\d{2}\/\d{4}|[0-9,]+\.\d{2})|$)/i
    );
    if (shopMatch && shopMatch[1]) {
      const cleanedShop = shopMatch[1].trim().replace(/[.,:-]+$/, '').trim();
      if (cleanedShop.length >= 3) senderPhone = cleanedShop.slice(0, 60);
    }
  }

  return {
    valid: true,
    trxId,
    amount: Math.round(parsedAmount * 100) / 100,
    senderPhone,
  };
}
