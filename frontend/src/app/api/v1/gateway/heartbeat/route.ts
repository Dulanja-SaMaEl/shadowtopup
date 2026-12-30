import { NextRequest, NextResponse } from 'next/server';
import {
  getDeviceAllowedChannels,
  getMerchantById,
  isMerchantExpired,
} from '@/lib/ezcashPartnerStore';
import {
  findDeviceByRawToken,
  getShadowPayAppConfig,
  updateGatewayDevice,
  verifyHmacSignature,
} from '@/lib/shadowPayStore';

export const dynamic = 'force-dynamic';

/**
 * POST /api/v1/gateway/heartbeat
 * Called every 5 minutes by ShadowPay LK Android Foreground Service / WorkManager.
 * Updates phone battery %, charging state, network type, channel toggles,
 * and returns latest plan_channels + remote Sri Lankan bank parser rules!
 */
export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    const deviceToken = (request.headers.get('x-device-token') || '').trim();
    const timestamp = (request.headers.get('x-timestamp') || '').trim();
    const signature = (request.headers.get('x-signature') || '').trim();

    if (!deviceToken) {
      return NextResponse.json({ success: false, message: 'Missing X-Device-Token.' }, { status: 401 });
    }

    const device = await findDeviceByRawToken(deviceToken);
    if (!device) {
      return NextResponse.json({ success: false, message: 'Device not found.' }, { status: 401 });
    }

    if (!verifyHmacSignature(rawBody, timestamp, signature, device.device_secret)) {
      return NextResponse.json({ success: false, message: 'Invalid HMAC signature.' }, { status: 401 });
    }

    if (device.is_revoked) {
      return NextResponse.json(
        {
          success: false,
          is_revoked: true,
          message: 'Device has been revoked by Admin.',
        },
        { status: 403 }
      );
    }

    const body = JSON.parse(rawBody || '{}');
    const merchant = await getMerchantById(device.merchant_id);
    if (!merchant) {
      return NextResponse.json({ success: false, message: 'Merchant account not found.' }, { status: 404 });
    }

    const { allowDeviceEzCash, allowDeviceBank } = getDeviceAllowedChannels(merchant);

    const patch: any = {
      last_heartbeat_at: new Date().toISOString(),
    };

    if (typeof body.battery_percent === 'number' && Number.isFinite(body.battery_percent)) {
      patch.battery_percent = Math.max(0, Math.min(100, Math.round(body.battery_percent)));
    }
    if (typeof body.is_charging === 'boolean') {
      patch.is_charging = body.is_charging;
    }
    if (typeof body.network_type === 'string') {
      patch.network_type = body.network_type.trim().slice(0, 30);
    }
    if (typeof body.app_version === 'string' && body.app_version.trim()) {
      patch.app_version = body.app_version.trim().slice(0, 30);
    }
    // Only let the phone overwrite enabled_ezcash/enabled_bank when the user explicitly flipped a switch (`sync_toggles: true`);
    // on regular heartbeats/refreshes, the Web/Admin DB is the source of truth (clamped by plan + eZ Cash source mode)!
    const userToggled = body.sync_toggles === true;
    patch.enabled_ezcash = allowDeviceEzCash
      ? userToggled && typeof body.enabled_ezcash === 'boolean'
        ? body.enabled_ezcash
        : device.enabled_ezcash
      : false;
    patch.enabled_bank = allowDeviceBank
      ? userToggled && typeof body.enabled_bank === 'boolean'
        ? body.enabled_bank
        : device.enabled_bank
      : false;

    const updated = await updateGatewayDevice(device.id, patch);
    const appConfig = await getShadowPayAppConfig();
    const expired = isMerchantExpired(merchant);

    return NextResponse.json(
      {
        success: true,
        is_revoked: false,
        merchant: {
          id: merchant.id,
          name: merchant.name,
          plan_channels: merchant.plan_channels,
          source_mode: merchant.source_mode,
          ezcash_number: merchant.ezcash_number,
          is_active: merchant.is_active && !expired,
          expired,
          expires_at: merchant.expires_at,
        },
        device: {
          id: device.id,
          enabled_ezcash: updated?.enabled_ezcash ?? patch.enabled_ezcash,
          enabled_bank: updated?.enabled_bank ?? patch.enabled_bank,
          allowed_ezcash: allowDeviceEzCash,
          allowed_bank: allowDeviceBank,
          total_synced: updated?.total_synced ?? device.total_synced,
        },
        app_config: {
          latest_app_version: appConfig.latestAppVersion,
          apk_download_url: appConfig.apkDownloadUrl,
          bank_rules: appConfig.bankRules,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    console.error('[ShadowPay Heartbeat Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Heartbeat failed.' },
      { status: 500 }
    );
  }
}
