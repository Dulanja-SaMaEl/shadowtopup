import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/authGuard';
import {
  ensureShadowMasterMerchant,
  getDeviceAllowedChannels,
  getMerchantById,
  ingestEzCashReceipt,
  isShadowMasterMerchant,
  listEzCashMerchants,
  listEzCashReceipts,
  SITE_EZCASH_NUMBER,
  updateEzCashMerchant,
} from '@/lib/ezcashPartnerStore';
import {
  BankParserRule,
  DEFAULT_SRI_LANKA_BANK_RULES,
  parseGatewayAlert,
} from '@/lib/bankSmsParser';
import {
  createBankPaymentIntent,
  deleteGatewayDevice,
  getGatewayDebugLogs,
  getShadowPayAppConfig,
  ingestBankReceipt,
  isDeviceOnline,
  listBankIntents,
  listBankReceipts,
  listGatewayDevices,
  MerchantPlanChannels,
  syncMerchantDevicesChannels,
  updateBankReceipt,
  updateGatewayDevice,
  updateShadowPayAppConfig,
} from '@/lib/shadowPayStore';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, message: 'Admin authorization required.' }, { status: 403 });
    }

    const masterMerchant = await ensureShadowMasterMerchant();
    const [{ merchants }, devices, bankReceipts, bankIntents, ezcashReceipts, appConfig, debugLogs] = await Promise.all([
      listEzCashMerchants(),
      listGatewayDevices(),
      listBankReceipts(undefined, 250),
      listBankIntents(undefined, 150),
      listEzCashReceipts(undefined, 150),
      getShadowPayAppConfig(),
      getGatewayDebugLogs(),
    ]);

    const merchantMap = new Map(merchants.map((m) => [m.id, m]));
    if (!merchantMap.has(masterMerchant.id)) {
      merchantMap.set(masterMerchant.id, masterMerchant);
    }

    const enrichedDevices = devices.map((d) => {
      const m = merchantMap.get(d.merchant_id);
      return {
        ...d,
        device_secret: undefined, // Never expose HMAC secret to browser
        device_token_hash: undefined,
        online: isDeviceOnline(d),
        merchant_name: m?.name || 'Unknown Merchant',
        merchant_plan: m?.plan_channels || 'both',
        is_master: isShadowMasterMerchant(d.merchant_id),
      };
    });

    const onlineCount = enrichedDevices.filter((d) => d.online && !d.is_revoked).length;
    const totalBankUnclaimed = bankReceipts.filter((r) => r.status === 'unclaimed').length;
    const totalBankClaimedLkr = bankReceipts
      .filter((r) => r.status === 'claimed')
      .reduce((s, r) => s + Number(r.amount || 0), 0);

    return NextResponse.json(
      {
        success: true,
        siteEzCashNumber: SITE_EZCASH_NUMBER,
        masterMerchantId: masterMerchant.id,
        merchants: [masterMerchant, ...merchants.filter((m) => m.id !== masterMerchant.id)],
        devices: enrichedDevices,
        bankReceipts: bankReceipts.map((r) => ({
          ...r,
          merchant_name: merchantMap.get(r.merchant_id)?.name || 'Unknown',
        })),
        bankIntents: bankIntents.map((i) => ({
          ...i,
          merchant_name: merchantMap.get(i.merchant_id)?.name || 'Unknown',
        })),
        ezcashReceipts: ezcashReceipts.map((r) => ({
          ...r,
          merchant_name: merchantMap.get(r.merchant_id)?.name || 'Unknown',
        })),
        appConfig,
        debugLogs,
        stats: {
          totalDevices: enrichedDevices.length,
          onlineDevices: onlineCount,
          revokedDevices: enrichedDevices.filter((d) => d.is_revoked).length,
          totalBankReceipts: bankReceipts.length,
          unclaimedBankReceipts: totalBankUnclaimed,
          claimedBankLkr: totalBankClaimedLkr,
          activePendingIntents: bankIntents.filter(
            (i) => i.status === 'pending' && new Date(i.expires_at).getTime() > Date.now()
          ).length,
          enabledBankRules: appConfig.bankRules.filter((r) => r.enabled).length,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    console.error('[Admin ShadowPay GET Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to load ShadowPay Hub.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, message: 'Admin authorization required.' }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const action = String(body.action || '').trim();

    if (action === 'revoke_device') {
      const deviceId = String(body.deviceId || '').trim();
      const updated = await updateGatewayDevice(deviceId, { is_revoked: true });
      return NextResponse.json({
        success: Boolean(updated),
        message: updated ? 'Device revoked immediately.' : 'Device not found.',
      });
    }

    if (action === 'restore_device') {
      const deviceId = String(body.deviceId || '').trim();
      const updated = await updateGatewayDevice(deviceId, { is_revoked: false });
      return NextResponse.json({
        success: Boolean(updated),
        message: updated ? 'Device access restored.' : 'Device not found.',
      });
    }

    if (action === 'delete_device') {
      const deviceId = String(body.deviceId || '').trim();
      const ok = await deleteGatewayDevice(deviceId);
      return NextResponse.json({
        success: ok,
        message: ok ? 'Device permanently deleted.' : 'Device not found or already deleted.',
      });
    }

    if (action === 'update_merchant_plan') {
      const merchantId = String(body.merchantId || '').trim();
      const planChannels = body.planChannels as MerchantPlanChannels;
      if (!['ezcash_only', 'bank_only', 'both'].includes(planChannels)) {
        return NextResponse.json({ success: false, message: 'Invalid plan_channels value.' }, { status: 400 });
      }
      const patch: any = { plan_channels: planChannels };
      if (body.sourceMode === 'shared_site_feed' || body.sourceMode === 'sms_forwarder') {
        patch.source_mode = body.sourceMode;
      }
      const updated = await updateEzCashMerchant(merchantId, patch);
      if (updated) {
        const { allowDeviceEzCash, allowDeviceBank } = getDeviceAllowedChannels(updated);
        await syncMerchantDevicesChannels(updated.id, allowDeviceEzCash, allowDeviceBank);
      }
      return NextResponse.json({
        success: Boolean(updated),
        message: updated ? `Updated "${updated.name}" to ${planChannels} & synced paired device(s).` : 'Merchant not found.',
        merchant: updated,
      });
    }

    if (action === 'update_app_config') {
      const updates: any = {};
      if (typeof body.apkDownloadUrl === 'string') updates.apkDownloadUrl = body.apkDownloadUrl.trim();
      if (typeof body.latestAppVersion === 'string' && body.latestAppVersion.trim()) {
        updates.latestAppVersion = body.latestAppVersion.trim().slice(0, 30);
      }
      if (typeof body.releaseNotes === 'string') updates.releaseNotes = body.releaseNotes.trim().slice(0, 500);
      if (typeof body.useUcBotFallback === 'boolean') updates.useUcBotFallback = body.useUcBotFallback;
      if (typeof body.lowBatteryAlertPercent === 'number' && Number.isFinite(body.lowBatteryAlertPercent)) {
        updates.lowBatteryAlertPercent = Math.max(5, Math.min(50, Math.round(body.lowBatteryAlertPercent)));
      }
      if (Array.isArray(body.bankRules)) {
        updates.bankRules = body.bankRules
          .filter((r: any) => r && r.code && r.name && Array.isArray(r.senderIds))
          .map((r: any) => ({
            code: String(r.code).trim().toUpperCase().slice(0, 24),
            name: String(r.name).trim().slice(0, 80),
            senderIds: r.senderIds.map((s: any) => String(s).trim().toLowerCase()).filter(Boolean),
            enabled: Boolean(r.enabled),
          })) as BankParserRule[];
      }
      if (body.resetDefaultRules === true) {
        updates.bankRules = DEFAULT_SRI_LANKA_BANK_RULES;
      }
      const config = await updateShadowPayAppConfig(updates);
      return NextResponse.json({
        success: true,
        message: 'ShadowPay configuration & remote bank rules saved!',
        appConfig: config,
      });
    }

    if (action === 'test_parser') {
      const smsSender = String(body.smsSender || '').trim();
      const rawMessage = String(body.rawMessage || '').trim();
      const sourceChannel = body.sourceChannel === 'notification' ? 'notification' : 'sms';
      const allowAnySender = Boolean(body.allowAnySender);
      const appConfig = await getShadowPayAppConfig();

      const parsed = parseGatewayAlert(rawMessage, smsSender, {
        rules: appConfig.bankRules,
        sourceChannel,
        allowAnySender,
      });

      return NextResponse.json({ success: true, parsed });
    }

    if (action === 'manual_add_receipt') {
      const merchantId = String(body.merchantId || '').trim();
      const kind = body.kind === 'bank' ? 'bank' : 'ezcash';
      const merchant = await getMerchantById(merchantId);
      if (!merchant) {
        return NextResponse.json({ success: false, message: 'Select a valid merchant/client.' }, { status: 404 });
      }
      const amount = Number(body.amount || 0);
      if (!Number.isFinite(amount) || amount <= 0) {
        return NextResponse.json({ success: false, message: 'Enter a valid positive LKR amount.' }, { status: 400 });
      }

      if (kind === 'ezcash') {
        const trxId = String(body.trxId || '').trim();
        if (!trxId || trxId.length < 4) {
          return NextResponse.json({ success: false, message: 'Enter a valid eZ Cash RN / Transaction ID.' }, { status: 400 });
        }
        const res = await ingestEzCashReceipt({
          merchant,
          trxId,
          amount,
          senderPhone: body.senderPhone ? String(body.senderPhone).trim() : null,
          smsSender: 'Admin Manual Entry',
          rawMessage: `Manual eZ Cash entry by ${admin.email}: LKR ${amount.toFixed(2)} RN ${trxId}`,
          receivedAtIso: new Date().toISOString(),
        });
        return NextResponse.json({
          success: true,
          message: res.duplicate
            ? `RN ${res.receipt.trx_id} already exists for "${merchant.name}".`
            : `Added eZ Cash RN ${res.receipt.trx_id} (LKR ${amount.toFixed(2)}) for "${merchant.name}".`,
          receipt: res.receipt,
        });
      }

      // Bank manual credit entry
      const bankCode = String(body.bankCode || 'BOC').trim().toUpperCase();
      const bankName = String(body.bankName || bankCode).trim();
      const referenceCode = body.referenceCode ? String(body.referenceCode).trim().toUpperCase() : null;
      const bankTxRef = body.bankTxRef ? String(body.bankTxRef).trim() : null;
      const dedupeHash = crypto
        .createHash('sha256')
        .update(`MANUAL:${merchant.id}:${bankCode}:${amount.toFixed(2)}:${referenceCode || ''}:${bankTxRef || Date.now()}`)
        .digest('hex')
        .slice(0, 32);

      const res = await ingestBankReceipt({
        merchantId: merchant.id,
        deviceId: null,
        dedupeHash,
        bankCode,
        bankName,
        amount,
        referenceCode,
        bankTxRef,
        accountLast4: body.accountLast4 ? String(body.accountLast4).trim() : null,
        senderName: body.senderName ? String(body.senderName).trim() : null,
        smsSender: 'Admin Manual Entry',
        sourceChannel: 'manual',
        sanitizedMessage: `Manual bank credit by ${admin.email}: ${bankName} LKR ${amount.toFixed(2)}${referenceCode ? ` Ref ${referenceCode}` : ''}`,
        receivedAtIso: new Date().toISOString(),
      });

      return NextResponse.json({
        success: true,
        message: `Added ${bankName} credit LKR ${amount.toFixed(2)} for "${merchant.name}"${res.autoMatchedIntent ? ` (Auto-matched intent ${res.autoMatchedIntent.reference_code}!)` : ''}.`,
        receipt: res.receipt,
      });
    }

    if (action === 'update_bank_receipt_status') {
      const receiptId = String(body.receiptId || '').trim();
      const status = body.status === 'unclaimed' ? 'unclaimed' : 'revoked';
      const patch =
        status === 'unclaimed'
          ? { status: 'unclaimed' as const, claimed_at: null, claimed_by_ref: null }
          : { status: 'revoked' as const };
      const updated = await updateBankReceipt(receiptId, patch);
      return NextResponse.json({
        success: Boolean(updated),
        message: updated ? `Bank receipt marked ${status}.` : 'Receipt not found.',
      });
    }

    if (action === 'create_test_intent') {
      const merchantId = String(body.merchantId || '').trim();
      const amount = Number(body.amount || 0);
      if (!merchantId || !Number.isFinite(amount) || amount < 10) {
        return NextResponse.json({ success: false, message: 'Select merchant and valid LKR amount.' }, { status: 400 });
      }
      const intent = await createBankPaymentIntent({
        merchantId,
        baseAmountLkr: amount,
        bankHint: body.bankHint ? String(body.bankHint) : null,
        externalRef: body.externalRef ? String(body.externalRef) : `admin_${admin.email}`,
      });
      return NextResponse.json({
        success: true,
        message: `Created intent ${intent.reference_code} — Exact transfer: LKR ${intent.expected_amount_lkr.toFixed(2)}`,
        intent,
      });
    }

    return NextResponse.json({ success: false, message: `Unknown action: ${action}` }, { status: 400 });
  } catch (err: any) {
    console.error('[Admin ShadowPay POST Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Admin ShadowPay action failed.' },
      { status: 500 }
    );
  }
}
