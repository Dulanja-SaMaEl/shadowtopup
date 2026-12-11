import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/authGuard';
import {
  cancelLikesSubscription,
  checkLikeUid,
  getLikesAccountStatus,
  getUidLikeStats,
  isValidLikeUid,
  listLikesSubscriptions,
} from '@/lib/ffLikesService';
import {
  acquireLikeOrderDeliveryLock,
  computeLikeSalesMetrics,
  createLikeOrderRecord,
  executeLikeOrderDelivery,
  getFFLikesConfig,
  getLikeOrderById,
  LikeOrderType,
  LikePackageConfig,
  listLikeOrders,
  refundLikeOrderToWallet,
  releaseLikeOrderDeliveryLock,
  updateFFLikesConfig,
  updateLikeOrderRecord,
} from '@/lib/ffLikesStore';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, message: 'Admin authorization required.' }, { status: 403 });
    }

    const [config, providerStatus, subsRes, orders] = await Promise.all([
      getFFLikesConfig(),
      getLikesAccountStatus(),
      listLikesSubscriptions(false),
      listLikeOrders(),
    ]);

    const metrics = computeLikeSalesMetrics(orders, config.usdToLkrRate);

    return NextResponse.json({
      success: true,
      config,
      providerStatus,
      subscriptions: subsRes.success ? subsRes.data : providerStatus.subscriptions?.active || [],
      orders,
      metrics,
    });
  } catch (err: any) {
    console.error('[Admin FFLikes GET Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to load FF Likes admin data' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, message: 'Admin authorization required.' }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const action = String(body.action || '').trim();

    if (action === 'update_config') {
      const updates: any = {};
      if (typeof body.customerEnabled === 'boolean') updates.customerEnabled = body.customerEnabled;
      if (typeof body.comingSoonTitle === 'string') updates.comingSoonTitle = body.comingSoonTitle.trim().slice(0, 120);
      if (typeof body.comingSoonMessage === 'string') updates.comingSoonMessage = body.comingSoonMessage.trim().slice(0, 300);
      if (body.usdToLkrRate !== undefined) {
        const rate = Number(body.usdToLkrRate);
        if (!Number.isFinite(rate) || rate <= 0) {
          return NextResponse.json({ success: false, message: 'Invalid USD to LKR rate.' }, { status: 400 });
        }
        updates.usdToLkrRate = rate;
      }
      if (Array.isArray(body.packages) && body.packages.length > 0) {
        const sanitized: LikePackageConfig[] = body.packages.map((p: any) => ({
          key: String(p.key),
          name: String(p.name || '').trim().slice(0, 80),
          subtitle: String(p.subtitle || '').trim().slice(0, 140),
          orderType: p.orderType as LikeOrderType,
          likesPerDelivery: Number(p.likesPerDelivery) === 200 ? 200 : 100,
          days: Math.max(1, Math.min(90, Math.floor(Number(p.days) || 1))),
          normalPrice: Math.max(1, Number(p.normalPrice) || 1),
          silverPrice: Math.max(1, Number(p.silverPrice) || 1),
          goldPrice: Math.max(1, Number(p.goldPrice) || 1),
          badge: p.badge ? String(p.badge).trim().slice(0, 30) : undefined,
          isActive: Boolean(p.isActive),
        }));
        updates.packages = sanitized;
      }

      const saved = await updateFFLikesConfig(updates);
      return NextResponse.json({ success: true, config: saved });
    }

    if (action === 'check_id') {
      const uid = String(body.uid || '').trim();
      const res = await checkLikeUid(uid);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (action === 'uid_stats') {
      const uid = String(body.uid || '').trim();
      const days = Math.min(30, Math.max(1, Number(body.days) || 30));
      const res = await getUidLikeStats(uid, days);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (action === 'manual_dispatch') {
      const uid = String(body.uid || '').trim();
      if (!isValidLikeUid(uid)) {
        return NextResponse.json({ success: false, message: 'Player UID must be 7–15 numeric digits.' }, { status: 400 });
      }

      const mode = String(body.mode || 'like_100') as LikeOrderType;
      const days = mode === 'sub_100' || mode === 'sub_200' ? Math.max(1, Math.min(90, Math.floor(Number(body.days) || 7))) : 1;
      const likesPerDelivery: 100 | 200 = mode === 'like_200' || mode === 'sub_200' ? 200 : 100;
      const amountLkr = Math.max(0, Number(body.amountLkr) || 0);
      const customerLabel = String(body.customerName || 'Admin Direct Dispatch').trim().slice(0, 80);

      const pkgName =
        mode === 'like_100'
          ? '100 Profile Likes'
          : mode === 'like_200'
          ? '200 Profile Likes'
          : `${likesPerDelivery} Likes / Day (${days} Days)`;

      const config = await getFFLikesConfig();
      const preCheck = await checkLikeUid(uid);

      const order = await createLikeOrderRecord({
        user_id: admin.id,
        customer_name: customerLabel,
        customer_email: admin.email,
        player_uid: uid,
        player_nickname: preCheck.success ? preCheck.data?.name || null : null,
        package_key: mode === 'like_100' || mode === 'like_200' ? mode : `sub_${likesPerDelivery}_${days}d`,
        package_name: pkgName,
        order_type: mode,
        likes_requested: likesPerDelivery * days,
        days,
        likes_before: preCheck.success ? preCheck.data?.current_likes ?? null : null,
        likes_after: null,
        likes_given: 0,
        amount_lkr: amountLkr,
        subtotal_lkr: amountLkr,
        gateway_fee_lkr: 0,
        provider_cost_usd: 0,
        provider_units_charged: 0,
        provider_balance_after: null,
        provider_sub_id: null,
        payment_method: 'admin_manual',
        payment_tx_id: null,
        receipt_url: null,
        status: 'pending',
        admin_note: `Manual dispatch by ${admin.email}${amountLkr > 0 ? ` (Collected LKR ${amountLkr})` : ' (Internal/Test)'}`,
        error_message: null,
        provider_response: null,
      });

      const { order: finalOrder, delivery } = await executeLikeOrderDelivery(order, config);
      return NextResponse.json(
        {
          success: delivery.delivered,
          message: delivery.message,
          order: finalOrder,
          delivery,
        },
        { status: delivery.delivered ? 200 : 400 }
      );
    }

    if (action === 'cancel_subscription') {
      const res = await cancelLikesSubscription({
        id: body.id ? String(body.id) : undefined,
        uid: body.uid ? String(body.uid) : undefined,
      });
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (action === 'approve_order') {
      const orderId = String(body.orderId || '').trim();
      const order = await getLikeOrderById(orderId);
      if (!order) {
        return NextResponse.json({ success: false, message: 'Like order not found.' }, { status: 404 });
      }
      if (order.status === 'completed') {
        return NextResponse.json({ success: false, message: 'Order is already completed.' }, { status: 400 });
      }

      const locked = await acquireLikeOrderDeliveryLock(order.id);
      if (!locked) {
        return NextResponse.json({ success: false, message: 'Order is already being processed.' }, { status: 409 });
      }

      try {
        const config = await getFFLikesConfig();
        const { order: finalOrder, delivery } = await executeLikeOrderDelivery(order, config);
        return NextResponse.json(
          {
            success: delivery.delivered,
            message: delivery.message,
            order: finalOrder,
            delivery,
          },
          { status: delivery.delivered ? 200 : 400 }
        );
      } finally {
        releaseLikeOrderDeliveryLock(order.id);
      }
    }

    if (action === 'reject_order') {
      const orderId = String(body.orderId || '').trim();
      const reason = String(body.reason || 'Rejected by admin').trim().slice(0, 200);
      const order = await getLikeOrderById(orderId);
      if (!order) {
        return NextResponse.json({ success: false, message: 'Like order not found.' }, { status: 404 });
      }
      const updated = await updateLikeOrderRecord(order.id, {
        status: 'rejected',
        admin_note: `${order.admin_note ? `${order.admin_note} | ` : ''}Rejected by ${admin.email}: ${reason}`,
      });
      return NextResponse.json({ success: true, order: updated });
    }

    if (action === 'refund_order') {
      const orderId = String(body.orderId || '').trim();
      const order = await getLikeOrderById(orderId);
      if (!order) {
        return NextResponse.json({ success: false, message: 'Like order not found.' }, { status: 404 });
      }
      if (order.status === 'refunded') {
        return NextResponse.json({ success: false, message: 'Order has already been refunded.' }, { status: 400 });
      }
      if (!order.user_id || Number(order.amount_lkr) <= 0) {
        return NextResponse.json(
          { success: false, message: 'Cannot refund order without a valid customer wallet and positive amount.' },
          { status: 400 }
        );
      }

      const refundRes = await refundLikeOrderToWallet(
        order.user_id,
        Number(order.amount_lkr),
        `Admin Refund: FF Likes Order #${order.id.slice(0, 8).toUpperCase()} (${order.package_name}, UID: ${order.player_uid})`
      );
      if (!refundRes.success) {
        return NextResponse.json({ success: false, message: 'Failed to credit customer Shadow Wallet.' }, { status: 500 });
      }

      const updated = await updateLikeOrderRecord(order.id, {
        status: 'refunded',
        admin_note: `${order.admin_note ? `${order.admin_note} | ` : ''}Manually refunded LKR ${order.amount_lkr} to Shadow Wallet by ${admin.email}`,
      });
      return NextResponse.json({
        success: true,
        message: `Refunded LKR ${Number(order.amount_lkr).toLocaleString()} to customer Shadow Wallet.`,
        order: updated,
      });
    }

    return NextResponse.json({ success: false, message: `Unknown action: ${action}` }, { status: 400 });
  } catch (err: any) {
    console.error('[Admin FFLikes POST Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Admin FF Likes action failed' },
      { status: 500 }
    );
  }
}
