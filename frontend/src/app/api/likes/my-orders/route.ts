import { NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/authGuard';
import { listLikeOrders } from '@/lib/ffLikesStore';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const authUser = await getAuthenticatedUser();
    if (!authUser) {
      return NextResponse.json({ success: false, message: 'Authentication required' }, { status: 401 });
    }

    const orders = await listLikeOrders(authUser.id);
    return NextResponse.json({
      success: true,
      orders: orders.slice(0, 30),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to load Likes order history' },
      { status: 500 }
    );
  }
}
