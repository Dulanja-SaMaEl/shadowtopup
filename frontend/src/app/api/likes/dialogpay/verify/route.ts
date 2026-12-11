import { NextRequest, NextResponse } from 'next/server';
import { getDialogPayTransaction } from '@/lib/dialogPayService';
import {
  acquireLikeOrderDeliveryLock,
  executeLikeOrderDelivery,
  getLikeOrderById,
  refundLikeOrderToWallet,
  releaseLikeOrderDeliveryLock,
  updateLikeOrderRecord,
} from '@/lib/ffLikesStore';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const orderId = url.searchParams.get('order_id');
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || url.origin).replace(/\/$/, '');
  const baseReturn = `${appUrl}/games/free-fire-likes`;

  if (!orderId) {
    return NextResponse.redirect(`${baseReturn}?payment=error&reason=missing_order_id`);
  }

  try {
    const order = await getLikeOrderById(orderId);
    if (!order) {
      return NextResponse.redirect(`${baseReturn}?payment=error&reason=order_not_found`);
    }

    if (order.status === 'completed') {
      return NextResponse.redirect(`${baseReturn}?payment=success&order_id=${encodeURIComponent(orderId)}`);
    }

    if (order.status === 'refunded') {
      return NextResponse.redirect(`${baseReturn}?payment=refunded&order_id=${encodeURIComponent(orderId)}`);
    }

    const txId =
      order.payment_tx_id ||
      url.searchParams.get('transaction_id') ||
      url.searchParams.get('id');

    if (txId) {
      const txCheck = await getDialogPayTransaction(txId);
      if (txCheck.success && txCheck.transaction) {
        const liveState = String(txCheck.transaction.state || '').toUpperCase();

        if (liveState === 'CONFIRMED') {
          const txLocalId = String(txCheck.transaction.localId || '').trim();
          if (txLocalId && txLocalId !== order.id && !order.id.startsWith(txLocalId)) {
            return NextResponse.redirect(`${baseReturn}?payment=error&reason=transaction_mismatch`);
          }

          const expectedCents = Math.round(Number(order.amount_lkr) * 100);
          const actualCents = Math.round(Number(txCheck.transaction.amount || 0));
          if (actualCents < expectedCents) {
            return NextResponse.redirect(`${baseReturn}?payment=error&reason=underpayment`);
          }

          const locked = await acquireLikeOrderDeliveryLock(order.id);
          if (!locked) {
            const refreshed = await getLikeOrderById(order.id);
            if (refreshed?.status === 'completed') {
              return NextResponse.redirect(`${baseReturn}?payment=success&order_id=${encodeURIComponent(orderId)}`);
            }
            return NextResponse.redirect(`${baseReturn}?payment=pending&order_id=${encodeURIComponent(orderId)}`);
          }

          try {
            const { delivery } = await executeLikeOrderDelivery(order);
            if (!delivery.delivered) {
              if (order.user_id) {
                await refundLikeOrderToWallet(
                  order.user_id,
                  Number(order.amount_lkr),
                  `Dialog Pay Auto-Refund: FF Likes delivery failed (${order.package_name}, UID: ${order.player_uid})`
                );
                await updateLikeOrderRecord(order.id, {
                  status: 'refunded',
                  admin_note: `Dialog Pay CONFIRMED (${txId}) but Likes failed — auto-refunded LKR ${order.amount_lkr} to Shadow Wallet | ${delivery.message}`,
                });
              }
              return NextResponse.redirect(`${baseReturn}?payment=refunded&order_id=${encodeURIComponent(orderId)}`);
            }

            return NextResponse.redirect(`${baseReturn}?payment=success&order_id=${encodeURIComponent(orderId)}`);
          } finally {
            releaseLikeOrderDeliveryLock(order.id);
          }
        } else if (liveState === 'CANCELLED' || liveState === 'FAILED') {
          await updateLikeOrderRecord(order.id, {
            status: 'rejected',
            admin_note: `Dialog Pay transaction ${liveState.toLowerCase()}`,
          });
          return NextResponse.redirect(`${baseReturn}?payment=cancelled&order_id=${encodeURIComponent(orderId)}`);
        }
      }
    }

    return NextResponse.redirect(`${baseReturn}?payment=pending&order_id=${encodeURIComponent(orderId)}`);
  } catch (err: any) {
    console.error('[FFLikes DialogPay Verify Error]:', err);
    return NextResponse.redirect(`${baseReturn}?payment=error&reason=verification_error`);
  }
}
