import { NextRequest, NextResponse } from 'next/server';
import { getDialogPayTransaction, verifyDialogPayWebhookSignature } from '@/lib/dialogPayService';
import {
  acquireLikeOrderDeliveryLock,
  executeLikeOrderDelivery,
  findLikeOrderByTxId,
  getLikeOrderById,
  refundLikeOrderToWallet,
  releaseLikeOrderDeliveryLock,
  updateLikeOrderRecord,
} from '@/lib/ffLikesStore';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    let body: any = {};
    try {
      body = JSON.parse(rawBody);
    } catch {
      try {
        body = Object.fromEntries(new URLSearchParams(rawBody).entries());
      } catch {
        return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
      }
    }

    const hasSignatureHeaders = Boolean(
      request.headers.get('x-signature') ||
        request.headers.get('x-signature-nonce') ||
        request.headers.get('x-signature-timestamp')
    );

    if (hasSignatureHeaders) {
      const valid = verifyDialogPayWebhookSignature(request.headers);
      if (!valid) {
        return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 });
      }
    }

    const transactionId = body.transactionId || body.id || body._id || body.paymentId;
    if (!transactionId) {
      return NextResponse.json({ error: 'Missing transactionId' }, { status: 400 });
    }

    const txCheck = await getDialogPayTransaction(transactionId);
    let liveState = '';
    let verifiedAmountCents = 0;

    if (txCheck.success && txCheck.transaction) {
      liveState = String(txCheck.transaction.state || '').toUpperCase();
      verifiedAmountCents = Number(txCheck.transaction.amount || 0);
    } else if (hasSignatureHeaders) {
      liveState = String(body.state || body.status || '').toUpperCase();
      verifiedAmountCents = Math.round(Number(body.amount || 0));
    } else {
      return NextResponse.json({ error: 'Unauthorized webhook' }, { status: 401 });
    }

    const potentialOrderId = txCheck?.transaction?.localId || body.localId || body.orderId;
    let order = potentialOrderId ? await getLikeOrderById(String(potentialOrderId)) : null;
    if (!order) {
      order = await findLikeOrderByTxId(String(transactionId));
    }

    if (!order) {
      return NextResponse.json({ error: 'Like order not found' }, { status: 404 });
    }

    if (order.status === 'completed' || order.status === 'refunded') {
      return NextResponse.json({ status: 'OK', message: 'Already processed' }, { status: 200 });
    }

    if (liveState === 'CONFIRMED') {
      const expectedCents = Math.round(Number(order.amount_lkr) * 100);
      if (verifiedAmountCents > 0 && verifiedAmountCents < expectedCents) {
        return NextResponse.json({ error: 'Underpayment detected' }, { status: 400 });
      }

      const locked = await acquireLikeOrderDeliveryLock(order.id);
      if (!locked) {
        return NextResponse.json({ status: 'OK', message: 'Fulfillment already in progress' }, { status: 200 });
      }

      try {
        const { delivery } = await executeLikeOrderDelivery(order);
        if (!delivery.delivered && order.user_id) {
          await refundLikeOrderToWallet(
            order.user_id,
            Number(order.amount_lkr),
            `Dialog Pay Webhook Auto-Refund: FF Likes delivery failed (${order.package_name}, UID: ${order.player_uid})`
          );
          await updateLikeOrderRecord(order.id, {
            status: 'refunded',
            admin_note: `Dialog Pay webhook CONFIRMED (${transactionId}) — auto-refunded to Shadow Wallet | ${delivery.message}`,
          });
        }
        return NextResponse.json({ status: 'OK', delivered: delivery.delivered }, { status: 200 });
      } finally {
        releaseLikeOrderDeliveryLock(order.id);
      }
    }

    if (liveState === 'CANCELLED' || liveState === 'FAILED') {
      await updateLikeOrderRecord(order.id, {
        status: 'rejected',
        admin_note: `Dialog Pay webhook marked ${liveState}`,
      });
    }

    return NextResponse.json({ status: 'OK', state: liveState }, { status: 200 });
  } catch (err: any) {
    console.error('[FFLikes DialogPay Webhook Error]:', err);
    return NextResponse.json({ error: err?.message || 'Webhook error' }, { status: 500 });
  }
}
