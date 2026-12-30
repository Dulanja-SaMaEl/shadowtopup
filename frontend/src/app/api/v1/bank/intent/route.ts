import { NextRequest, NextResponse } from 'next/server';
import {
  getMerchantByApiKey,
  isMerchantExpired,
  merchantAllowsBank,
} from '@/lib/ezcashPartnerStore';
import { createBankPaymentIntent } from '@/lib/shadowPayStore';

export const dynamic = 'force-dynamic';

function readApiKey(request: NextRequest, body?: any): string {
  const fromHeader = request.headers.get('x-api-key') || request.headers.get('x-api-token') || '';
  const authHeader = request.headers.get('authorization') || '';
  const fromBearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const fromBody = body && typeof body === 'object' ? String(body.api_key || '') : '';
  return (fromHeader || fromBearer || fromBody).trim();
}

/**
 * POST /api/v1/bank/intent
 * Creates a pending Sri Lankan Online Bank Transfer intent with:
 * - Short Reference Code (e.g. SP48K92)
 * - Unique Sub-Amount (e.g. LKR 1,500.37) for 100% automatic verification (NO slip upload required!)
 * Headers: X-API-Key: ezk_live_...
 * Body: { "amount": 1500, "bank_hint": "BOC", "reference": "order_123", "ttl_minutes": 25, "use_unique_cents": true }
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

    const amount = Number(body.amount ?? body.base_amount_lkr ?? 0);
    if (!Number.isFinite(amount) || amount < 10 || amount > 5_000_000) {
      return NextResponse.json(
        { success: false, status: 'error', message: 'Provide a valid LKR amount between 10 and 5,000,000.' },
        { status: 400 }
      );
    }

    const intent = await createBankPaymentIntent({
      merchantId: merchant.id,
      baseAmountLkr: amount,
      bankHint: body.bank_hint ? String(body.bank_hint) : null,
      externalRef: body.reference ? String(body.reference) : body.order_id ? String(body.order_id) : null,
      ttlMinutes: body.ttl_minutes ? Number(body.ttl_minutes) : 25,
      useUniqueCents: body.use_unique_cents !== false,
    });

    return NextResponse.json(
      {
        success: true,
        status: 'pending',
        message: 'Bank payment intent created. Ask customer to transfer the exact amount with the reference code in Remarks.',
        intent: {
          id: intent.id,
          reference_code: intent.reference_code,
          base_amount_lkr: intent.base_amount_lkr,
          expected_amount_lkr: intent.expected_amount_lkr,
          bank_hint: intent.bank_hint,
          external_ref: intent.external_ref,
          expires_at: intent.expires_at,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    console.error('[ShadowPay Bank Intent Error]:', err);
    return NextResponse.json(
      { success: false, status: 'error', message: err?.message || 'Failed to create bank intent.' },
      { status: 500 }
    );
  }
}
