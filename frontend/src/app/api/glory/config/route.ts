import { NextResponse } from 'next/server';
import { getFFGloryConfig, toPublicGloryConfig } from '@/lib/ffGloryStore';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const config = await getFFGloryConfig();
    return NextResponse.json({
      success: true,
      config: toPublicGloryConfig(config),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to load FF Glory config.' },
      { status: 500 }
    );
  }
}
