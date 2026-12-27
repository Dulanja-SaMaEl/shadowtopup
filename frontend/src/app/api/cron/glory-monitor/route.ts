import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/authGuard';
import { pollRunningGloryOrders } from '@/lib/ffGloryStore';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const cronSecret = (process.env.CRON_SECRET || '').trim();
    const authHeader = request.headers.get('authorization');

    if (cronSecret) {
      if (authHeader !== `Bearer ${cronSecret}`) {
        return NextResponse.json({ success: false, message: 'Unauthorized cron call.' }, { status: 401 });
      }
    } else {
      // Never allow anonymous public traffic when CRON_SECRET is unset
      const admin = await requireAdmin();
      if (!admin) {
        return NextResponse.json(
          {
            success: false,
            message: 'Unauthorized: configure CRON_SECRET or authenticate as Admin.',
          },
          { status: 401 }
        );
      }
    }

    const summary = await pollRunningGloryOrders();
    return NextResponse.json({
      success: true,
      ...summary,
      ranAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('[Cron Glory Monitor Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Glory monitor failed.' },
      { status: 500 }
    );
  }
}
