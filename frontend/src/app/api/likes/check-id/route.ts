import { NextRequest, NextResponse } from 'next/server';
import { checkLikeUid, isValidLikeUid } from '@/lib/ffLikesService';
import { getFFLikesConfig } from '@/lib/ffLikesStore';
import { requireAdmin } from '@/lib/authGuard';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const config = await getFFLikesConfig();
    if (!config.customerEnabled) {
      const admin = await requireAdmin();
      if (!admin) {
        return NextResponse.json(
          { success: false, message: 'Free Fire Profile Likes is coming soon.' },
          { status: 403 }
        );
      }
    }

    const uid = String(request.nextUrl.searchParams.get('uid') || '').trim();
    if (!isValidLikeUid(uid)) {
      return NextResponse.json(
        { success: false, message: 'Please enter a valid Free Fire Player UID (7–15 digits).' },
        { status: 400 }
      );
    }

    const result = await checkLikeUid(uid);
    if (!result.success || !result.data) {
      return NextResponse.json(
        { success: false, message: result.error || 'Could not verify Player UID.' },
        { status: result.httpStatus && result.httpStatus >= 400 ? result.httpStatus : 400 }
      );
    }

    return NextResponse.json({
      success: true,
      data: result.data,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'UID lookup failed.' },
      { status: 500 }
    );
  }
}
