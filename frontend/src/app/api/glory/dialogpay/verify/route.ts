import { NextRequest, NextResponse } from 'next/server';
import { getDialogPayTransaction } from '@/lib/dialogPayService';
import {
  acquireGloryLaunchLock,
  executeGloryOrderLaunch,
  getGloryOrderById,
  refundGloryOrderToWallet,
  releaseGloryLaunchLock,
  updateGloryOrderRecord,
} from '@/lib/ffGloryStore';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const orderId = url.searchParams.get('order_id');
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || url.origin).replace(/\/$/, '');
  const baseReturn = `${appUrl}/games/free-fire-glory`;

  if (!orderId) {
    return NextResponse.redirect(`${baseReturn}?payment=error`);
  }

  try {
    const order = await getGloryOrderById(orderId);
    if (!order) {
      return NextResponse.redirect(`${baseReturn}?payment=error`);
    }
    if (order.status === 'running' || order.status === 'completed') {
      return NextResponse.redirect(`${baseReturn}?payment=success&order_id=${encodeURIComponent(orderId)}`);
    }
    if (order.status === 'refunded') {
      return NextResponse.redirect(`${baseReturn}?payment=refunded&order_id=${encodeURIComponent(orderId)}`);
    }

    const txId = order.payment_tx_id || url.searchParams.get('transaction_id') || url.searchParams.get('id');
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

          const locked = await acquireGloryLaunchLock(order.id);
          if (!locked) {
            return NextResponse.redirect(`${baseReturn}?payment=pending&order_id=${encodeURIComponent(orderId)}`);
          }

          try {
            const { launch } = await executeGloryOrderLaunch(order);
            if (!launch.launched) {
              if (order.user_id) {
                await refundGloryOrderToWallet(
                  order.user_id,
                  Number(order.amount_lkr),
                  `Dialog Pay Auto-Refund: FF Glory launch failed (${order.package_name}, Guild ${order.clan_id})`
                );
                await updateGloryOrderRecord(order.id, {
                  status: 'refunded',
                  admin_note: `Dialog Pay CONFIRMED (${txId}) but Glory launch failed — auto-refunded LKR ${order.amount_lkr} to Shadow Wallet | ${launch.message}`,
                });
              }
              return NextResponse.redirect(`${baseReturn}?payment=refunded&order_id=${encodeURIComponent(orderId)}`);
            }
            return NextResponse.redirect(`${baseReturn}?payment=success&order_id=${encodeURIComponent(orderId)}`);
          } finally {
            releaseGloryLaunchLock(order.id);
          }
        } else if (liveState === 'CANCELLED' || liveState === 'FAILED') {
          await updateGloryOrderRecord(order.id, {
            status: 'rejected',
            admin_note: `Dialog Pay transaction ${liveState.toLowerCase()}`,
          });
          return NextResponse.redirect(`${baseReturn}?payment=cancelled&order_id=${encodeURIComponent(orderId)}`);
        }
      }
    }

    return NextResponse.redirect(`${baseReturn}?payment=pending&order_id=${encodeURIComponent(orderId)}`);
  } catch (err) {
    console.error('[FFGlory DialogPay Verify Error]:', err);
    return NextResponse.redirect(`${baseReturn}?payment=error`);
  }
}
