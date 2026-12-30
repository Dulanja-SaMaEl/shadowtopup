import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/authGuard';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';
import { ensureShadowMasterMerchant, SHADOW_MASTER_MERCHANT_ID } from '@/lib/ezcashPartnerStore';
import { createBankPaymentIntent, verifyAndClaimBankReceipt } from '@/lib/shadowPayStore';

export const dynamic = 'force-dynamic';

/**
 * POST /api/bank-pay/intent
 * Site customer endpoint for Shadow Store's own Online Bank Transfer checkout.
 * - Default (action='create'): Generates a unique Reference Code (SPxxxxx) + Unique Sub-Amount (e.g. 1500.37)
 *   tied to Shadow Store's Master ShadowPay LK Gateway (00000000-0000-0000-0000-000000000001).
 * - action='check': Dry-run status check so customer can confirm ShadowPay LK App received their bank SMS!
 */
export async function POST(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser();
    if (!authUser) {
      return NextResponse.json(
        { success: false, message: 'Please log in to generate a bank transfer reference code.' },
        { status: 401 }
      );
    }

    const ip = getClientIp(request.headers);
    const rl = checkRateLimit(`site_bank_intent:${authUser.id}:${ip}`, 25, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, message: `Too many requests. Please wait ${rl.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const action = String(body.action || 'create').trim();

    await ensureShadowMasterMerchant();

    if (action === 'check') {
      const referenceCode = body.referenceCode ? String(body.referenceCode).trim().toUpperCase() : null;
      const exactAmount =
        body.exactAmount !== undefined && body.exactAmount !== null && body.exactAmount !== ''
          ? Number(body.exactAmount)
          : null;
      const minAmount =
        body.minAmount !== undefined && body.minAmount !== null && body.minAmount !== ''
          ? Number(body.minAmount)
          : null;

      const checkRes = await verifyAndClaimBankReceipt({
        merchantId: SHADOW_MASTER_MERCHANT_ID,
        referenceCode,
        exactAmount,
        minAmount,
        dryRun: true,
      });

      return NextResponse.json(checkRes, { headers: { 'Cache-Control': 'no-store' } });
    }

    const amount = Number(body.amount || 0);
    if (!Number.isFinite(amount) || amount < 10 || amount > 5_000_000) {
      return NextResponse.json(
        { success: false, message: 'Valid LKR order amount is required (min LKR 10).' },
        { status: 400 }
      );
    }

    const intent = await createBankPaymentIntent({
      merchantId: SHADOW_MASTER_MERCHANT_ID,
      baseAmountLkr: amount,
      bankHint: body.bankHint ? String(body.bankHint).slice(0, 60) : null,
      externalRef: body.context ? `${String(body.context).slice(0, 40)}:${authUser.email}` : `site:${authUser.email}`,
      ttlMinutes: 30,
      useUniqueCents: true,
    });

    return NextResponse.json(
      {
        success: true,
        intent: {
          id: intent.id,
          reference_code: intent.reference_code,
          base_amount_lkr: intent.base_amount_lkr,
          expected_amount_lkr: intent.expected_amount_lkr,
          expires_at: intent.expires_at,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    console.error('[Site Bank Intent Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Could not generate bank transfer reference.' },
      { status: 500 }
    );
  }
}
