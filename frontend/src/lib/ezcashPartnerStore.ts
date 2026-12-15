import crypto from 'crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { normalizeTrxId } from './ezcashSmsParser';

export interface EzCashApiMerchant {
  id: string;
  name: string;
  owner_contact: string | null;
  ezcash_number: string | null;
  api_key: string;
  ingest_token: string;
  is_active: boolean;
  allow_any_sender: boolean;
  monthly_fee_lkr: number;
  expires_at: string | null;
  total_ingested: number;
  total_verified: number;
  last_sms_at: string | null;
  last_verify_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface EzCashApiReceipt {
  id: string;
  merchant_id: string;
  trx_id: string;
  amount: number;
  sender_phone: string | null;
  sms_sender: string | null;
  raw_message: string | null;
  sms_received_at: string;
  status: 'unclaimed' | 'claimed' | 'revoked';
  claimed_at: string | null;
  claimed_by_ref: string | null;
  created_at: string;
}

export interface VerifyReceiptResult {
  success: boolean;
  status: 'success' | 'already_used' | 'amount_mismatch' | 'not_found' | 'revoked' | 'error';
  message: string;
  transaction?: {
    trx_id: string;
    amount: number;
    currency: 'LKR';
    sender: string | null;
    provider: string;
    sms_received_at: string;
    verified_at: string;
    reference: string | null;
  };
  amount?: number;
  expected_amount?: number;
  claimed_at?: string | null;
}

let inMemoryMerchants: EzCashApiMerchant[] = [];
let inMemoryReceipts: EzCashApiReceipt[] = [];
const inFlightClaims = new Set<string>();

function getAdminSupabase(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || url.includes('your-supabase-project')) return null;
  return createClient(url, key);
}

function isMissingTableError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    (msg.includes('ezcash_api_') && msg.includes('does not exist'))
  );
}

export function generateMerchantApiKey(): string {
  return `ezk_live_${crypto.randomBytes(20).toString('hex')}`;
}

export function generateMerchantIngestToken(): string {
  return `ezin_${crypto.randomBytes(20).toString('hex')}`;
}

export function isMerchantExpired(merchant: EzCashApiMerchant): boolean {
  if (!merchant.expires_at) return false;
  const exp = new Date(merchant.expires_at).getTime();
  return Number.isFinite(exp) && Date.now() > exp;
}

async function readFallback<T>(supabase: SupabaseClient | null, key: string, mem: T[]): Promise<T[]> {
  if (!supabase) return mem;
  try {
    const { data, error } = await supabase
      .from('pricing_settings')
      .select('setting_value')
      .eq('setting_key', key)
      .maybeSingle();
    if (!error && Array.isArray(data?.setting_value)) {
      return data.setting_value as T[];
    }
  } catch {}
  return mem;
}

async function writeFallback<T>(supabase: SupabaseClient | null, key: string, list: T[]) {
  if (!supabase) return;
  await supabase.from('pricing_settings').upsert(
    {
      setting_key: key,
      setting_value: list,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'setting_key' }
  );
}

export async function listEzCashMerchants(): Promise<{ merchants: EzCashApiMerchant[]; storageMode: 'sql' | 'fallback' }> {
  const supabase = getAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('ezcash_api_merchants')
      .select('*')
      .order('created_at', { ascending: false });
    if (!error && data) {
      return { merchants: data as EzCashApiMerchant[], storageMode: 'sql' };
    }
    if (error && !isMissingTableError(error)) {
      console.error('[EzCashPartner] listMerchants error:', error.message);
    }
  }
  const fb = await readFallback(supabase, 'ezcash_partner_merchants_store', inMemoryMerchants);
  inMemoryMerchants = fb;
  return { merchants: fb, storageMode: 'fallback' };
}

export async function getMerchantById(id: string): Promise<EzCashApiMerchant | null> {
  const supabase = getAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('ezcash_api_merchants')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (!error) return (data as EzCashApiMerchant) || null;
    if (!isMissingTableError(error)) return null;
  }
  const fb = await readFallback(supabase, 'ezcash_partner_merchants_store', inMemoryMerchants);
  inMemoryMerchants = fb;
  return fb.find((m) => m.id === id) || null;
}

export async function getMerchantByApiKey(apiKey: string): Promise<EzCashApiMerchant | null> {
  const clean = String(apiKey || '').trim();
  if (!clean) return null;
  const supabase = getAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('ezcash_api_merchants')
      .select('*')
      .eq('api_key', clean)
      .maybeSingle();
    if (!error) return (data as EzCashApiMerchant) || null;
    if (!isMissingTableError(error)) return null;
  }
  const fb = await readFallback(supabase, 'ezcash_partner_merchants_store', inMemoryMerchants);
  inMemoryMerchants = fb;
  return fb.find((m) => m.api_key === clean) || null;
}

export async function getMerchantByIngestToken(token: string): Promise<EzCashApiMerchant | null> {
  const clean = String(token || '').trim();
  if (!clean) return null;
  const supabase = getAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('ezcash_api_merchants')
      .select('*')
      .eq('ingest_token', clean)
      .maybeSingle();
    if (!error) return (data as EzCashApiMerchant) || null;
    if (!isMissingTableError(error)) return null;
  }
  const fb = await readFallback(supabase, 'ezcash_partner_merchants_store', inMemoryMerchants);
  inMemoryMerchants = fb;
  return fb.find((m) => m.ingest_token === clean) || null;
}

export async function createEzCashMerchant(input: {
  name: string;
  ownerContact?: string | null;
  ezcashNumber?: string | null;
  monthlyFeeLkr?: number;
  expiresAt?: string | null;
  allowAnySender?: boolean;
  notes?: string | null;
}): Promise<EzCashApiMerchant> {
  const nowIso = new Date().toISOString();
  const record: EzCashApiMerchant = {
    id: crypto.randomUUID(),
    name: input.name.trim().slice(0, 100),
    owner_contact: input.ownerContact ? input.ownerContact.trim().slice(0, 120) : null,
    ezcash_number: input.ezcashNumber ? input.ezcashNumber.trim().slice(0, 24) : null,
    api_key: generateMerchantApiKey(),
    ingest_token: generateMerchantIngestToken(),
    is_active: true,
    allow_any_sender: Boolean(input.allowAnySender),
    monthly_fee_lkr: Math.max(0, Number(input.monthlyFeeLkr ?? 2500)),
    expires_at: input.expiresAt || null,
    total_ingested: 0,
    total_verified: 0,
    last_sms_at: null,
    last_verify_at: null,
    notes: input.notes ? input.notes.trim().slice(0, 300) : null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const supabase = getAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase.from('ezcash_api_merchants').insert([record]).select().single();
    if (!error && data) return data as EzCashApiMerchant;
    if (error && !isMissingTableError(error)) {
      throw new Error(error.message);
    }
  }

  const fb = await readFallback(supabase, 'ezcash_partner_merchants_store', inMemoryMerchants);
  const next = [record, ...fb];
  inMemoryMerchants = next;
  await writeFallback(supabase, 'ezcash_partner_merchants_store', next);
  return record;
}

export async function updateEzCashMerchant(
  id: string,
  updates: Partial<EzCashApiMerchant>
): Promise<EzCashApiMerchant | null> {
  const patch = { ...updates, updated_at: new Date().toISOString() };
  const supabase = getAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('ezcash_api_merchants')
      .update(patch)
      .eq('id', id)
      .select()
      .maybeSingle();
    if (!error && data) return data as EzCashApiMerchant;
    if (error && !isMissingTableError(error)) {
      console.error('[EzCashPartner] updateMerchant error:', error.message);
      return null;
    }
  }

  const fb = await readFallback(supabase, 'ezcash_partner_merchants_store', inMemoryMerchants);
  let updated: EzCashApiMerchant | null = null;
  const next = fb.map((m) => {
    if (m.id === id) {
      updated = { ...m, ...patch };
      return updated;
    }
    return m;
  });
  if (updated) {
    inMemoryMerchants = next;
    await writeFallback(supabase, 'ezcash_partner_merchants_store', next);
  }
  return updated;
}

export async function deleteEzCashMerchant(id: string): Promise<boolean> {
  const supabase = getAdminSupabase();
  if (supabase) {
    const { error } = await supabase.from('ezcash_api_merchants').delete().eq('id', id);
    if (!error) return true;
    if (!isMissingTableError(error)) return false;
  }

  const fbM = await readFallback(supabase, 'ezcash_partner_merchants_store', inMemoryMerchants);
  const nextM = fbM.filter((m) => m.id !== id);
  inMemoryMerchants = nextM;
  await writeFallback(supabase, 'ezcash_partner_merchants_store', nextM);

  const fbR = await readFallback(supabase, 'ezcash_partner_receipts_store', inMemoryReceipts);
  const nextR = fbR.filter((r) => r.merchant_id !== id);
  inMemoryReceipts = nextR;
  await writeFallback(supabase, 'ezcash_partner_receipts_store', nextR);
  return true;
}

export async function listEzCashReceipts(merchantId?: string, limit: number = 200): Promise<EzCashApiReceipt[]> {
  const supabase = getAdminSupabase();
  if (supabase) {
    let query = supabase
      .from('ezcash_api_receipts')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (merchantId) query = query.eq('merchant_id', merchantId);

    const { data, error } = await query;
    if (!error && data) return data as EzCashApiReceipt[];
    if (error && !isMissingTableError(error)) {
      console.error('[EzCashPartner] listReceipts error:', error.message);
      return [];
    }
  }

  const fb = await readFallback(supabase, 'ezcash_partner_receipts_store', inMemoryReceipts);
  inMemoryReceipts = fb;
  const filtered = merchantId ? fb.filter((r) => r.merchant_id === merchantId) : fb;
  return filtered.slice(0, limit);
}

export async function ingestEzCashReceipt(input: {
  merchant: EzCashApiMerchant;
  trxId: string;
  amount: number;
  senderPhone: string | null;
  smsSender: string | null;
  rawMessage: string;
  receivedAtIso: string;
}): Promise<{ created: boolean; duplicate: boolean; receipt: EzCashApiReceipt }> {
  const cleanTrx = normalizeTrxId(input.trxId);
  const nowIso = new Date().toISOString();

  const record: EzCashApiReceipt = {
    id: crypto.randomUUID(),
    merchant_id: input.merchant.id,
    trx_id: cleanTrx,
    amount: Math.round(Number(input.amount) * 100) / 100,
    sender_phone: input.senderPhone || null,
    sms_sender: input.smsSender || null,
    raw_message: input.rawMessage.slice(0, 600),
    sms_received_at: input.receivedAtIso || nowIso,
    status: 'unclaimed',
    claimed_at: null,
    claimed_by_ref: null,
    created_at: nowIso,
  };

  const supabase = getAdminSupabase();
  if (supabase) {
    // Check duplicate first so we never overwrite an already-claimed receipt
    const { data: existing, error: selErr } = await supabase
      .from('ezcash_api_receipts')
      .select('*')
      .eq('merchant_id', input.merchant.id)
      .eq('trx_id', cleanTrx)
      .maybeSingle();

    if (!selErr) {
      if (existing) {
        await updateEzCashMerchant(input.merchant.id, { last_sms_at: nowIso });
        return { created: false, duplicate: true, receipt: existing as EzCashApiReceipt };
      }

      const { data: inserted, error: insErr } = await supabase
        .from('ezcash_api_receipts')
        .insert([record])
        .select()
        .single();

      if (!insErr && inserted) {
        await updateEzCashMerchant(input.merchant.id, {
          total_ingested: (input.merchant.total_ingested || 0) + 1,
          last_sms_at: nowIso,
        });
        return { created: true, duplicate: false, receipt: inserted as EzCashApiReceipt };
      }

      // Unique constraint race
      if (insErr?.code === '23505') {
        const { data: dupRow } = await supabase
          .from('ezcash_api_receipts')
          .select('*')
          .eq('merchant_id', input.merchant.id)
          .eq('trx_id', cleanTrx)
          .single();
        return { created: false, duplicate: true, receipt: (dupRow || record) as EzCashApiReceipt };
      }

      if (insErr && !isMissingTableError(insErr)) {
        throw new Error(insErr.message);
      }
    } else if (!isMissingTableError(selErr)) {
      throw new Error(selErr.message);
    }
  }

  // Fallback mode
  const fb = await readFallback(supabase, 'ezcash_partner_receipts_store', inMemoryReceipts);
  const existing = fb.find((r) => r.merchant_id === input.merchant.id && r.trx_id === cleanTrx);
  if (existing) {
    await updateEzCashMerchant(input.merchant.id, { last_sms_at: nowIso });
    return { created: false, duplicate: true, receipt: existing };
  }
  const next = [record, ...fb].slice(0, 1500);
  inMemoryReceipts = next;
  await writeFallback(supabase, 'ezcash_partner_receipts_store', next);
  await updateEzCashMerchant(input.merchant.id, {
    total_ingested: (input.merchant.total_ingested || 0) + 1,
    last_sms_at: nowIso,
  });
  return { created: true, duplicate: false, receipt: record };
}

/**
 * Verifies & atomically claims a Transaction ID (RN) for a specific merchant.
 * Uses conditional SQL UPDATE (WHERE status = 'unclaimed') to prevent double-spend race conditions!
 */
export async function verifyAndClaimEzCashReceipt(input: {
  merchant: EzCashApiMerchant;
  trxId: string;
  expectedAmount?: number | null;
  reference?: string | null;
  dryRun?: boolean;
}): Promise<VerifyReceiptResult> {
  const cleanTrx = normalizeTrxId(input.trxId);
  if (!cleanTrx || cleanTrx.length < 4) {
    return {
      success: false,
      status: 'error',
      message: 'A valid eZ Cash RN / Transaction ID is required.',
    };
  }

  const lockKey = `${input.merchant.id}:${cleanTrx}`;
  if (!input.dryRun) {
    if (inFlightClaims.has(lockKey)) {
      return {
        success: false,
        status: 'already_used',
        message: 'This transaction ID is already being processed.',
      };
    }
    inFlightClaims.add(lockKey);
  }

  const nowIso = new Date().toISOString();
  const supabase = getAdminSupabase();

  try {
    if (supabase) {
      const { data: row, error: selErr } = await supabase
        .from('ezcash_api_receipts')
        .select('*')
        .eq('merchant_id', input.merchant.id)
        .eq('trx_id', cleanTrx)
        .maybeSingle();

      if (!selErr) {
        if (!row) {
          return {
            success: false,
            status: 'not_found',
            message:
              'Transaction ID not found. If the customer just paid, please wait 15–30 seconds for the SMS to sync and try again.',
          };
        }

        const receipt = row as EzCashApiReceipt;
        if (receipt.status === 'claimed') {
          return {
            success: false,
            status: 'already_used',
            message: 'This transaction ID has already been verified and claimed.',
            amount: Number(receipt.amount),
            claimed_at: receipt.claimed_at,
          };
        }
        if (receipt.status === 'revoked') {
          return {
            success: false,
            status: 'revoked',
            message: 'This transaction ID was revoked by the administrator.',
          };
        }

        const paidAmount = Number(receipt.amount);
        if (
          input.expectedAmount !== undefined &&
          input.expectedAmount !== null &&
          Number(input.expectedAmount) > 0 &&
          paidAmount < Number(input.expectedAmount)
        ) {
          return {
            success: false,
            status: 'amount_mismatch',
            message: `Insufficient amount: received LKR ${paidAmount.toFixed(2)}, expected at least LKR ${Number(input.expectedAmount).toFixed(2)}.`,
            amount: paidAmount,
            expected_amount: Number(input.expectedAmount),
          };
        }

        if (input.dryRun) {
          return {
            success: true,
            status: 'success',
            message: 'Transaction found and available (dry_run mode — not claimed).',
            transaction: {
              trx_id: receipt.trx_id,
              amount: paidAmount,
              currency: 'LKR',
              sender: receipt.sender_phone,
              provider: 'Dialog eZ Cash',
              sms_received_at: receipt.sms_received_at,
              verified_at: nowIso,
              reference: input.reference ? String(input.reference).slice(0, 120) : null,
            },
          };
        }

        // ATOMIC CLAIM LOCK: only succeeds if row is STILL unclaimed!
        const refClean = input.reference ? String(input.reference).trim().slice(0, 120) : null;
        const { data: claimedRows, error: updErr } = await supabase
          .from('ezcash_api_receipts')
          .update({
            status: 'claimed',
            claimed_at: nowIso,
            claimed_by_ref: refClean,
          })
          .eq('id', receipt.id)
          .eq('status', 'unclaimed')
          .select();

        if (updErr || !claimedRows || claimedRows.length === 0) {
          return {
            success: false,
            status: 'already_used',
            message: 'This transaction ID has already been claimed by another request.',
          };
        }

        await updateEzCashMerchant(input.merchant.id, {
          total_verified: (input.merchant.total_verified || 0) + 1,
          last_verify_at: nowIso,
        });

        return {
          success: true,
          status: 'success',
          message: 'eZ Cash transaction verified and claimed successfully.',
          transaction: {
            trx_id: receipt.trx_id,
            amount: paidAmount,
            currency: 'LKR',
            sender: receipt.sender_phone,
            provider: 'Dialog eZ Cash',
            sms_received_at: receipt.sms_received_at,
            verified_at: nowIso,
            reference: refClean,
          },
        };
      } else if (!isMissingTableError(selErr)) {
        return { success: false, status: 'error', message: selErr.message };
      }
    }

    // Fallback storage path
    const fb = await readFallback(supabase, 'ezcash_partner_receipts_store', inMemoryReceipts);
    const idx = fb.findIndex((r) => r.merchant_id === input.merchant.id && r.trx_id === cleanTrx);
    if (idx === -1) {
      return {
        success: false,
        status: 'not_found',
        message:
          'Transaction ID not found. If the customer just paid, please wait 15–30 seconds for the SMS to sync and try again.',
      };
    }

    const receipt = fb[idx];
    if (receipt.status === 'claimed') {
      return {
        success: false,
        status: 'already_used',
        message: 'This transaction ID has already been verified and claimed.',
        amount: Number(receipt.amount),
        claimed_at: receipt.claimed_at,
      };
    }
    if (receipt.status === 'revoked') {
      return { success: false, status: 'revoked', message: 'This transaction ID was revoked.' };
    }

    const paidAmount = Number(receipt.amount);
    if (
      input.expectedAmount !== undefined &&
      input.expectedAmount !== null &&
      Number(input.expectedAmount) > 0 &&
      paidAmount < Number(input.expectedAmount)
    ) {
      return {
        success: false,
        status: 'amount_mismatch',
        message: `Insufficient amount: received LKR ${paidAmount.toFixed(2)}, expected at least LKR ${Number(input.expectedAmount).toFixed(2)}.`,
        amount: paidAmount,
        expected_amount: Number(input.expectedAmount),
      };
    }

    const refClean = input.reference ? String(input.reference).trim().slice(0, 120) : null;
    if (!input.dryRun) {
      const next = [...fb];
      next[idx] = { ...receipt, status: 'claimed', claimed_at: nowIso, claimed_by_ref: refClean };
      inMemoryReceipts = next;
      await writeFallback(supabase, 'ezcash_partner_receipts_store', next);
      await updateEzCashMerchant(input.merchant.id, {
        total_verified: (input.merchant.total_verified || 0) + 1,
        last_verify_at: nowIso,
      });
    }

    return {
      success: true,
      status: 'success',
      message: input.dryRun
        ? 'Transaction found and available (dry_run mode — not claimed).'
        : 'eZ Cash transaction verified and claimed successfully.',
      transaction: {
        trx_id: receipt.trx_id,
        amount: paidAmount,
        currency: 'LKR',
        sender: receipt.sender_phone,
        provider: 'Dialog eZ Cash',
        sms_received_at: receipt.sms_received_at,
        verified_at: nowIso,
        reference: refClean,
      },
    };
  } finally {
    if (!input.dryRun) inFlightClaims.delete(lockKey);
  }
}

export async function updateEzCashReceiptStatus(
  receiptId: string,
  status: 'unclaimed' | 'revoked'
): Promise<boolean> {
  const patch =
    status === 'unclaimed'
      ? { status: 'unclaimed' as const, claimed_at: null, claimed_by_ref: null }
      : { status: 'revoked' as const };

  const supabase = getAdminSupabase();
  if (supabase) {
    const { error } = await supabase.from('ezcash_api_receipts').update(patch).eq('id', receiptId);
    if (!error) return true;
    if (!isMissingTableError(error)) return false;
  }

  const fb = await readFallback(supabase, 'ezcash_partner_receipts_store', inMemoryReceipts);
  const next = fb.map((r) => (r.id === receiptId ? { ...r, ...patch } : r));
  inMemoryReceipts = next;
  await writeFallback(supabase, 'ezcash_partner_receipts_store', next);
  return true;
}
