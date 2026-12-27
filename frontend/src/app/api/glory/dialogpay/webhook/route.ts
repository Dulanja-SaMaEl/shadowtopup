import { NextRequest, NextResponse } from 'next/server';
import { getDialogPayTransaction } from '@/lib/dialogPayService';
import {
  acquireGloryLaunchLock,
  executeGloryOrderLaunch,
  findGloryOrderByTxId,
  getGloryOrderById,
  refundGloryOrderToWallet,
  releaseGloryLaunchLock,
  updateGloryOrderRecord,
} from '@/lib/ffGloryStore';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const txId = String(body.id || body.transactionId || body.transaction_id || '').trim();
    const localId = String(body.localId || body.order_id || '').trim();

    let order = localId ? await getGloryOrderById(localId) : null;
    if (!order && txId) order = await findGloryOrderByTxId(txId);
    if (!order) return NextResponse.json({ success: true, ignored: true });

    if (['running', 'completed', 'refunded'].includes(order.status)) {
      return NextResponse.json({ success: true, status: order.status });
    }

    const verifyTxId = txId || order.payment_tx_id;
    if (!verifyTxId) return NextResponse.json({ success: false, message: 'Missing tx id' }, { status: 400 });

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

      const locked = await acquireGloryLaunchLock(order.id);
      if (!locked) return NextResponse.json({ success: true, status: 'in_progress' });

      try {
        const { launch } = await executeGloryOrderLaunch(order);
        if (!launch.launched && order.user_id) {
          await refundGloryOrderToWallet(
            order.user_id,
            Number(order.amount_lkr),
            `Dialog Pay Auto-Refund: FF Glory launch failed (${order.package_name}, Guild ${order.clan_id})`
          );
          await updateGloryOrderRecord(order.id, {
            status: 'refunded',
            admin_note: `Dialog Pay Webhook CONFIRMED (${verifyTxId}) — launch failed, auto-refunded to Shadow Wallet | ${launch.message}`,
          });
          return NextResponse.json({ success: true, status: 'refunded' });
        }
        return NextResponse.json({ success: true, status: 'running' });
      } finally {
        releaseGloryLaunchLock(order.id);
      }
    }

    if (liveState === 'CANCELLED' || liveState === 'FAILED') {
      await updateGloryOrderRecord(order.id, {
        status: 'rejected',
        admin_note: `Dialog Pay Webhook ${liveState}`,
      });
    }

    return NextResponse.json({ success: true, state: liveState });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err?.message || 'Webhook error' }, { status: 500 });
  }
}
