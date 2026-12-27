import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/authGuard';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';
import {
  createAccountSubmission,
  getAccountsConfig,
  listAccountSubmissions,
  sanitizeImageList,
  sanitizeSafeUrl,
} from '@/lib/accountsStore';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const authUser = await getAuthenticatedUser();
    if (!authUser) {
      return NextResponse.json({ success: false, message: 'Authentication required.' }, { status: 401 });
    }
    const submissions = await listAccountSubmissions(authUser.id);
    return NextResponse.json({ success: true, submissions });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to load submissions.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser();
    if (!authUser) {
      return NextResponse.json(
        { success: false, message: 'Please log in to submit your Free Fire account for sale.' },
        { status: 401 }
      );
    }

    const ip = getClientIp(request.headers);
    const rl = checkRateLimit(`acc_submit:${authUser.id}:${ip}`, 5, 10 * 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, message: `Too many account submissions. Please wait ${rl.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const config = await getAccountsConfig();
    if (!config.allowSellSubmissions && authUser.role !== 'admin') {
      return NextResponse.json(
        { success: false, message: 'Account sell submissions are currently paused.' },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const sellerName = String(body.sellerName || authUser.profile?.name || authUser.email.split('@')[0])
      .trim()
      .slice(0, 80);
    const sellerWhatsapp = String(body.sellerWhatsapp || '').trim().slice(0, 30);
    const title = String(body.title || '').trim().slice(0, 120);
    const serverRegion = String(body.serverRegion || 'SG').trim().toUpperCase().slice(0, 20);
    const bindType = String(body.bindType || 'Google').trim().slice(0, 40);
    const recoveryEmailStatus = String(body.recoveryEmailStatus || 'Clean / Changeable').trim().slice(0, 80);
    const accountLevel = Math.max(1, Math.min(100, Math.floor(Number(body.accountLevel) || 0)));
    const maskedUid = String(body.maskedUid || '').trim().slice(0, 30) || null;
    const rankBr = String(body.rankBr || '').trim().slice(0, 40) || null;
    const rankCs = String(body.rankCs || '').trim().slice(0, 40) || null;
    const evoGunsCount = Math.max(0, Math.min(200, Math.floor(Number(body.evoGunsCount) || 0)));
    const evoGunsList = String(body.evoGunsList || '').trim().slice(0, 600) || null;
    const bundlesHighlights = String(body.bundlesHighlights || '').trim().slice(0, 600) || null;
    const gunSkinsCount = Math.max(0, Math.min(5000, Math.floor(Number(body.gunSkinsCount) || 0)));
    const primeLevel = String(body.primeLevel || '').trim().slice(0, 40) || null;
    const expectedPriceLkr = Number(body.expectedPriceLkr || 0);
    const notes = String(body.notes || '').trim().slice(0, 1000) || null;
    const images = sanitizeImageList(body.images);
    const videoUrl = sanitizeSafeUrl(body.videoUrl);

    if (!title || title.length < 4) {
      return NextResponse.json(
        { success: false, message: 'Please enter a descriptive account title (at least 4 characters).' },
        { status: 400 }
      );
    }
    if (!sellerWhatsapp || sellerWhatsapp.replace(/\D/g, '').length < 9) {
      return NextResponse.json(
        { success: false, message: 'Please enter a valid WhatsApp number so Admin can contact you.' },
        { status: 400 }
      );
    }
    if (!Number.isFinite(expectedPriceLkr) || expectedPriceLkr < 500) {
      return NextResponse.json(
        { success: false, message: 'Please enter a valid expected selling price (minimum LKR 500).' },
        { status: 400 }
      );
    }
    if (!accountLevel || accountLevel < 1) {
      return NextResponse.json(
        { success: false, message: 'Please enter your Free Fire account level.' },
        { status: 400 }
      );
    }
    if (images.length < 1) {
      return NextResponse.json(
        { success: false, message: 'Please upload at least 1 screenshot of your Free Fire profile or vault.' },
        { status: 400 }
      );
    }

    const submission = await createAccountSubmission({
      user_id: authUser.id,
      seller_name: sellerName,
      seller_email: authUser.email,
      seller_whatsapp: sellerWhatsapp,
      title,
      server_region: serverRegion,
      bind_type: bindType,
      recovery_email_status: recoveryEmailStatus,
      account_level: accountLevel,
      masked_uid: maskedUid,
      rank_br: rankBr,
      rank_cs: rankCs,
      evo_guns_count: evoGunsCount,
      evo_guns_list: evoGunsList,
      bundles_highlights: bundlesHighlights,
      gun_skins_count: gunSkinsCount,
      prime_level: primeLevel,
      expected_price_lkr: expectedPriceLkr,
      notes,
      images,
      video_url: videoUrl,
    });

    return NextResponse.json({
      success: true,
      message: 'Account submission received! Our Admin team will review it and reach out on WhatsApp.',
      submission,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to submit account.' },
      { status: 500 }
    );
  }
}
