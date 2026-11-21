import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { sendRegistrationOtpEmail } from '@/lib/emailService';
import { encryptAuthPayload, hashOtpCode } from '@/lib/authToken';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';

export async function POST(request: NextRequest) {
  try {
    const clientIp = getClientIp(request.headers);
    const body = await request.json();
    const { name, email, password } = body;

    const trimmedName = String(name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const rawPassword = String(password || '');

    // 1. Rate Limiting: Max 3 registration OTP requests per 10 minutes per IP/Email
    const ipRate = checkRateLimit(`reg_otp_ip_${clientIp}`, 3, 10 * 60 * 1000);
    const emailRate = checkRateLimit(`reg_otp_email_${cleanEmail}`, 3, 10 * 60 * 1000);

    if (!ipRate.allowed || !emailRate.allowed) {
      const waitTime = Math.max(ipRate.retryAfterSeconds, emailRate.retryAfterSeconds);
      return NextResponse.json(
        {
          success: false,
          message: `Too many registration verification attempts. Please wait ${Math.ceil(waitTime / 60)} minute(s) before requesting another code.`,
        },
        { status: 429 }
      );
    }

    if (!trimmedName || trimmedName.length < 2) {
      return NextResponse.json(
        { success: false, message: 'Please enter your full name (minimum 2 characters).' },
        { status: 400 }
      );
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!cleanEmail || !emailRegex.test(cleanEmail)) {
      return NextResponse.json(
        { success: false, message: 'Please enter a valid email address.' },
        { status: 400 }
      );
    }

    if (!rawPassword || rawPassword.length < 6) {
      return NextResponse.json(
        { success: false, message: 'Password must be at least 6 characters.' },
        { status: 400 }
      );
    }

    // Check if account already exists
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    const adminSupabase = createAdminClient(supabaseUrl, supabaseServiceKey);

    const { data: existingProfiles } = await adminSupabase
      .from('profiles')
      .select('id, email')
      .eq('email', cleanEmail)
      .limit(1);

    if (existingProfiles && existingProfiles.length > 0) {
      return NextResponse.json(
        { success: false, message: 'An account with this email address already exists. Please sign in.' },
        { status: 400 }
      );
    }

    // Generate 6-digit numeric OTP
    const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

    // Create cryptographically secure, AES-256-GCM encrypted verification token
    const secretKey = supabaseServiceKey;
    const otpHash = hashOtpCode(otpCode, cleanEmail, secretKey);

    const payload = {
      email: cleanEmail,
      name: trimmedName,
      password: rawPassword,
      otpHash,
      purpose: 'registration',
      expiresAt,
    };

    const verificationToken = encryptAuthPayload(payload, secretKey);

    // Send the OTP via Gmail SMTP
    const emailResult = await sendRegistrationOtpEmail(cleanEmail, trimmedName, otpCode, 10);
    if (!emailResult.success) {
      return NextResponse.json(
        { success: false, message: `Failed to deliver verification email: ${emailResult.error || 'SMTP delivery issue'}. Please verify your email address.` },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: `A 6-digit verification code has been sent to ${cleanEmail}. Please check your inbox!`,
      verificationToken,
      expiresAt,
    });
  } catch (err: any) {
    console.error('[send-registration-otp] Exception:', err);
    return NextResponse.json(
      { success: false, message: err.message || 'Failed to send verification code' },
      { status: 500 }
    );
  }
}
