import { NextRequest, NextResponse } from 'next/server';
import { getDialogPayTransaction } from '@/lib/dialogPayService';
import {
  findAccountOrderByTxId,
  getAccountOrderById,
  refundAccountOrderToWallet,
  reserveAccountListingAtomic,
  updateAccountOrder,
} from '@/lib/accountsStore';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const txId = String(body.id || body.transactionId || body.transaction_id || '').trim();
    const localId = String(body.localId || body.order_id || '').trim();

    let order = localId ? await getAccountOrderById(localId) : null;
    if (!order && txId) order = await findAccountOrderByTxId(txId);
    if (!order) {
      return NextResponse.json({ success: true, ignored: true });
    }

    if (order.status === 'reserved' || order.status === 'delivered' || order.status === 'refunded') {
      return NextResponse.json({ success: true, status: order.status });
    }

    const verifyTxId = txId || order.payment_tx_id;
    if (!verifyTxId) {
      return NextResponse.json({ success: false, message: 'Missing transaction id' }, { status: 400 });
    }

    const txCheck = await getDialogPayTransaction(verifyTxId);
    if (!txCheck.success || !txCheck.transaction) {
      return NextResponse.json({ success: false, message: 'Could not verify transaction' }, { status: 400 });
    }

    const liveState = String(txCheck.transaction.state || '').toUpperCase();
    if (liveState === 'CONFIRMED') {
      const txLocalId = String(txCheck.transaction.localId || '').trim();
      if (txLocalId && txLocalId !== order.id && !order.id.startsWith(txLocalId)) {
        return NextResponse.json({ success: false, message: 'Transaction mismatch' }, { status: 400 });
      }
      const expectedCents = Math.round(Number(order.amount_lkr) * 100);
      const actualCents = Math.round(Number(txCheck.transaction.amount || 0));
      if (actualCents < expectedCents) {
        return NextResponse.json({ success: false, message: 'Underpayment' }, { status: 400 });
      }

      const locked = await reserveAccountListingAtomic(order.listing_id);
      if (!locked) {
        if (order.user_id) {
          await refundAccountOrderToWallet(
            order.user_id,
            Number(order.amount_lkr),
            `Auto-Refund: Account ${order.listing_code} already reserved during card payment`
          );
          await updateAccountOrder(order.id, {
            status: 'refunded',
            admin_note: `Dialog Pay Webhook CONFIRMED (${verifyTxId}) — account unavailable, auto-refunded to Shadow Wallet`,
          });
        }
        return NextResponse.json({ success: true, status: 'refunded' });
      }

      await updateAccountOrder(order.id, {
        status: 'reserved',
        admin_note: `Dialog Pay Webhook CONFIRMED (${verifyTxId}) — Ready for Admin WhatsApp handover`,
      });
      return NextResponse.json({ success: true, status: 'reserved' });
    }

    if (liveState === 'CANCELLED' || liveState === 'FAILED') {
      await updateAccountOrder(order.id, {
        status: 'cancelled',
        admin_note: `Dialog Pay Webhook ${liveState}`,
      });
    }

    return NextResponse.json({ success: true, state: liveState });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err?.message || 'Webhook error' }, { status: 500 });
  }
}
