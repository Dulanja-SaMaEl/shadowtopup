import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { requireAdmin } from '@/lib/authGuard';
import {
  createEzCashMerchant,
  deleteEzCashMerchant,
  EzCashSourceMode,
  generateMerchantApiKey,
  generateMerchantIngestToken,
  getDeviceAllowedChannels,
  getMerchantById,
  ingestEzCashReceipt,
  isMerchantExpired,
  listEzCashMerchants,
  listEzCashReceipts,
  SITE_EZCASH_NUMBER,
  updateEzCashMerchant,
  updateEzCashReceiptStatus,
  verifyAndClaimEzCashReceipt,
} from '@/lib/ezcashPartnerStore';
import { syncMerchantDevicesChannels } from '@/lib/shadowPayStore';
import { parseDialogEzCashSms } from '@/lib/ezcashSmsParser';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, message: 'Admin authorization required.' }, { status: 403 });
    }

    const [{ merchants, storageMode }, receipts] = await Promise.all([
      listEzCashMerchants(),
      listEzCashReceipts(undefined, 250),
    ]);

    // Load registered site users for assigning read-only Portal Access
    let siteUsers: { id: string; name: string; email: string; role: string }[] = [];
    try {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (supabaseUrl && supabaseKey) {
        const sb = createAdminClient(supabaseUrl, supabaseKey);
        const { data: profs } = await sb
          .from('profiles')
          .select('id, name, email, role')
          .order('email', { ascending: true })
          .limit(500);
        if (profs) {
          siteUsers = profs
            .filter((p: any) => p.email)
            .map((p: any) => ({
              id: String(p.id),
              name: String(p.name || p.email).trim(),
              email: String(p.email).trim().toLowerCase(),
              role: String(p.role || 'normal'),
            }));
        }
      }
    } catch {}

    const activeMerchants = merchants.filter((m) => m.is_active && !isMerchantExpired(m));
    const monthlyRecurringLkr = activeMerchants.reduce((sum, m) => sum + Number(m.monthly_fee_lkr || 0), 0);
    const totalIngested = merchants.reduce((sum, m) => sum + Number(m.total_ingested || 0), 0);
    const totalVerified = merchants.reduce((sum, m) => sum + Number(m.total_verified || 0), 0);

    return NextResponse.json(
      {
        success: true,
        storageMode,
        siteEzCashNumber: SITE_EZCASH_NUMBER,
        merchants,
        receipts,
        siteUsers,
        stats: {
          totalMerchants: merchants.length,
          activeMerchants: activeMerchants.length,
          monthlyRecurringLkr,
          totalIngested,
          totalVerified,
          unclaimedReceipts: receipts.filter((r) => r.status === 'unclaimed').length,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    console.error('[Admin EzCash API GET Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to load eZ Cash Partner API data' },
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

    if (action === 'create_merchant') {
      const name = String(body.name || '').trim();
      if (!name) {
        return NextResponse.json({ success: false, message: 'Client / Bot name is required.' }, { status: 400 });
      }
      const durationDays = Number(body.durationDays ?? 30);
      const expiresAt =
        durationDays > 0
          ? new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString()
          : null;

      const sourceMode: EzCashSourceMode =
        body.sourceMode === 'sms_forwarder' ? 'sms_forwarder' : 'shared_site_feed';
      const planChannels =
        body.planChannels === 'ezcash_only' || body.planChannels === 'bank_only' || body.planChannels === 'both'
          ? body.planChannels
          : 'both';

      const merchant = await createEzCashMerchant({
        name,
        ownerContact: body.ownerContact || null,
        ezcashNumber: sourceMode === 'shared_site_feed' ? SITE_EZCASH_NUMBER : body.ezcashNumber || null,
        sourceMode,
        planChannels,
        monthlyFeeLkr: Number(body.monthlyFeeLkr ?? 2500),
        expiresAt,
        allowAnySender: Boolean(body.allowAnySender),
        assignedUserId: body.assignedUserId || null,
        assignedUserEmail: body.assignedUserEmail || null,
        notes: body.notes || null,
      });

      return NextResponse.json({
        success: true,
        message: `Created eZ Cash API client "${merchant.name}".`,
        merchant,
      });
    }

    if (action === 'toggle_merchant') {
      const id = String(body.merchantId || '').trim();
      const merchant = await getMerchantById(id);
      if (!merchant) {
        return NextResponse.json({ success: false, message: 'Merchant not found.' }, { status: 404 });
      }
      const updated = await updateEzCashMerchant(id, { is_active: !merchant.is_active });
      return NextResponse.json({
        success: true,
        message: updated?.is_active ? 'Client API activated.' : 'Client API suspended.',
        merchant: updated,
      });
    }

    if (action === 'renew_merchant') {
      const id = String(body.merchantId || '').trim();
      const days = Math.max(1, Math.min(365, Math.floor(Number(body.days) || 30)));
      const merchant = await getMerchantById(id);
      if (!merchant) {
        return NextResponse.json({ success: false, message: 'Merchant not found.' }, { status: 404 });
      }
      const baseTime =
        merchant.expires_at && new Date(merchant.expires_at).getTime() > Date.now()
          ? new Date(merchant.expires_at).getTime()
          : Date.now();
      const nextExpiry = new Date(baseTime + days * 24 * 60 * 60 * 1000).toISOString();
      const updated = await updateEzCashMerchant(id, { is_active: true, expires_at: nextExpiry });
      return NextResponse.json({
        success: true,
        message: `Extended subscription by +${days} days.`,
        merchant: updated,
      });
    }

    if (action === 'update_merchant') {
      const id = String(body.merchantId || '').trim();
      const merchant = await getMerchantById(id);
      if (!merchant) {
        return NextResponse.json({ success: false, message: 'Merchant not found.' }, { status: 404 });
      }
      const patch: any = {};
      if (typeof body.name === 'string' && body.name.trim()) patch.name = body.name.trim().slice(0, 100);
      if (body.ownerContact !== undefined) patch.owner_contact = body.ownerContact ? String(body.ownerContact).trim().slice(0, 120) : null;
      if (body.ezcashNumber !== undefined) patch.ezcash_number = body.ezcashNumber ? String(body.ezcashNumber).trim().slice(0, 24) : null;
      if (body.monthlyFeeLkr !== undefined) patch.monthly_fee_lkr = Math.max(0, Number(body.monthlyFeeLkr) || 0);
      if (body.sourceMode === 'shared_site_feed' || body.sourceMode === 'sms_forwarder') {
        patch.source_mode = body.sourceMode;
        if (body.sourceMode === 'shared_site_feed') {
          patch.ezcash_number = SITE_EZCASH_NUMBER;
        }
      }
      if (body.planChannels === 'ezcash_only' || body.planChannels === 'bank_only' || body.planChannels === 'both') {
        patch.plan_channels = body.planChannels;
      }
      if (typeof body.allowAnySender === 'boolean') patch.allow_any_sender = body.allowAnySender;
      if (typeof body.allowManualVerify === 'boolean') patch.allow_manual_verify = body.allowManualVerify;
      if (body.assignedUserId !== undefined) patch.assigned_user_id = body.assignedUserId ? String(body.assignedUserId).trim() : null;
      if (body.assignedUserEmail !== undefined) patch.assigned_user_email = body.assignedUserEmail ? String(body.assignedUserEmail).trim().toLowerCase() : null;
      if (body.notes !== undefined) patch.notes = body.notes ? String(body.notes).trim().slice(0, 300) : null;

      const updated = await updateEzCashMerchant(id, patch);
      if (updated && (patch.plan_channels || patch.source_mode)) {
        const { allowDeviceEzCash, allowDeviceBank } = getDeviceAllowedChannels(updated);
        await syncMerchantDevicesChannels(updated.id, allowDeviceEzCash, allowDeviceBank);
      }
      return NextResponse.json({ success: true, message: 'Client updated.', merchant: updated });
    }

    if (action === 'toggle_manual_verify') {
      const id = String(body.merchantId || '').trim();
      const merchant = await getMerchantById(id);
      if (!merchant) {
        return NextResponse.json({ success: false, message: 'Merchant not found.' }, { status: 404 });
      }
      const nextVal = !(merchant.allow_manual_verify !== false);
      const updated = await updateEzCashMerchant(id, { allow_manual_verify: nextVal });
      return NextResponse.json({
        success: true,
        message: nextVal
          ? `Manual portal verification ENABLED for "${merchant.name}".`
          : `Manual portal verification DISABLED (strictly read-only) for "${merchant.name}".`,
        merchant: updated,
      });
    }

    if (action === 'assign_user') {
      const id = String(body.merchantId || '').trim();
      const merchant = await getMerchantById(id);
      if (!merchant) {
        return NextResponse.json({ success: false, message: 'Merchant not found.' }, { status: 404 });
      }
      const assignedUserId = body.assignedUserId ? String(body.assignedUserId).trim() : null;
      const assignedUserEmail = body.assignedUserEmail
        ? String(body.assignedUserEmail).trim().toLowerCase()
        : null;

      const updated = await updateEzCashMerchant(id, {
        assigned_user_id: assignedUserId,
        assigned_user_email: assignedUserEmail,
      });
      return NextResponse.json({
        success: true,
        message: assignedUserEmail
          ? `Assigned "${assignedUserEmail}" to "${merchant.name}" read-only portal.`
          : `Removed portal user assignment from "${merchant.name}".`,
        merchant: updated,
      });
    }

    if (action === 'rotate_keys') {
      const id = String(body.merchantId || '').trim();
      const target = String(body.target || 'both'); // 'api_key' | 'ingest_token' | 'both'
      const merchant = await getMerchantById(id);
      if (!merchant) {
        return NextResponse.json({ success: false, message: 'Merchant not found.' }, { status: 404 });
      }
      const patch: any = {};
      if (target === 'api_key' || target === 'both') patch.api_key = generateMerchantApiKey();
      if (target === 'ingest_token' || target === 'both') patch.ingest_token = generateMerchantIngestToken();
      const updated = await updateEzCashMerchant(id, patch);
      return NextResponse.json({
        success: true,
        message: 'Credentials rotated. Share the new key/URL with the client.',
        merchant: updated,
      });
    }

    if (action === 'delete_merchant') {
      const id = String(body.merchantId || '').trim();
      const ok = await deleteEzCashMerchant(id);
      return NextResponse.json({ success: ok, message: ok ? 'Client deleted.' : 'Failed to delete client.' });
    }

    if (action === 'simulate_sms') {
      const id = String(body.merchantId || '').trim();
      const merchant = await getMerchantById(id);
      if (!merchant) {
        return NextResponse.json({ success: false, message: 'Select a valid API client first.' }, { status: 404 });
      }
      const smsSender = String(body.smsSender || 'eZCash').trim();
      const rawMessage = String(body.rawMessage || '').trim();
      const parsed = parseDialogEzCashSms(rawMessage, smsSender, {
        allowAnySender: merchant.allow_any_sender,
      });

      if (!parsed.valid || !parsed.trxId || !parsed.amount) {
        return NextResponse.json(
          {
            success: false,
            message: parsed.ignoredReason || 'SMS did not parse as a valid incoming eZ Cash payment.',
            parsed,
          },
          { status: 400 }
        );
      }

      const res = await ingestEzCashReceipt({
        merchant,
        trxId: parsed.trxId,
        amount: parsed.amount,
        senderPhone: parsed.senderPhone || null,
        smsSender,
        rawMessage,
        receivedAtIso: new Date().toISOString(),
      });

      return NextResponse.json({
        success: true,
        message: res.duplicate
          ? `Duplicate RN ${res.receipt.trx_id} ignored (already stored).`
          : `Parsed & stored RN ${res.receipt.trx_id} for LKR ${res.receipt.amount.toFixed(2)}!`,
        receipt: res.receipt,
      });
    }

    if (action === 'test_verify') {
      const id = String(body.merchantId || '').trim();
      const merchant = await getMerchantById(id);
      if (!merchant) {
        return NextResponse.json({ success: false, message: 'Select a valid API client first.' }, { status: 404 });
      }
      const trxId = String(body.trxId || '').trim();
      const expectedAmount =
        body.expectedAmount !== undefined && body.expectedAmount !== '' ? Number(body.expectedAmount) : null;
      const dryRun = Boolean(body.dryRun);

      const res = await verifyAndClaimEzCashReceipt({
        merchant,
        trxId,
        expectedAmount,
        reference: body.reference || `admin_test_${admin.email}`,
        dryRun,
      });

      return NextResponse.json(res, { status: 200 });
    }

    if (action === 'update_receipt_status') {
      const receiptId = String(body.receiptId || '').trim();
      const status = body.status === 'unclaimed' ? 'unclaimed' : 'revoked';
      const ok = await updateEzCashReceiptStatus(receiptId, status);
      return NextResponse.json({
        success: ok,
        message: ok ? `Receipt marked ${status}.` : 'Failed to update receipt.',
      });
    }

    return NextResponse.json({ success: false, message: `Unknown action: ${action}` }, { status: 400 });
  } catch (err: any) {
    console.error('[Admin EzCash API POST Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Admin eZ Cash API action failed' },
      { status: 500 }
    );
  }
}
