import { NextResponse } from 'next/server';
import { getFFLikesConfig } from '@/lib/ffLikesStore';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  try {
    const config = await getFFLikesConfig();
    return NextResponse.json(
      {
        success: true,
        config: {
          customerEnabled: config.customerEnabled,
          comingSoonTitle: config.comingSoonTitle,
          comingSoonMessage: config.comingSoonMessage,
          packages: config.packages.filter((p) => p.isActive),
          updatedAt: config.updatedAt,
        },
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to load Likes config' },
      { status: 500 }
    );
  }
}
