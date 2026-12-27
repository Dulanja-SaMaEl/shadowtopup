import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/authGuard';
import { createDialogPayTransaction, getDialogPayConfig } from '@/lib/dialogPayService';
import { isValidClanId } from '@/lib/ffGloryService';
import {
  createGloryOrderRecord,
  getFFGloryConfig,
  getGloryPackagePrice,
  updateGloryOrderRecord,
} from '@/lib/ffGloryStore';

export const dynamic = 'force-dynamic';

const GATEWAY_FEE_PERCENT = 0.0275;

export async function POST(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser();
    if (!authUser) {
      return NextResponse.json(
        { success: false, message: 'Please log in to pay by Visa / Mastercard.' },
        { status: 401 }
      );
    }

    const config = await getFFGloryConfig();
    if ((!config.customerEnabled && authUser.role !== 'admin') || !config.paymentMethods.dialog_pay) {
      return NextResponse.json(
        { success: false, message: 'Card payment is currently disabled for Guild Glory orders.' },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const packageKey = String(body.packageKey || '').trim();
    const clanId = String(body.clanId || '').trim();
    const region = String(body.region || '').trim().toLowerCase();
    const disclaimerAccepted = Boolean(body.disclaimerAccepted);

    if (!disclaimerAccepted) {
      return NextResponse.json({ success: false, message: 'Please accept the disclaimer first.' }, { status: 400 });
    }
    if (!isValidClanId(clanId)) {
      return NextResponse.json({ success: false, message: 'Enter a valid Guild ID (5–15 digits).' }, { status: 400 });
    }
    const regionCfg = config.regions.find((r) => r.code.toLowerCase() === region && r.enabled);
    const pkg = config.packages.find((p) => p.key === packageKey && p.isActive);
    if (!regionCfg || !pkg) {
      return NextResponse.json({ success: false, message: 'Invalid region or package.' }, { status: 400 });
    }

    const subtotal = getGloryPackagePrice(pkg, authUser.role);
    const gatewayFee = Math.round(subtotal * GATEWAY_FEE_PERCENT * 100) / 100;
    const totalLkr = Math.round((subtotal + gatewayFee) * 100) / 100;
    const customerName = authUser.profile?.name || authUser.email.split('@')[0];

    const order = await createGloryOrderRecord({
      user_id: authUser.id,
      customer_name: customerName,
      customer_email: authUser.email,
      clan_id: clanId,
      region: regionCfg.code,
      package_key: pkg.key,
      package_name: pkg.name,
      credit_tier: regionCfg.tier || pkg.creditTier,
      target_glory: pkg.targetGlory,
      start_glory: 0,
      current_glory: 0,
      ffglory_group_id: null,
      bot_count: 0,
      uptime: null,
      amount_lkr: totalLkr,
      subtotal_lkr: subtotal,
      gateway_fee_lkr: gatewayFee,
      provider_cost_usd: 0,
      payment_method: 'dialog_pay',
      payment_tx_id: null,
      receipt_url: null,
      status: 'pending',
      auto_stop_enabled: pkg.targetGlory > 0,
      last_polled_at: null,
      admin_note: `Dialog Pay initiated (Subtotal: LKR ${subtotal}, Fee: LKR ${gatewayFee})`,
      error_message: null,
      provider_response: null,
      completed_at: null,
    });

    const dpConfig = getDialogPayConfig();
    const redirectUrl = `${dpConfig.appUrl}/api/glory/dialogpay/verify?order_id=${encodeURIComponent(order.id)}`;
    const webhookUrl = `${dpConfig.appUrl}/api/glory/dialogpay/webhook`;

    const dpRes = await createDialogPayTransaction({
      amountLkr: totalLkr,
      orderId: order.id,
      customerReference: `FF Glory ${pkg.name} (${order.id.slice(0, 8)})`,
      customerName,
      customerEmail: authUser.email,
      redirectUrl,
      webhookUrl,
    });

    if (!dpRes.success || !dpRes.data?.url) {
      await updateGloryOrderRecord(order.id, {
        status: 'failed',
        error_message: dpRes.error || 'Could not initialize Dialog Pay checkout.',
      });
      return NextResponse.json(
        { success: false, message: dpRes.error || 'Could not initialize Visa/Mastercard payment.' },
        { status: 500 }
      );
    }

    await updateGloryOrderRecord(order.id, {
      payment_tx_id: dpRes.data.id,
      admin_note: `Dialog Pay TxID: ${dpRes.data.id} | Subtotal: LKR ${subtotal}, Fee: LKR ${gatewayFee}`,
    });

    return NextResponse.json({
      success: true,
      orderId: order.id,
      paymentUrl: dpRes.data.url,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to start card checkout.' },
      { status: 500 }
    );
  }
}
