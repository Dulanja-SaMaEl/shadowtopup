import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { sendPasswordResetOtpEmail } from '@/lib/emailService';
import { encryptAuthPayload, hashOtpCode } from '@/lib/authToken';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';

export async function POST(request: NextRequest) {
  try {
    const clientIp = getClientIp(request.headers);
    const body = await request.json();
    const { email } = body;

    const cleanEmail = String(email || '').trim().toLowerCase();

    // 1. Rate Limiting: Max 3 reset requests per 10 minutes per IP/Email
    const ipRate = checkRateLimit(`pwd_reset_ip_${clientIp}`, 3, 10 * 60 * 1000);
    const emailRate = checkRateLimit(`pwd_reset_email_${cleanEmail}`, 3, 10 * 60 * 1000);

    if (!ipRate.allowed || !emailRate.allowed) {
      const waitTime = Math.max(ipRate.retryAfterSeconds, emailRate.retryAfterSeconds);
      return NextResponse.json(
        {
          success: false,
          message: `Too many password reset attempts. Please wait ${Math.ceil(waitTime / 60)} minute(s) before trying again.`,
        },
        { status: 429 }
      );
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!cleanEmail || !emailRegex.test(cleanEmail)) {
      return NextResponse.json(
        { success: false, message: 'Please enter a valid email address.' },
        { status: 400 }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

    if (!supabaseUrl || !supabaseServiceKey) {
      return NextResponse.json(
        { success: false, message: 'Server configuration error: missing database credentials.' },
        { status: 500 }
      );
    }

    const adminSupabase = createAdminClient(supabaseUrl, supabaseServiceKey);

    // 1. Verify user exists in profiles or auth
    const { data: profiles, error: profileErr } = await adminSupabase
      .from('profiles')
      .select('id, email, name')
      .eq('email', cleanEmail)
      .limit(1);

    if (profileErr) {
      console.error('[send-password-reset-otp] Profile query error:', profileErr);
    }

    let targetUserId = profiles && profiles[0] ? profiles[0].id : null;
    let targetName = profiles && profiles[0]?.name ? profiles[0].name : '';

    // Fallback: If not in profiles, search via auth admin list
    if (!targetUserId) {
      const { data: authUsers } = await adminSupabase.auth.admin.listUsers();
      const matched = authUsers?.users?.find((u) => u.email?.toLowerCase() === cleanEmail);
      if (matched) {
        targetUserId = matched.id;
        targetName = matched.user_metadata?.name || '';
      }
    }

    if (!targetUserId) {
      // Security: Mitigate user account enumeration by returning generic response
      return NextResponse.json({
        success: true,
        message: `If an account exists with this email address, a 6-digit verification code has been dispatched. Please check your inbox!`,
        verificationToken: '',
        expiresAt: Date.now() + 10 * 60 * 1000,
      });
    }

    // 2. Generate 6-digit numeric OTP
    const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

    // 3. Create cryptographically secure, encrypted verification token (OTP is NEVER exposed in plaintext)
    const secretKey = supabaseServiceKey;
    const otpHash = hashOtpCode(otpCode, cleanEmail, secretKey);

    const payload = {
      email: cleanEmail,
      userId: targetUserId,
      name: targetName,
      otpHash,
      purpose: 'password_reset',
      expiresAt,
    };

    const verificationToken = encryptAuthPayload(payload, secretKey);

    // 4. Send the OTP via Email
    const emailResult = await sendPasswordResetOtpEmail(cleanEmail, targetName || 'Player', otpCode, 10);
    if (!emailResult.success) {
      return NextResponse.json(
        { success: false, message: `Failed to deliver reset code: ${emailResult.error || 'Email service unavailable'}. Please verify your email or try again later.` },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: `A 6-digit password reset code has been sent to ${cleanEmail}. Please check your inbox!`,
      verificationToken,
      expiresAt,
    });
  } catch (err: any) {
    console.error('[send-password-reset-otp] Exception:', err);
    return NextResponse.json(
      { success: false, message: err.message || 'Failed to send password reset code' },
      { status: 500 }
    );
  }
}
