import { NextRequest, NextResponse } from 'next/server';
import { getSeasonalPromo, updateSeasonalPromo } from '@/lib/seasonalPromoService';
import { requireAdmin } from '@/lib/authGuard';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  try {
    const adminUser = await requireAdmin();
    if (!adminUser) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: Admin privileges required' },
        { status: 403 }
      );
    }

    const promo = await getSeasonalPromo();
    return NextResponse.json({
      success: true,
      promo,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to load seasonal promo settings' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const adminUser = await requireAdmin();
    if (!adminUser) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: Admin privileges required' },
        { status: 403 }
      );
    }

    const body = await request.json();

    const updates: Record<string, any> = {};
    if (typeof body.snowfallEnabled === 'boolean') updates.snowfallEnabled = body.snowfallEnabled;
    if (body.snowIntensity === 'light' || body.snowIntensity === 'medium' || body.snowIntensity === 'heavy') {
      updates.snowIntensity = body.snowIntensity;
    }
    if (typeof body.bannerEnabled === 'boolean') updates.bannerEnabled = body.bannerEnabled;
    if (typeof body.showFeaturedCard === 'boolean') updates.showFeaturedCard = body.showFeaturedCard;
    if (typeof body.badgeText === 'string') updates.badgeText = body.badgeText;
    if (typeof body.highlightTag === 'string') updates.highlightTag = body.highlightTag;
    if (typeof body.headline === 'string') updates.headline = body.headline;
    if (typeof body.subtext === 'string') updates.subtext = body.subtext;
    if (typeof body.ctaText === 'string') updates.ctaText = body.ctaText;
    if (typeof body.ctaHref === 'string') updates.ctaHref = body.ctaHref;
    if (typeof body.countdownEnabled === 'boolean') updates.countdownEnabled = body.countdownEnabled;
    if (typeof body.saleEndAt === 'string') updates.saleEndAt = body.saleEndAt;
    if (typeof body.autoHideOnExpiry === 'boolean') updates.autoHideOnExpiry = body.autoHideOnExpiry;
    if (body.promoBanner && typeof body.promoBanner === 'object') {
      const pb = body.promoBanner;
      const pbUpdates: Record<string, any> = {};
      if (typeof pb.enabled === 'boolean') pbUpdates.enabled = pb.enabled;
      if (typeof pb.showHomepageCard === 'boolean') pbUpdates.showHomepageCard = pb.showHomepageCard;
      if (typeof pb.showTopStrip === 'boolean') pbUpdates.showTopStrip = pb.showTopStrip;
      if (typeof pb.theme === 'string') pbUpdates.theme = pb.theme;
      if (typeof pb.icon === 'string') pbUpdates.icon = pb.icon;
      if (typeof pb.badgeText === 'string') pbUpdates.badgeText = pb.badgeText;
      if (typeof pb.highlightTag === 'string') pbUpdates.highlightTag = pb.highlightTag;
      if (typeof pb.headline === 'string') pbUpdates.headline = pb.headline;
      if (typeof pb.subtext === 'string') pbUpdates.subtext = pb.subtext;
      if (typeof pb.ctaText === 'string') pbUpdates.ctaText = pb.ctaText;
      if (typeof pb.ctaHref === 'string') pbUpdates.ctaHref = pb.ctaHref;
      updates.promoBanner = pbUpdates;
    }

    const updated = await updateSeasonalPromo(updates);

    return NextResponse.json({
      success: true,
      message: 'Seasonal promo settings saved and published live!',
      promo: updated,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to update seasonal promo settings' },
      { status: 500 }
    );
  }
}
