import { NextRequest, NextResponse } from 'next/server';
import {
  getMerchantByIngestToken,
  ingestEzCashReceipt,
  isMerchantExpired,
  updateEzCashMerchant,
} from '@/lib/ezcashPartnerStore';
import { extractSmsPayload, parseDialogEzCashSms } from '@/lib/ezcashSmsParser';

export const dynamic = 'force-dynamic';

function readIngestToken(request: NextRequest, body?: any): string {
  const fromQuery = request.nextUrl.searchParams.get('token') || request.nextUrl.searchParams.get('key') || '';
  const fromHeader = request.headers.get('x-ingest-token') || request.headers.get('x-api-token') || '';
  const authHeader = request.headers.get('authorization') || '';
  const fromBearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const fromBody = body && typeof body === 'object' ? String(body.token || body.ingest_token || '') : '';
  return (fromQuery || fromHeader || fromBearer || fromBody).trim();
}

async function parseIncomingBody(request: NextRequest): Promise<any> {
  const contentType = (request.headers.get('content-type') || '').toLowerCase();
  const rawText = await request.text();
  if (!rawText || !rawText.trim()) return {};

  if (contentType.includes('application/json')) {
    try {
      return JSON.parse(rawText);
    } catch {
      return rawText;
    }
  }

  if (contentType.includes('application/x-www-form-urlencoded')) {
    try {
      return Object.fromEntries(new URLSearchParams(rawText).entries());
    } catch {
      return rawText;
    }
  }

  // Auto-detect JSON even if Android app omitted Content-Type header
  const trimmed = rawText.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      return JSON.parse(trimmed);
    } catch {}
  }

  if (trimmed.includes('=') && !trimmed.includes(' ')) {
    try {
      return Object.fromEntries(new URLSearchParams(trimmed).entries());
    } catch {}
  }

  return trimmed;
}

/**
 * GET /api/v1/ezcash/ingest?token=ezin_...
 * Quick connectivity & heartbeat check for Android SMS Forwarder apps
 */
export async function GET(request: NextRequest) {
  try {
    const token = readIngestToken(request);
    if (!token) {
      return NextResponse.json(
        { success: false, message: 'Missing ingest token (?token=ezin_...)' },
        { status: 401 }
      );
    }

    const merchant = await getMerchantByIngestToken(token);
    if (!merchant) {
      return NextResponse.json({ success: false, message: 'Invalid ingest token.' }, { status: 401 });
    }
    if (!merchant.is_active || isMerchantExpired(merchant)) {
      return NextResponse.json(
        { success: false, message: 'Merchant API subscription is paused or expired.' },
        { status: 403 }
      );
    }

    return NextResponse.json({
      success: true,
      status: 'ready',
      merchant: merchant.name,
      ezcash_number: merchant.ezcash_number,
      message: 'SMS Ingest Webhook is connected and ready to receive Dialog eZ Cash SMS.',
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err?.message || 'Ingest check error' }, { status: 500 });
  }
}

/**
 * POST /api/v1/ezcash/ingest?token=ezin_...
 * Receives forwarded Dialog eZ Cash SMS from the merchant's Android phone.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await parseIncomingBody(request);
    const token = readIngestToken(request, body);

    if (!token) {
      return NextResponse.json(
        { success: false, message: 'Missing ingest token. Pass ?token=ezin_... or X-Ingest-Token header.' },
        { status: 401 }
      );
    }

    const merchant = await getMerchantByIngestToken(token);
    if (!merchant) {
      return NextResponse.json({ success: false, message: 'Invalid ingest token.' }, { status: 401 });
    }

    if (!merchant.is_active) {
      return NextResponse.json(
        { success: false, message: 'Merchant account is currently suspended.' },
        { status: 403 }
      );
    }

    if (isMerchantExpired(merchant)) {
      return NextResponse.json(
        { success: false, message: 'Merchant API subscription has expired. Please renew to resume SMS sync.' },
        { status: 403 }
      );
    }

    const extracted = extractSmsPayload(body);
    const queryTest = request.nextUrl.searchParams.get('test') === '1';

    if (queryTest || extracted.isTestPing) {
      await updateEzCashMerchant(merchant.id, { last_sms_at: new Date().toISOString() });
      return NextResponse.json({
        success: true,
        status: 'ping_ok',
        merchant: merchant.name,
        message: 'Test ping received! Your Android SMS forwarder is connected properly.',
      });
    }

    const parsed = parseDialogEzCashSms(extracted.rawMessage, extracted.smsSender, {
      allowAnySender: merchant.allow_any_sender,
    });

    if (!parsed.valid || !parsed.trxId || !parsed.amount) {
      // Return 200 so Android forwarder apps don't endlessly retry irrelevant/non-eZCash SMS
      return NextResponse.json({
        success: true,
        ignored: true,
        reason: parsed.ignoredReason || 'SMS ignored (not an incoming eZ Cash payment).',
      });
    }

    const result = await ingestEzCashReceipt({
      merchant,
      trxId: parsed.trxId,
      amount: parsed.amount,
      senderPhone: parsed.senderPhone || null,
      smsSender: extracted.smsSender || null,
      rawMessage: extracted.rawMessage,
      receivedAtIso: extracted.receivedAtIso,
    });

    return NextResponse.json({
      success: true,
      status: result.duplicate ? 'duplicate_ignored' : 'stored',
      receipt: {
        trx_id: result.receipt.trx_id,
        amount: result.receipt.amount,
        sender: result.receipt.sender_phone,
        status: result.receipt.status,
      },
    });
  } catch (err: any) {
    console.error('[EzCash Partner Ingest Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to process incoming SMS.' },
      { status: 500 }
    );
  }
}
