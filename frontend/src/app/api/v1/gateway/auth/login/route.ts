import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  ensureShadowMasterMerchant,
  EzCashApiMerchant,
  getDeviceAllowedChannels,
  getMerchantsByAssignedUser,
  isMerchantExpired,
  listEzCashMerchants,
} from '@/lib/ezcashPartnerStore';
import {
  createGatewayDevice,
  getShadowPayAppConfig,
} from '@/lib/shadowPayStore';

export const dynamic = 'force-dynamic';

const ADMIN_EMAILS = new Set([
  'admin@shadowstorelk.com',
  'admin@shadowtopup.com',
  'adminshadowstorelk.com@gmail.com',
]);

// Simple in-memory per-IP login throttle (10 attempts / 5 min)
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 5 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 15) return false;
  entry.count += 1;
  return true;
}

/**
 * POST /api/v1/gateway/auth/login
 * Authenticates a Shadow Store user (Admin or assigned Partner Client) from the ShadowPay LK Android App,
 * pairs the Android phone, and returns per-device credentials (device_token + device_secret for HMAC-SHA256)
 * along with subscription plan_channels and remote Sri Lankan bank parser rules.
 */
export async function POST(request: NextRequest) {
  try {
    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      request.headers.get('x-real-ip') ||
      'unknown';

    if (!checkRateLimit(ip)) {
      return NextResponse.json(
        { success: false, message: 'Too many login attempts. Please wait a few minutes and try again.' },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const selectedMerchantId = body.merchant_id ? String(body.merchant_id).trim() : null;
    const deviceName = String(body.device_name || body.device_model || 'Android Phone').trim().slice(0, 80);
    const deviceModel = body.device_model ? String(body.device_model).trim().slice(0, 80) : null;
    const androidVersion = body.android_version ? String(body.android_version).trim().slice(0, 40) : null;
    const appVersion = body.app_version ? String(body.app_version).trim().slice(0, 30) : '1.0.0';

    if (!email || !password) {
      return NextResponse.json(
        { success: false, message: 'Email and password are required.' },
        { status: 400 }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
      return NextResponse.json(
        { success: false, message: 'Server auth configuration is incomplete.' },
        { status: 500 }
      );
    }

    // 1. Verify email + password against Supabase Auth
    const authClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: signInData, error: signInErr } = await authClient.auth.signInWithPassword({
      email,
      password,
    });

    if (signInErr || !signInData?.user) {
      return NextResponse.json(
        { success: false, message: 'Invalid Shadow Store email or password.' },
        { status: 401 }
      );
    }

    const user = signInData.user;
    const adminSb = createClient(supabaseUrl, supabaseServiceKey);
    const { data: profile } = await adminSb
      .from('profiles')
      .select('id, name, email, role, is_banned, banned_at')
      .eq('id', user.id)
      .maybeSingle();

    if (profile?.is_banned || profile?.banned_at) {
      return NextResponse.json(
        { success: false, message: 'This account is suspended and cannot pair a gateway device.' },
        { status: 403 }
      );
    }

    const isAdmin = profile?.role === 'admin' || ADMIN_EMAILS.has(email);

    // 2. Resolve eligible merchants for this user
    let availableMerchants: EzCashApiMerchant[] = [];
    if (isAdmin) {
      const master = await ensureShadowMasterMerchant();
      const { merchants } = await listEzCashMerchants();
      availableMerchants = [master, ...merchants.filter((m) => m.id !== master.id)];
    } else {
      availableMerchants = await getMerchantsByAssignedUser(user.id, email);
    }

    if (availableMerchants.length === 0) {
      return NextResponse.json(
        {
          success: false,
          message:
            'No ShadowPay API client is assigned to your Shadow Store account yet. Ask Shadow Store Admin to assign your account in Admin -> eZ Cash API.',
        },
        { status: 403 }
      );
    }

    const targetMerchant =
      (selectedMerchantId ? availableMerchants.find((m) => m.id === selectedMerchantId) : null) ||
      availableMerchants[0];

    if (!targetMerchant.is_active) {
      return NextResponse.json(
        { success: false, message: `Client "${targetMerchant.name}" is currently paused by Admin.` },
        { status: 403 }
      );
    }

    if (isMerchantExpired(targetMerchant)) {
      return NextResponse.json(
        { success: false, message: `Subscription for "${targetMerchant.name}" has expired. Please renew with Admin.` },
        { status: 403 }
      );
    }

    // 3. Pair device & generate HMAC-SHA256 secret (strictly gated by plan + eZ Cash source mode!)
    const { allowDeviceEzCash, allowDeviceBank } = getDeviceAllowedChannels(targetMerchant);

    const { device, rawToken, deviceSecret } = await createGatewayDevice({
      merchantId: targetMerchant.id,
      userId: user.id,
      deviceName,
      deviceModel,
      androidVersion,
      appVersion,
      enabledEzcash: allowDeviceEzCash,
      enabledBank: allowDeviceBank,
    });

    const appConfig = await getShadowPayAppConfig();

    return NextResponse.json(
      {
        success: true,
        message: `Device paired to "${targetMerchant.name}".`,
        user: {
          id: user.id,
          email,
          name: profile?.name || email,
          is_admin: isAdmin,
        },
        device: {
          id: device.id,
          device_name: device.device_name,
          device_token: rawToken,
          device_secret: deviceSecret,
          enabled_ezcash: allowDeviceEzCash,
          enabled_bank: allowDeviceBank,
          allowed_ezcash: allowDeviceEzCash,
          allowed_bank: allowDeviceBank,
        },
        merchant: {
          id: targetMerchant.id,
          name: targetMerchant.name,
          plan_channels: targetMerchant.plan_channels,
          source_mode: targetMerchant.source_mode,
          ezcash_number: targetMerchant.ezcash_number,
          is_active: targetMerchant.is_active,
          expires_at: targetMerchant.expires_at,
        },
        available_merchants: availableMerchants.map((m) => ({
          id: m.id,
          name: m.name,
          plan_channels: m.plan_channels,
          source_mode: m.source_mode,
          ezcash_number: m.ezcash_number,
        })),
        app_config: {
          latest_app_version: appConfig.latestAppVersion,
          apk_download_url: appConfig.apkDownloadUrl,
          bank_rules: appConfig.bankRules,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    console.error('[ShadowPay Gateway Login Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Gateway login failed.' },
      { status: 500 }
    );
  }
}
