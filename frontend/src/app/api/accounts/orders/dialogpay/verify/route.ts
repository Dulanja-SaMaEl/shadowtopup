import { NextRequest, NextResponse } from 'next/server';
import { getDialogPayTransaction } from '@/lib/dialogPayService';
import {
  getAccountOrderById,
  refundAccountOrderToWallet,
  reserveAccountListingAtomic,
  updateAccountOrder,
} from '@/lib/accountsStore';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const orderId = url.searchParams.get('order_id');
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || url.origin).replace(/\/$/, '');

  if (!orderId) {
    return NextResponse.redirect(`${appUrl}/accounts?payment=error`);
  }

  try {
    const order = await getAccountOrderById(orderId);
    if (!order) {
      return NextResponse.redirect(`${appUrl}/accounts?payment=error`);
    }

    const detailReturn = `${appUrl}/accounts/${encodeURIComponent(order.listing_id)}`;
    if (order.status === 'reserved' || order.status === 'delivered') {
      return NextResponse.redirect(`${detailReturn}?payment=success&order_code=${encodeURIComponent(order.order_code)}`);
    }
    if (order.status === 'refunded') {
      return NextResponse.redirect(`${detailReturn}?payment=refunded&order_code=${encodeURIComponent(order.order_code)}`);
    }

    const txId = order.payment_tx_id || url.searchParams.get('transaction_id') || url.searchParams.get('id');
    if (txId) {
      const txCheck = await getDialogPayTransaction(txId);
      if (txCheck.success && txCheck.transaction) {
        const liveState = String(txCheck.transaction.state || '').toUpperCase();
        if (liveState === 'CONFIRMED') {
          const txLocalId = String(txCheck.transaction.localId || '').trim();
          if (txLocalId && txLocalId !== order.id && !order.id.startsWith(txLocalId)) {
            return NextResponse.redirect(`${detailReturn}?payment=error&reason=transaction_mismatch`);
          }
          const expectedCents = Math.round(Number(order.amount_lkr) * 100);
          const actualCents = Math.round(Number(txCheck.transaction.amount || 0));
          if (actualCents < expectedCents) {
            return NextResponse.redirect(`${detailReturn}?payment=error&reason=underpayment`);
          }

          const locked = await reserveAccountListingAtomic(order.listing_id);
          if (!locked) {
            if (order.user_id) {
              await refundAccountOrderToWallet(
                order.user_id,
                Number(order.amount_lkr),
                `Auto-Refund: Account ${order.listing_code} was reserved by another buyer during card payment`
              );
              await updateAccountOrder(order.id, {
                status: 'refunded',
                admin_note: `Dialog Pay CONFIRMED (${txId}) but account already reserved — auto-refunded LKR ${order.amount_lkr} to Shadow Wallet`,
              });
            }
            return NextResponse.redirect(`${detailReturn}?payment=refunded&order_code=${encodeURIComponent(order.order_code)}`);
          }

          await updateAccountOrder(order.id, {
            status: 'reserved',
            admin_note: `Dialog Pay CONFIRMED (${txId}) — Account locked & ready for Admin WhatsApp handover (${order.customer_whatsapp || 'N/A'})`,
          });
          return NextResponse.redirect(`${detailReturn}?payment=success&order_code=${encodeURIComponent(order.order_code)}`);
        } else if (liveState === 'CANCELLED' || liveState === 'FAILED') {
          await updateAccountOrder(order.id, {
            status: 'cancelled',
            admin_note: `Dialog Pay transaction ${liveState.toLowerCase()}`,
          });
          return NextResponse.redirect(`${detailReturn}?payment=cancelled`);
        }
      }
    }

    return NextResponse.redirect(`${detailReturn}?payment=pending&order_code=${encodeURIComponent(order.order_code)}`);
  } catch (err) {
    console.error('[Accounts DialogPay Verify Error]:', err);
    return NextResponse.redirect(`${appUrl}/accounts?payment=error`);
  }
}
