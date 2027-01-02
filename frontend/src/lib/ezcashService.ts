/**
 * Dialog eZ Cash Automated Verification Service
 * 1. Primary Source of Truth: ShadowPay LK Permanent Supabase Master Pool (0765604635 — ZERO 2-hour expiry!)
 * 2. Optional Legacy Fallback: UCBot / Firebase Gateway (disabled by default once ShadowPay LK is active,
 *    and NEVER returns `status: 'error'` on lookup miss — always returns clean `status: 'not_found'`!).
 */

import { createClient } from '@supabase/supabase-js';
import { getShadowPayAppConfig, isDeviceOnline, listGatewayDevices } from './shadowPayStore';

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

let lastOfflineAlertMs = 0;

/**
 * Proactive Watchdog: if Master ShadowPay phone is offline > 12 min when a customer lookup misses,
 * send a throttled email alert (max 1 per 2 hours) to Admin so they can plug it in immediately.
 */
async function notifyIfMasterPhoneOffline(missedTrxId: string) {
  try {
    if (Date.now() - lastOfflineAlertMs < 2 * 60 * 60 * 1000) return;
    const devices = await listGatewayDevices(SHADOW_MASTER_MERCHANT_ID);
    const activeDevices = devices.filter((d) => !d.is_revoked);
    if (activeDevices.length === 0) return;
    const anyOnline = activeDevices.some((d) => isDeviceOnline(d));
    if (anyOnline) return;

    lastOfflineAlertMs = Date.now();
    const resendKey = process.env.RESEND_API_KEY;
    const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL;
    if (!resendKey || !adminEmail) return;

    const latest = activeDevices[0];
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.RESEND_FROM_EMAIL || 'Shadow Store <onboarding@resend.dev>',
        to: [adminEmail],
        subject: `⚠️ Urgent: ShadowPay Master Phone Offline (${latest.device_name})`,
        html: `
          <h2>ShadowPay LK Master Phone is Offline</h2>
          <p>A customer/partner just tried to verify eZ Cash RN <b>${missedTrxId}</b>, and your Master Sync Phone has not sent a heartbeat in over 12 minutes.</p>
          <ul>
            <li><b>Device:</b> ${latest.device_name}</li>
            <li><b>Last Battery:</b> ${latest.battery_percent ?? 'Unknown'}% (${latest.is_charging ? 'Charging' : 'Not Charging'})</li>
            <li><b>Last Ping:</b> ${latest.last_heartbeat_at || 'Never'}</li>
          </ul>
          <p>Please check charger/internet on the phone and open <b>ShadowPay LK → Monitor → Scan Missed SMS</b>.</p>
        `,
      }),
    }).catch(() => {});
  } catch {}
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
    console.warn('[eZ Cash Master Pool Check] Exception:', err);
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

  // 1. Check ShadowPay LK Permanent Supabase Master Pool FIRST (fast, zero 2-hour expiry!)
  const localMasterResult = await checkShadowPayMasterPool(cleanTrxId, options);
  if (localMasterResult) {
    return localMasterResult;
  }

  // Fire-and-forget watchdog check if Master Phone is offline
  notifyIfMasterPhoneOffline(cleanTrxId).catch(() => {});

  // 2. Check whether legacy UCBot fallback is enabled in Admin ShadowPay Config (default: OFF!)
  const appConfig = await getShadowPayAppConfig();
  const apiToken = (process.env.EZCASH_API_TOKEN || process.env.UC_BOT_API_KEY || '').trim();

  if (!appConfig.useUcBotFallback || !apiToken) {
    return {
      success: false,
      status: 'not_found',
      message:
        'Transaction ID not found yet. If you just sent money via Dialog eZ Cash, please wait 30–60 seconds for the SMS to arrive and try again.',
    };
  }

  // 3. Optional Legacy UCBot Fallback — NEVER escalate upstream flakiness to `status: 'error'`!
  const endpoint = 'https://ffapi.ucbot.net/verify';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Token': apiToken,
      },
      body: JSON.stringify({ transaction_id: cleanTrxId }),
      cache: 'no-store',
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    const data = await res.json().catch(() => null);

    if (data?.status === 'success') {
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

    if (data?.status === 'already_used') {
      return {
        success: false,
        status: 'already_used',
        message: 'This transaction has already been verified and claimed.',
        raw: data,
      };
    }

    // Any other upstream response (not_found, failed, error) -> clean `not_found` so partner bots tell user to wait & retry!
    return {
      success: false,
      status: 'not_found',
      message:
        'Transaction ID not found yet. If you just sent money via Dialog eZ Cash, please wait 30–60 seconds for the SMS to sync, then try again.',
      raw: data,
    };
  } catch (err: any) {
    console.warn('[eZ Cash Legacy Fallback Timeout/Error]:', err?.message);
    return {
      success: false,
      status: 'not_found',
      message:
        'Transaction ID not found yet. If you just sent money via Dialog eZ Cash, please wait 30–60 seconds for the SMS to sync, then try again.',
    };
  }
}
