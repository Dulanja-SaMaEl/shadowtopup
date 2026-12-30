import { NextRequest, NextResponse } from 'next/server';
import {
  getMerchantByApiKey,
  isMerchantExpired,
  merchantAllowsBank,
} from '@/lib/ezcashPartnerStore';
import { verifyAndClaimBankReceipt } from '@/lib/shadowPayStore';

export const dynamic = 'force-dynamic';

function readApiKey(request: NextRequest, body?: any): string {
  const fromHeader = request.headers.get('x-api-key') || request.headers.get('x-api-token') || '';
  const authHeader = request.headers.get('authorization') || '';
  const fromBearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const fromBody = body && typeof body === 'object' ? String(body.api_key || '') : '';
  return (fromHeader || fromBearer || fromBody).trim();
}

/**
 * POST /api/v1/bank/verify
 * Verifies & atomically claims a Sri Lankan Online Bank Transfer by Reference Code (`SPxxxxx`),
 * Bank TX Ref, or Exact Unique Sub-Amount (e.g. `1500.37`). Zero slip verification required!
 * Headers: X-API-Key: ezk_live_...
 * Body: { "reference_code": "SP48K92", "exact_amount": 1500.37, "min_amount": 1500, "reference": "tg_order_99", "dry_run": false }
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const apiKey = readApiKey(request, body);

    if (!apiKey) {
      return NextResponse.json(
        { success: false, status: 'unauthorized', message: 'Missing API Key. Pass X-API-Key header.' },
        { status: 401 }
      );
    }

    const merchant = await getMerchantByApiKey(apiKey);
    if (!merchant) {
      return NextResponse.json({ success: false, status: 'unauthorized', message: 'Invalid API Key.' }, { status: 401 });
    }

    if (!merchant.is_active) {
      return NextResponse.json(
        { success: false, status: 'suspended', message: 'Your API key is currently paused.' },
        { status: 403 }
      );
    }

    if (isMerchantExpired(merchant)) {
      return NextResponse.json(
        { success: false, status: 'expired', message: 'Your API subscription has expired.' },
        { status: 403 }
      );
    }

    if (!merchantAllowsBank(merchant.plan_channels)) {
      return NextResponse.json(
        {
          success: false,
          status: 'plan_restricted',
          message: 'Your current ShadowPay plan is eZ Cash Only. Contact Admin to enable Bank Transfer Verification.',
        },
        { status: 403 }
      );
    }

    const referenceCode = body.reference_code || body.bank_tx_ref || body.trx_id || body.ref || null;
    const exactAmount =
      body.exact_amount !== undefined && body.exact_amount !== null && body.exact_amount !== ''
        ? Number(body.exact_amount)
        : null;
    const minAmount =
      body.min_amount !== undefined && body.min_amount !== null && body.min_amount !== ''
        ? Number(body.min_amount)
        : body.expected_amount !== undefined && body.expected_amount !== null && body.expected_amount !== ''
        ? Number(body.expected_amount)
        : null;
    const claimedByRef = body.reference ? String(body.reference) : body.order_id ? String(body.order_id) : null;
    const dryRun = Boolean(body.dry_run === true);

    const result = await verifyAndClaimBankReceipt({
      merchantId: merchant.id,
      referenceCode: referenceCode ? String(referenceCode) : null,
      exactAmount,
      minAmount,
      claimedByRef,
      dryRun,
    });

    return NextResponse.json(result, {
      status: result.status === 'error' ? 400 : 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err: any) {
    console.error('[ShadowPay Bank Verify Error]:', err);
    return NextResponse.json(
      { success: false, status: 'error', message: err?.message || 'Bank verification failed.' },
      { status: 500 }
    );
  }
}
