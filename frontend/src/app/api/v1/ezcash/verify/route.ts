import { NextRequest, NextResponse } from 'next/server';
import {
  getMerchantByApiKey,
  isMerchantExpired,
  merchantAllowsEzCash,
  verifyAndClaimEzCashReceipt,
} from '@/lib/ezcashPartnerStore';

export const dynamic = 'force-dynamic';

function readApiKey(request: NextRequest, body?: any): string {
  const fromHeader =
    request.headers.get('x-api-key') ||
    request.headers.get('x-api-token') ||
    '';
  const authHeader = request.headers.get('authorization') || '';
  const fromBearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const fromBody = body && typeof body === 'object' ? String(body.api_key || '') : '';
  return (fromHeader || fromBearer || fromBody).trim();
}

/**
 * POST /api/v1/ezcash/verify
 * Called by partner Telegram bots / websites to verify & atomically claim an eZ Cash RN.
 * Headers: X-API-Key: ezk_live_...
 * Body: { "transaction_id": "261214123456", "expected_amount": 500, "reference": "tg_12345", "dry_run": false }
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const apiKey = readApiKey(request, body);

    if (!apiKey) {
      return NextResponse.json(
        {
          success: false,
          status: 'unauthorized',
          message: 'Missing API Key. Pass X-API-Key header.',
        },
        { status: 401 }
      );
    }

    const merchant = await getMerchantByApiKey(apiKey);
    if (!merchant) {
      return NextResponse.json(
        {
          success: false,
          status: 'unauthorized',
          message: 'Invalid API Key.',
        },
        { status: 401 }
      );
    }

    if (!merchant.is_active) {
      return NextResponse.json(
        {
          success: false,
          status: 'suspended',
          message: 'Your API key is currently paused. Please contact Shadow Store support.',
        },
        { status: 403 }
      );
    }

    if (isMerchantExpired(merchant)) {
      return NextResponse.json(
        {
          success: false,
          status: 'expired',
          message: 'Your API subscription has expired. Please renew to continue verifying payments.',
        },
        { status: 403 }
      );
    }

    if (!merchantAllowsEzCash(merchant.plan_channels)) {
      return NextResponse.json(
        {
          success: false,
          status: 'plan_restricted',
          message: 'Your current ShadowPay plan is Bank Transfer Only. Contact Admin to upgrade to eZ Cash + Bank.',
        },
        { status: 403 }
      );
    }

    const rawTrxId = body.transaction_id || body.trx_id || body.rn || body.ref_no || '';
    if (!rawTrxId || typeof rawTrxId !== 'string') {
      return NextResponse.json(
        {
          success: false,
          status: 'error',
          message: 'Missing required field: transaction_id (eZ Cash RN number).',
        },
        { status: 400 }
      );
    }

    const expectedAmount =
      body.expected_amount !== undefined && body.expected_amount !== null && body.expected_amount !== ''
        ? Number(body.expected_amount)
        : null;

    if (expectedAmount !== null && (!Number.isFinite(expectedAmount) || expectedAmount < 0)) {
      return NextResponse.json(
        {
          success: false,
          status: 'error',
          message: 'expected_amount must be a valid positive number.',
        },
        { status: 400 }
      );
    }

    const reference = body.reference ? String(body.reference) : body.order_id ? String(body.order_id) : null;
    const dryRun = Boolean(body.dry_run === true);

    const result = await verifyAndClaimEzCashReceipt({
      merchant,
      trxId: rawTrxId,
      expectedAmount,
      reference,
      dryRun,
    });

    return NextResponse.json(result, {
      status: result.status === 'error' ? 400 : 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    });
  } catch (err: any) {
    console.error('[EzCash Partner Verify Error]:', err);
    return NextResponse.json(
      {
        success: false,
        status: 'error',
        message: err?.message || 'Verification server error.',
      },
      { status: 500 }
    );
  }
}
