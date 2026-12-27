import { NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/authGuard';
import { listAccountOrders, listAccountSubmissions } from '@/lib/accountsStore';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const authUser = await getAuthenticatedUser();
    if (!authUser) {
      return NextResponse.json({ success: false, message: 'Authentication required.' }, { status: 401 });
    }

    const [orders, submissions] = await Promise.all([
      listAccountOrders(authUser.id),
      listAccountSubmissions(authUser.id),
    ]);

    return NextResponse.json({
      success: true,
      orders,
      submissions,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to load your account orders.' },
      { status: 500 }
    );
  }
}
