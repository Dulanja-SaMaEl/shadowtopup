import { NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/authGuard';
import { listGloryOrders, pollRunningGloryOrdersIfStale } from '@/lib/ffGloryStore';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const authUser = await getAuthenticatedUser();
    if (!authUser) {
      return NextResponse.json({ success: false, message: 'Authentication required.' }, { status: 401 });
    }
    let orders = await listGloryOrders(authUser.id);
    if (orders.some((o) => o.status === 'running' && o.ffglory_group_id)) {
      const polled = await pollRunningGloryOrdersIfStale(60_000);
      if (polled && polled.polled > 0) {
        orders = await listGloryOrders(authUser.id);
      }
    }
    return NextResponse.json({ success: true, orders });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to load your Glory orders.' },
      { status: 500 }
    );
  }
}
