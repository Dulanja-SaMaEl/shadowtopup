import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/authGuard';
import {
  getGloryAccountMe,
  getGloryNotifications,
  getGloryPricing,
  getGloryTransactions,
  isSafeHttpsApiBaseUrl,
  isValidClanId,
  listMyGloryGroups,
  performGloryGroupAction,
} from '@/lib/ffGloryService';
import {
  acquireGloryLaunchLock,
  computeGloryMetrics,
  createGloryOrderRecord,
  executeGloryOrderLaunch,
  getFFGloryConfig,
  getGloryCredentialsFromConfig,
  getGloryOrderById,
  GloryCreditTier,
  GloryPackageConfig,
  GloryRegionConfig,
  listGloryOrders,
  maskSecret,
  pollRunningGloryOrders,
  refundGloryOrderToWallet,
  releaseGloryLaunchLock,
  updateFFGloryConfig,
  updateGloryOrderRecord,
} from '@/lib/ffGloryStore';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, message: 'Admin authorization required.' }, { status: 403 });
    }

    const config = await getFFGloryConfig();
    const creds = getGloryCredentialsFromConfig(config);
    const hasCredentials = Boolean(creds.apiKey && creds.masterKey);

    const [orders, accountMe, liveGroupsRes] = await Promise.all([
      listGloryOrders(),
      hasCredentials ? getGloryAccountMe(creds) : Promise.resolve({
        success: false,
        error: 'Configure FFGlory Account API Key and x-api-key Master Key in Settings.',
        basic_credits: 0,
        premium_credits: 0,
      }),
      hasCredentials ? listMyGloryGroups(creds) : Promise.resolve({ success: false, groups: [], error: '' }),
    ]);

    const metrics = computeGloryMetrics(orders, config.usdToLkrRate);

    // Mask raw secrets before returning to Admin client
    const safeConfig = {
      ...config,
      apiKey: '',
      masterKey: '',
      hasApiKey: Boolean(creds.apiKey),
      hasMasterKey: Boolean(creds.masterKey),
      apiKeyPreview: maskSecret(creds.apiKey),
      masterKeyPreview: maskSecret(creds.masterKey),
    };

    return NextResponse.json({
      success: true,
      config: safeConfig,
      accountMe,
      liveGroups: liveGroupsRes.groups,
      liveGroupsError: liveGroupsRes.error || null,
      orders,
      metrics,
    });
  } catch (err: any) {
    console.error('[Admin FFGlory GET Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to load FF Glory admin hub.' },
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
    const config = await getFFGloryConfig();
    const creds = getGloryCredentialsFromConfig(config);

    // -------------------------------------------------------------------------
    // 1. UPDATE CONFIG (Visibility, API Keys, Pricing, Regions, Payment Methods)
    // -------------------------------------------------------------------------
    if (action === 'update_config') {
      const updates: any = {};
      if (typeof body.customerEnabled === 'boolean') updates.customerEnabled = body.customerEnabled;
      if (typeof body.comingSoonTitle === 'string') {
        updates.comingSoonTitle = body.comingSoonTitle.trim().slice(0, 120);
      }
      if (typeof body.comingSoonMessage === 'string') {
        updates.comingSoonMessage = body.comingSoonMessage.trim().slice(0, 320);
      }
      if (typeof body.apiBaseUrl === 'string' && body.apiBaseUrl.trim()) {
        if (!isSafeHttpsApiBaseUrl(body.apiBaseUrl)) {
          return NextResponse.json(
            { success: false, message: 'API Base URL must be a valid public HTTPS domain.' },
            { status: 400 }
          );
        }
        updates.apiBaseUrl = body.apiBaseUrl.trim().replace(/\/$/, '');
      }
      if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
        updates.apiKey = body.apiKey.trim();
      }
      if (typeof body.masterKey === 'string' && body.masterKey.trim()) {
        updates.masterKey = body.masterKey.trim();
      }
      if (typeof body.disclaimerText === 'string' && body.disclaimerText.trim()) {
        updates.disclaimerText = body.disclaimerText.trim().slice(0, 500);
      }
      if (body.usdToLkrRate !== undefined) {
        const rate = Number(body.usdToLkrRate);
        if (Number.isFinite(rate) && rate > 0) updates.usdToLkrRate = rate;
      }
      if (body.basicCreditCostUsd !== undefined) {
        const c = Number(body.basicCreditCostUsd);
        if (Number.isFinite(c) && c >= 0) updates.basicCreditCostUsd = c;
      }
      if (body.premiumCreditCostUsd !== undefined) {
        const c = Number(body.premiumCreditCostUsd);
        if (Number.isFinite(c) && c >= 0) updates.premiumCreditCostUsd = c;
      }
      if (body.paymentMethods && typeof body.paymentMethods === 'object') {
        updates.paymentMethods = {
          shadow_wallet: Boolean(body.paymentMethods.shadow_wallet),
          ez_cash: Boolean(body.paymentMethods.ez_cash),
          bank_transfer: Boolean(body.paymentMethods.bank_transfer),
          dialog_pay: Boolean(body.paymentMethods.dialog_pay),
        };
      }
      if (Array.isArray(body.regions) && body.regions.length > 0) {
        const sanitizedRegions: GloryRegionConfig[] = body.regions.map((r: any) => ({
          code: String(r.code || '').trim().toLowerCase().slice(0, 12),
          label: String(r.label || '').trim().slice(0, 50),
          tier: (r.tier === 'premium' ? 'premium' : 'basic') as GloryCreditTier,
          enabled: Boolean(r.enabled),
        }));
        updates.regions = sanitizedRegions.filter((r) => r.code);
      }
      if (Array.isArray(body.packages) && body.packages.length > 0) {
        const sanitizedPackages: GloryPackageConfig[] = body.packages.map((p: any) => ({
          key: String(p.key || '').trim().slice(0, 40),
          name: String(p.name || '').trim().slice(0, 80),
          subtitle: String(p.subtitle || '').trim().slice(0, 160),
          targetGlory: Math.max(0, Math.floor(Number(p.targetGlory) || 0)),
          creditTier: (p.creditTier === 'premium' ? 'premium' : 'basic') as GloryCreditTier,
          normalPrice: Math.max(1, Number(p.normalPrice) || 1),
          silverPrice: Math.max(1, Number(p.silverPrice) || 1),
          goldPrice: Math.max(1, Number(p.goldPrice) || 1),
          badge: p.badge ? String(p.badge).trim().slice(0, 30) : undefined,
          isActive: Boolean(p.isActive),
        }));
        updates.packages = sanitizedPackages.filter((p) => p.key && p.name);
      }

      const saved = await updateFFGloryConfig(updates);
      const nextCreds = getGloryCredentialsFromConfig(saved);
      return NextResponse.json({
        success: true,
        config: {
          ...saved,
          apiKey: '',
          masterKey: '',
          hasApiKey: Boolean(nextCreds.apiKey),
          hasMasterKey: Boolean(nextCreds.masterKey),
          apiKeyPreview: maskSecret(nextCreds.apiKey),
          masterKeyPreview: maskSecret(nextCreds.masterKey),
        },
      });
    }

    // -------------------------------------------------------------------------
    // 2. MANUAL ADMIN LAUNCH (Test or direct WhatsApp sale)
    // -------------------------------------------------------------------------
    if (action === 'manual_launch') {
      const clanId = String(body.clanId || '').trim();
      const region = String(body.region || 'sg').trim().toLowerCase();
      const targetGlory = Math.max(0, Math.floor(Number(body.targetGlory) || 0));
      const amountLkr = Math.max(0, Number(body.amountLkr) || 0);
      const customerLabel = String(body.customerName || 'Admin Direct Launch').trim().slice(0, 80);

      if (!isValidClanId(clanId)) {
        return NextResponse.json(
          { success: false, message: 'Guild / Clan ID must be 5–15 numeric digits.' },
          { status: 400 }
        );
      }

      const regionObj = config.regions.find((r) => r.code.toLowerCase() === region);
      const tier: GloryCreditTier = regionObj?.tier || 'basic';

      const order = await createGloryOrderRecord({
        user_id: admin.id,
        customer_name: customerLabel,
        customer_email: admin.email,
        clan_id: clanId,
        region,
        package_key: targetGlory > 0 ? `custom_${targetGlory}` : 'manual_session',
        package_name:
          targetGlory > 0
            ? `${targetGlory.toLocaleString()} Guild Glory (${region.toUpperCase()})`
            : `Full Glory Bot Session (${region.toUpperCase()})`,
        credit_tier: tier,
        target_glory: targetGlory,
        start_glory: 0,
        current_glory: 0,
        ffglory_group_id: null,
        bot_count: 0,
        uptime: null,
        amount_lkr: amountLkr,
        subtotal_lkr: amountLkr,
        gateway_fee_lkr: 0,
        provider_cost_usd: 0,
        payment_method: 'admin_manual',
        payment_tx_id: null,
        receipt_url: null,
        status: 'pending',
        auto_stop_enabled: targetGlory > 0,
        last_polled_at: null,
        admin_note: `Manual launch by ${admin.email}${amountLkr > 0 ? ` (Collected LKR ${amountLkr})` : ' (Internal/Test)'}`,
        error_message: null,
        provider_response: null,
        completed_at: null,
      });

      const { order: finalOrder, launch } = await executeGloryOrderLaunch(order, config);
      return NextResponse.json(
        { success: launch.launched, message: launch.message, order: finalOrder, launch },
        { status: launch.launched ? 200 : 400 }
      );
    }

    // -------------------------------------------------------------------------
    // 3. LIVE GROUP ACTIONS (get-glory | stop | restart | delete)
    // -------------------------------------------------------------------------
    if (action === 'group_action') {
      const groupId = String(body.groupId || '').trim();
      const groupAction = String(body.groupAction || '').trim();
      const orderId = body.orderId ? String(body.orderId).trim() : null;

      if (!groupId || !['get-glory', 'stop', 'restart', 'delete'].includes(groupAction)) {
        return NextResponse.json({ success: false, message: 'Invalid groupId or action.' }, { status: 400 });
      }

      const res = await performGloryGroupAction(groupId, groupAction as any, creds);
      if (orderId && res.success) {
        const nowIso = new Date().toISOString();
        if (groupAction === 'get-glory' && res.gloryPoints !== undefined) {
          await updateGloryOrderRecord(orderId, {
            current_glory: res.gloryPoints,
            last_polled_at: nowIso,
            provider_response: res.raw ?? null,
          });
        } else if (groupAction === 'stop' || groupAction === 'delete') {
          await updateGloryOrderRecord(orderId, {
            status: 'stopped',
            completed_at: nowIso,
            last_polled_at: nowIso,
          });
        } else if (groupAction === 'restart') {
          await updateGloryOrderRecord(orderId, {
            status: 'running',
            last_polled_at: nowIso,
          });
        }
      }

      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    // -------------------------------------------------------------------------
    // 4. POLL ALL RUNNING ORDERS NOW
    // -------------------------------------------------------------------------
    if (action === 'poll_all') {
      const summary = await pollRunningGloryOrders(config);
      return NextResponse.json({
        success: true,
        message: `Polled ${summary.polled} running group(s): ${summary.completed} completed & auto-stopped, ${summary.errors} error(s).`,
        ...summary,
      });
    }

    // -------------------------------------------------------------------------
    // 5. PROVIDER TELEMETRY (Notifications, Pricing, Transactions)
    // -------------------------------------------------------------------------
    if (action === 'fetch_notifications') {
      const res = await getGloryNotifications(creds);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }
    if (action === 'fetch_pricing') {
      const res = await getGloryPricing(creds);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }
    if (action === 'fetch_transactions') {
      const res = await getGloryTransactions(creds);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    // -------------------------------------------------------------------------
    // 6. ORDER APPROVAL / REJECTION / REFUND
    // -------------------------------------------------------------------------
    if (action === 'approve_order') {
      const orderId = String(body.orderId || '').trim();
      const order = await getGloryOrderById(orderId);
      if (!order) return NextResponse.json({ success: false, message: 'Order not found.' }, { status: 404 });

      const locked = await acquireGloryLaunchLock(order.id);
      if (!locked) {
        return NextResponse.json({ success: false, message: 'Order is already running or processed.' }, { status: 409 });
      }
      try {
        const { order: finalOrder, launch } = await executeGloryOrderLaunch(order, config);
        return NextResponse.json(
          { success: launch.launched, message: launch.message, order: finalOrder },
          { status: launch.launched ? 200 : 400 }
        );
      } finally {
        releaseGloryLaunchLock(order.id);
      }
    }

    if (action === 'reject_order') {
      const orderId = String(body.orderId || '').trim();
      const reason = String(body.reason || 'Rejected by admin').trim().slice(0, 200);
      const order = await getGloryOrderById(orderId);
      if (!order) return NextResponse.json({ success: false, message: 'Order not found.' }, { status: 404 });
      const updated = await updateGloryOrderRecord(order.id, {
        status: 'rejected',
        admin_note: `${order.admin_note ? `${order.admin_note} | ` : ''}Rejected by ${admin.email}: ${reason}`,
      });
      return NextResponse.json({ success: true, order: updated, message: 'Order rejected.' });
    }

    if (action === 'refund_order') {
      const orderId = String(body.orderId || '').trim();
      const order = await getGloryOrderById(orderId);
      if (!order) return NextResponse.json({ success: false, message: 'Order not found.' }, { status: 404 });
      if (order.status === 'refunded') {
        return NextResponse.json({ success: false, message: 'Order already refunded.' }, { status: 400 });
      }
      if (!order.user_id || Number(order.amount_lkr) <= 0) {
        return NextResponse.json(
          { success: false, message: 'Cannot refund order without a customer wallet and positive amount.' },
          { status: 400 }
        );
      }

      // Stop running bot group if still active
      if (order.status === 'running' && order.ffglory_group_id) {
        await performGloryGroupAction(order.ffglory_group_id, 'stop', creds).catch(() => null);
      }

      const refRes = await refundGloryOrderToWallet(
        order.user_id,
        Number(order.amount_lkr),
        `Admin Refund: FF Glory Order #${order.id.slice(0, 8).toUpperCase()} (${order.package_name}, Guild ${order.clan_id})`
      );
      if (!refRes.success) {
        return NextResponse.json({ success: false, message: 'Failed to credit Shadow Wallet.' }, { status: 500 });
      }

      const updated = await updateGloryOrderRecord(order.id, {
        status: 'refunded',
        admin_note: `${order.admin_note ? `${order.admin_note} | ` : ''}Refunded LKR ${order.amount_lkr} to Shadow Wallet by ${admin.email}`,
      });
      return NextResponse.json({
        success: true,
        order: updated,
        message: `Refunded LKR ${Number(order.amount_lkr).toLocaleString()} to customer Shadow Wallet.`,
      });
    }

    return NextResponse.json({ success: false, message: `Unknown action: ${action}` }, { status: 400 });
  } catch (err: any) {
    console.error('[Admin FFGlory POST Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Admin FF Glory action failed.' },
      { status: 500 }
    );
  }
}
