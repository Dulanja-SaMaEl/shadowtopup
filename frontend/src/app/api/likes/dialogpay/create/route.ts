import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/authGuard';
import { createDialogPayTransaction, getDialogPayConfig } from '@/lib/dialogPayService';
import { checkLikeUid, getLikesAccountStatus, isValidLikeUid } from '@/lib/ffLikesService';
import {
  createLikeOrderRecord,
  getEstimatedProviderCostUsd,
  getFFLikesConfig,
  getLikePackagePrice,
  updateLikeOrderRecord,
} from '@/lib/ffLikesStore';

export const dynamic = 'force-dynamic';

const GATEWAY_FEE_PERCENT = 0.0275; // 2.75% Dialog Genie card fee

export async function POST(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser();
    if (!authUser) {
      return NextResponse.json(
        { success: false, message: 'Authentication required. Please log in to pay by card.' },
        { status: 401 }
      );
    }

    const config = await getFFLikesConfig();
    if (!config.customerEnabled && authUser.role !== 'admin') {
      return NextResponse.json(
        { success: false, message: 'Free Fire Profile Likes is currently Coming Soon.' },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const packageKey = String(body.packageKey || '').trim();
    const playerUid = String(body.playerUid || '').trim();

    if (!isValidLikeUid(playerUid)) {
      return NextResponse.json(
        { success: false, message: 'Please enter a valid Free Fire Player UID (7–15 numeric digits).' },
        { status: 400 }
      );
    }

    const pkg = config.packages.find((p) => p.key === packageKey && p.isActive);
    if (!pkg) {
      return NextResponse.json(
        { success: false, message: 'Selected Likes package is invalid or unavailable.' },
        { status: 400 }
      );
    }

    // Free UID check before redirecting to payment gateway
    const uidCheck = await checkLikeUid(playerUid);
    if (!uidCheck.success || !uidCheck.data) {
      return NextResponse.json(
        { success: false, message: uidCheck.error || 'Could not verify Player UID.' },
        { status: 400 }
      );
    }

    const isInstantOrder = pkg.orderType === 'like_100' || pkg.orderType === 'like_200';
    if (isInstantOrder && (!uidCheck.data.eligible_now || uidCheck.data.remaining_likes_capacity <= 0)) {
      return NextResponse.json(
        {
          success: false,
          message: `UID ${playerUid} (${uidCheck.data.name}) has reached its 24h likes cap. Eligible again in ~${uidCheck.data.hours_until_eligible}h.`,
        },
        { status: 400 }
      );
    }

    // Check live provider balance before taking card payment
    const statusSnap = await getLikesAccountStatus();
    if (!statusSnap.success || !statusSnap.account?.is_active) {
      return NextResponse.json(
        { success: false, message: 'Likes service is temporarily unavailable. Please try again shortly.' },
        { status: 503 }
      );
    }
    const ratePer100 = statusSnap.usage?.rate_per_100 ?? config.ratePer100Usd ?? 0.032;
    const estimatedCostUsd = getEstimatedProviderCostUsd(pkg, ratePer100);
    if (Number(statusSnap.usage?.prepaid_balance ?? 0) < estimatedCostUsd) {
      return NextResponse.json(
        { success: false, message: 'Likes service is temporarily restocking. Please check back soon.' },
        { status: 503 }
      );
    }

    const subtotal = getLikePackagePrice(pkg, authUser.role);
    const gatewayFee = Math.round(subtotal * GATEWAY_FEE_PERCENT * 100) / 100;
    const totalLkr = Math.round((subtotal + gatewayFee) * 100) / 100;
    const totalLikesRequested = pkg.likesPerDelivery * Math.max(1, pkg.days);
    const customerName = authUser.profile?.name || authUser.email.split('@')[0];

    const order = await createLikeOrderRecord({
      user_id: authUser.id,
      customer_name: customerName,
      customer_email: authUser.email,
      player_uid: playerUid,
      player_nickname: uidCheck.data.name || null,
      package_key: pkg.key,
      package_name: pkg.name,
      order_type: pkg.orderType,
      likes_requested: totalLikesRequested,
      days: pkg.days,
      likes_before: uidCheck.data.current_likes ?? null,
      likes_after: null,
      likes_given: 0,
      amount_lkr: totalLkr,
      subtotal_lkr: subtotal,
      gateway_fee_lkr: gatewayFee,
      provider_cost_usd: 0,
      provider_units_charged: 0,
      provider_balance_after: null,
      provider_sub_id: null,
      payment_method: 'dialog_pay',
      payment_tx_id: null,
      receipt_url: null,
      status: 'pending',
      admin_note: `Dialog Pay initiated (Subtotal: LKR ${subtotal}, Fee: LKR ${gatewayFee})`,
      error_message: null,
      provider_response: null,
    });

    const dpConfig = getDialogPayConfig();
    const redirectUrl = `${dpConfig.appUrl}/api/likes/dialogpay/verify?order_id=${encodeURIComponent(order.id)}`;
    const webhookUrl = `${dpConfig.appUrl}/api/likes/dialogpay/webhook`;

    const dpRes = await createDialogPayTransaction({
      amountLkr: totalLkr,
      orderId: order.id,
      customerReference: `FF Likes ${pkg.name} (${order.id.slice(0, 8)})`,
      customerName,
      customerEmail: authUser.email,
      redirectUrl,
      webhookUrl,
    });

    if (!dpRes.success || !dpRes.data?.url) {
      await updateLikeOrderRecord(order.id, {
        status: 'failed',
        error_message: dpRes.error || 'Could not initialize Dialog Pay checkout.',
      });
      return NextResponse.json(
        { success: false, message: dpRes.error || 'Could not initialize Visa/Mastercard payment.' },
        { status: 500 }
      );
    }

    await updateLikeOrderRecord(order.id, {
      payment_tx_id: dpRes.data.id,
      admin_note: `Dialog Pay TxID: ${dpRes.data.id} | Subtotal: LKR ${subtotal}, Fee: LKR ${gatewayFee}`,
    });

    return NextResponse.json({
      success: true,
      orderId: order.id,
      transactionId: dpRes.data.id,
      paymentUrl: dpRes.data.url,
      subtotal,
      gatewayFee,
      totalAmount: totalLkr,
    });
  } catch (err: any) {
    console.error('[FFLikes DialogPay Create Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to start card checkout.' },
      { status: 500 }
    );
  }
}
