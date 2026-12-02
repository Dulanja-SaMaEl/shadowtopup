import { NextResponse } from 'next/server';
import { getSeasonalPromo } from '@/lib/seasonalPromoService';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  try {
    const promo = await getSeasonalPromo();
    return NextResponse.json(
      {
        success: true,
        promo,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        },
      }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to fetch seasonal promo' },
      { status: 500 }
    );
  }
}
