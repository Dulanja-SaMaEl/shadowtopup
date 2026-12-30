/**
 * Dialog eZ Cash Automated Verification Service
 * 1. Checks ShadowPay LK Permanent Supabase Master Pool FIRST (0765604635 — ZERO 2-hour expiry!)
 * 2. Seamlessly falls back to UCBot / Firebase SMS Receiver Gateway (https://ffapi.ucbot.net/verify)
 */

import { createClient } from '@supabase/supabase-js';

const SHADOW_MASTER_MERCHANT_ID = '00000000-0000-0000-0000-000000000001';

export interface EZCashVerifiedTransaction {
  trx_id: string;
  amount: number;
  provider: string;
  sender: string;
  timestamp: number;
  verified_at?: string;
}

export interface EZCashVerifyResult {
  success: boolean;
  status: 'success' | 'already_used' | 'not_found' | 'error';
  message: string;
  transaction?: EZCashVerifiedTransaction;
  raw?: any;
}

export interface EZCashVerifyOptions {
  dryRun?: boolean;
  claimedByRef?: string | null;
}

async function checkShadowPayMasterPool(
  cleanTrxId: string,
  options?: EZCashVerifyOptions
): Promise<EZCashVerifyResult | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || url.includes('your-supabase-project')) return null;

  try {
    const sb = createClient(url, key);
    const { data: row, error } = await sb
      .from('ezcash_api_receipts')
      .select('*')
      .eq('merchant_id', SHADOW_MASTER_MERCHANT_ID)
      .eq('trx_id', cleanTrxId)
      .maybeSingle();

    if (error || !row) return null;

    if (row.status === 'claimed') {
      return {
        success: false,
        status: 'already_used',
        message: 'This transaction has already been verified and claimed.',
        raw: { source: 'shadowpay_master_db', row },
      };
    }

    if (row.status === 'revoked') {
      return {
        success: false,
        status: 'error',
        message: 'This transaction ID was revoked by the administrator.',
        raw: { source: 'shadowpay_master_db', row },
      };
    }

    const parsedAmount = Number(row.amount || 0);
    const nowIso = new Date().toISOString();

    if (!options?.dryRun) {
      const { data: claimed, error: updErr } = await sb
        .from('ezcash_api_receipts')
        .update({
          status: 'claimed',
          claimed_at: nowIso,
          claimed_by_ref: options?.claimedByRef ? String(options.claimedByRef).slice(0, 120) : 'shadow_store_site',
        })
        .eq('id', row.id)
        .eq('status', 'unclaimed')
        .select();

      if (updErr || !claimed || claimed.length === 0) {
        return {
          success: false,
          status: 'already_used',
          message: 'This transaction has already been verified and claimed.',
          raw: { source: 'shadowpay_master_db' },
        };
      }
    }

    const ts = row.sms_received_at ? new Date(row.sms_received_at).getTime() : Date.now();
    return {
      success: true,
      status: 'success',
      message: 'Transaction verified via ShadowPay LK Permanent Gateway!',
      transaction: {
        trx_id: row.trx_id,
        amount: Number.isFinite(parsedAmount) ? parsedAmount : 0,
        provider: 'Dialog eZ Cash (ShadowPay LK)',
        sender: row.sender_phone || '',
        timestamp: Number.isFinite(ts) ? ts : Date.now(),
        verified_at: nowIso,
      },
      raw: { source: 'shadowpay_master_db', id: row.id },
    };
  } catch (err) {
    console.warn('[eZ Cash Master Pool Check] Falling back to upstream:', err);
    return null;
  }
}

export async function verifyEZCashTransaction(
  trxId: string,
  options?: EZCashVerifyOptions
): Promise<EZCashVerifyResult> {
  const cleanTrxId = String(trxId || '').trim();
  if (!cleanTrxId) {
    return {
      success: false,
      status: 'error',
      message: 'Transaction ID is required.',
    };
  }

  // 1. Check ShadowPay LK Permanent Supabase Master Pool FIRST (zero 2-hour expiry!)
  const localMasterResult = await checkShadowPayMasterPool(cleanTrxId, options);
  if (localMasterResult) {
    return localMasterResult;
  }

  // 2. Fallback to UCBot / Firebase Gateway during transition or if ShadowPay APK isn't running yet
  const apiToken = (process.env.EZCASH_API_TOKEN || process.env.UC_BOT_API_KEY || '').trim();
  if (!apiToken) {
    return {
      success: false,
      status: 'not_found',
      message: 'Transaction ID not found. If you just sent money via Dialog eZ Cash, please allow 30-60 seconds for the SMS to sync, then try again.',
    };
  }
  const endpoint = 'https://ffapi.ucbot.net/verify';

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Token': apiToken,
      },
      body: JSON.stringify({
        transaction_id: cleanTrxId,
      }),
      cache: 'no-store',
    });

    const data = await res.json().catch(() => null);

    if (!data) {
      return {
        success: false,
        status: 'error',
        message: 'Invalid response from eZ Cash verification gateway.',
      };
    }

    if (res.status === 401 || data.status === 'error' && data.message?.toLowerCase().includes('token')) {
      console.error('[eZ Cash Gateway] 401 Unauthorized token:', apiToken);
      return {
        success: false,
        status: 'error',
        message: 'eZ Cash gateway authentication failed. Please contact administrator.',
      };
    }

    if (data.status === 'success') {
      const parsedAmount = parseFloat(data.transaction?.amount ?? 0);
      return {
        success: true,
        status: 'success',
        message: data.message || 'Transaction verified successfully!',
        transaction: {
          trx_id: data.transaction?.trx_id || cleanTrxId,
          amount: isNaN(parsedAmount) ? 0 : parsedAmount,
          provider: data.transaction?.provider || 'eZ Cash',
          sender: data.transaction?.sender || '',
          timestamp: data.transaction?.timestamp || Date.now(),
          verified_at: data.transaction?.verified_at || new Date().toISOString(),
        },
        raw: data,
      };
    }

    if (data.status === 'already_used') {
      return {
        success: false,
        status: 'already_used',
        message: 'This transaction has already been verified and claimed.',
        raw: data,
      };
    }

    if (data.status === 'not_found') {
      return {
        success: false,
        status: 'not_found',
        message: 'Transaction ID not found. If you just sent money via Dialog eZ Cash, please allow 30-60 seconds for the SMS to sync, then try again.',
        raw: data,
      };
    }

    return {
      success: false,
      status: 'error',
      message: data.message || 'Transaction verification failed. Please verify your RN number.',
      raw: data,
    };
  } catch (err: any) {
    console.error('[eZ Cash Gateway Exception]:', err);
    return {
      success: false,
      status: 'error',
      message: `Failed to connect to eZ Cash verification gateway: ${err.message || 'Network error'}`,
    };
  }
}
