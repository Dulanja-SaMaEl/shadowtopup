import { NextRequest, NextResponse } from 'next/server';
import {
  getDeviceAllowedChannels,
  getMerchantById,
  ingestEzCashReceipt,
  isMerchantExpired,
} from '@/lib/ezcashPartnerStore';
import { parseGatewayAlert } from '@/lib/bankSmsParser';
import {
  appendGatewayDebugLogs,
  findDeviceByRawToken,
  GatewayDebugLogEntry,
  getShadowPayAppConfig,
  ingestBankReceipt,
  updateGatewayDevice,
  verifyHmacSignature,
} from '@/lib/shadowPayStore';

export const dynamic = 'force-dynamic';

interface RawAlertItem {
  sender?: string;
  from?: string;
  message?: string;
  text?: string;
  body?: string;
  source_channel?: 'sms' | 'notification';
  received_at?: string | number;
}

/**
 * POST /api/v1/gateway/ingest
 * Called by ShadowPay LK Android App to sync Dialog eZ Cash & Sri Lankan Bank SMS/Notifications.
 * Auth: X-Device-Token + HMAC-SHA256 (X-Timestamp + X-Signature over "${timestamp}.${rawBody}")
 * Supports single payload OR batch { items: [...] } for seamless offline queue flushing.
 */
export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    const deviceToken = (request.headers.get('x-device-token') || '').trim();
    const timestamp = (request.headers.get('x-timestamp') || '').trim();
    const signature = (request.headers.get('x-signature') || '').trim();

    if (!deviceToken) {
      return NextResponse.json({ success: false, message: 'Missing X-Device-Token header.' }, { status: 401 });
    }

    const device = await findDeviceByRawToken(deviceToken);
    if (!device) {
      return NextResponse.json({ success: false, message: 'Invalid or unpaired device token.' }, { status: 401 });
    }

    if (device.is_revoked) {
      return NextResponse.json(
        { success: false, status: 'revoked', message: 'This device has been revoked by Admin. Please log in again.' },
        { status: 403 }
      );
    }

    if (!verifyHmacSignature(rawBody, timestamp, signature, device.device_secret)) {
      return NextResponse.json(
        { success: false, status: 'invalid_signature', message: 'HMAC signature verification failed or timestamp expired.' },
        { status: 401 }
      );
    }

    const merchant = await getMerchantById(device.merchant_id);
    if (!merchant || !merchant.is_active || isMerchantExpired(merchant)) {
      return NextResponse.json(
        { success: false, status: 'inactive', message: 'Merchant subscription is paused or expired.' },
        { status: 403 }
      );
    }

    let parsedBody: any = {};
    try {
      parsedBody = JSON.parse(rawBody || '{}');
    } catch {
      return NextResponse.json({ success: false, message: 'Invalid JSON payload.' }, { status: 400 });
    }

    const items: RawAlertItem[] = Array.isArray(parsedBody.items)
      ? parsedBody.items.slice(0, 50)
      : [parsedBody];

    const appConfig = await getShadowPayAppConfig();
    const { allowDeviceEzCash, allowDeviceBank } = getDeviceAllowedChannels(merchant);
    const allowEz = allowDeviceEzCash && device.enabled_ezcash;
    const allowBank = allowDeviceBank && device.enabled_bank;

    const results: any[] = [];
    const debugEntries: GatewayDebugLogEntry[] = [];
    let syncedCount = 0;

    for (const item of items) {
      const sender = String(item.sender || item.from || '').trim();
      const message = String(item.message || item.text || item.body || '').trim();
      const sourceChannel: 'sms' | 'notification' =
        item.source_channel === 'notification' ? 'notification' : 'sms';
      const receivedAtIso =
        item.received_at !== undefined && item.received_at !== null
          ? new Date(
              typeof item.received_at === 'number' && item.received_at < 10_000_000_000
                ? item.received_at * 1000
                : item.received_at
            ).toISOString()
          : new Date().toISOString();

      const parsed = parseGatewayAlert(message, sender, {
        rules: appConfig.bankRules,
        allowAnySender: merchant.allow_any_sender,
        sourceChannel,
        receivedAtIso,
      });

      if (!parsed.valid || !parsed.amount) {
        const reason = parsed.ignoredReason || 'Not a recognized payment alert.';
        results.push({
          status: 'ignored',
          reason,
        });
        debugEntries.push({
          at: new Date().toISOString(),
          device_name: device.device_name,
          sender: sender || '(empty)',
          status: 'ignored',
          reason,
          message_preview: parsed.sanitizedMessage.slice(0, 140),
        });
        continue;
      }

      if (parsed.kind === 'ezcash') {
        if (!allowEz) {
          const reason = 'eZ Cash channel is disabled on this plan or device.';
          results.push({
            status: 'ignored',
            kind: 'ezcash',
            reason,
          });
          debugEntries.push({
            at: new Date().toISOString(),
            device_name: device.device_name,
            sender: sender || 'eZCash',
            status: 'ignored',
            kind: 'ezcash',
            reason,
            message_preview: parsed.sanitizedMessage.slice(0, 140),
          });
          continue;
        }
        if (!parsed.trxId) {
          results.push({ status: 'ignored', kind: 'ezcash', reason: 'Missing eZ Cash RN.' });
          continue;
        }
        const res = await ingestEzCashReceipt({
          merchant,
          trxId: parsed.trxId,
          amount: parsed.amount,
          senderPhone: parsed.senderPhone || null,
          smsSender: sender || 'eZCash',
          rawMessage: parsed.sanitizedMessage,
          receivedAtIso,
        });
        if (res.created) syncedCount += 1;
        const st = res.duplicate ? 'duplicate' : 'synced';
        results.push({
          status: st,
          kind: 'ezcash',
          bank_code: 'EZCASH',
          bank_name: 'Dialog eZ Cash',
          trx_id: res.receipt.trx_id,
          amount: res.receipt.amount,
          receipt_id: res.receipt.id,
        });
        debugEntries.push({
          at: new Date().toISOString(),
          device_name: device.device_name,
          sender: sender || 'eZCash',
          status: st,
          kind: 'ezcash',
          amount: res.receipt.amount,
          reference: res.receipt.trx_id,
          message_preview: parsed.sanitizedMessage.slice(0, 140),
        });
        continue;
      }

      if (parsed.kind === 'bank') {
        if (!allowBank) {
          const reason = `Bank channel disabled (plan=${merchant.plan_channels}, device.enabled_bank=${device.enabled_bank}).`;
          results.push({
            status: 'ignored',
            kind: 'bank',
            reason,
          });
          debugEntries.push({
            at: new Date().toISOString(),
            device_name: device.device_name,
            sender: sender || parsed.bankName || 'Bank',
            status: 'ignored',
            kind: 'bank',
            amount: parsed.amount,
            reference: parsed.referenceCode,
            reason,
            message_preview: parsed.sanitizedMessage.slice(0, 140),
          });
          continue;
        }
        const res = await ingestBankReceipt({
          merchantId: merchant.id,
          deviceId: device.id,
          dedupeHash: parsed.dedupeHash || `${Date.now()}`,
          bankCode: parsed.bankCode || 'BANK',
          bankName: parsed.bankName || 'Sri Lankan Bank',
          amount: parsed.amount,
          referenceCode: parsed.referenceCode || null,
          bankTxRef: parsed.trxId || null,
          accountLast4: parsed.accountLast4 || null,
          senderName: parsed.senderName || null,
          smsSender: sender || parsed.bankName || 'Bank',
          sourceChannel,
          sanitizedMessage: parsed.sanitizedMessage,
          receivedAtIso,
        });
        if (res.created) syncedCount += 1;
        const st = res.duplicate ? 'duplicate' : 'synced';
        results.push({
          status: st,
          kind: 'bank',
          bank_code: res.receipt.bank_code,
          bank_name: res.receipt.bank_name,
          amount: res.receipt.amount,
          reference_code: res.receipt.reference_code,
          bank_tx_ref: res.receipt.bank_tx_ref,
          auto_matched: Boolean(res.autoMatchedIntent),
          receipt_id: res.receipt.id,
        });
        debugEntries.push({
          at: new Date().toISOString(),
          device_name: device.device_name,
          sender: sender || res.receipt.bank_name,
          status: st,
          kind: 'bank',
          amount: res.receipt.amount,
          reference: res.receipt.reference_code || res.receipt.bank_tx_ref,
          reason: res.autoMatchedIntent ? `Auto-matched intent ${res.autoMatchedIntent.reference_code}` : undefined,
          message_preview: parsed.sanitizedMessage.slice(0, 140),
        });
      }
    }

    if (debugEntries.length > 0) {
      await appendGatewayDebugLogs(debugEntries);
    }

    const nowIso = new Date().toISOString();
    await updateGatewayDevice(device.id, {
      total_synced: Number(device.total_synced || 0) + syncedCount,
      last_heartbeat_at: nowIso,
      ...(syncedCount > 0 ? { last_sync_at: nowIso } : {}),
    });

    return NextResponse.json(
      {
        success: true,
        synced_count: syncedCount,
        processed_count: results.length,
        results,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    console.error('[ShadowPay Gateway Ingest Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Gateway ingest failed.' },
      { status: 500 }
    );
  }
}
