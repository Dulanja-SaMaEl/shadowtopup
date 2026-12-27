import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/authGuard';
import { sanitizeFileName, validateImageUpload } from '@/lib/fileSecurity';
import { getAccountsAdminSupabase } from '@/lib/accountsStore';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser();
    if (!authUser) {
      return NextResponse.json(
        { success: false, message: 'Authentication required to upload images.' },
        { status: 401 }
      );
    }

    const ip = getClientIp(request.headers);
    const rl = checkRateLimit(`acc_upload:${authUser.id}:${ip}`, 15, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, message: `Too many uploads. Please retry in ${rl.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const formData = await request.formData();
    const file = (formData.get('file') || formData.get('image') || formData.get('receipt')) as File | null;

    if (!file || typeof file.arrayBuffer !== 'function') {
      return NextResponse.json({ success: false, message: 'No image file provided.' }, { status: 400 });
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    // Strictly enforce JPEG/PNG/WebP magic bytes and <= 5MB
    const validation = validateImageUpload(file.name, buffer);
    if (!validation.valid) {
      return NextResponse.json({ success: false, message: validation.error }, { status: 400 });
    }

    // 1. Prefer ImgBB if configured (already used by Shadow Store receipt uploader)
    const imgbbKey = process.env.IMGBB_API_KEY;
    if (imgbbKey) {
      const bodyParams = new URLSearchParams();
      bodyParams.append('image', buffer.toString('base64'));
      const imgbbRes = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(imgbbKey)}`, {
        method: 'POST',
        body: bodyParams,
      });
      const imgbbData = await imgbbRes.json().catch(() => null);
      if (imgbbData?.success && imgbbData?.data?.url) {
        return NextResponse.json({
          success: true,
          url: imgbbData.data.url,
          provider: 'imgbb',
        });
      }
    }

    // 2. Fallback to Supabase Storage (creates/uses 'account-media' public bucket if available)
    const supabase = getAccountsAdminSupabase();
    if (supabase) {
      const bucket = 'account-media';
      try {
        await supabase.storage.createBucket(bucket, { public: true }).catch(() => null);
      } catch {}
      const filePath = `${authUser.id}/${sanitizeFileName(file.name)}`;
      const contentType =
        validation.safeExtension === '.png'
          ? 'image/png'
          : validation.safeExtension === '.webp'
          ? 'image/webp'
          : 'image/jpeg';

      const { error: upErr } = await supabase.storage.from(bucket).upload(filePath, buffer, {
        contentType,
        upsert: false,
      });

      if (!upErr) {
        const { data: pubData } = supabase.storage.from(bucket).getPublicUrl(filePath);
        if (pubData?.publicUrl) {
          return NextResponse.json({
            success: true,
            url: pubData.publicUrl,
            provider: 'supabase_storage',
          });
        }
      }
    }

    return NextResponse.json(
      {
        success: false,
        message: 'Image upload failed. Please configure IMGBB_API_KEY or Supabase Storage bucket.',
      },
      { status: 500 }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to upload image.' },
      { status: 500 }
    );
  }
}
