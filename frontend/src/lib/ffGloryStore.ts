import crypto from 'crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  FFGloryCredentials,
  GloryLaunchResult,
  launchAutoClanGroup,
  listMyGloryGroups,
  performGloryGroupAction,
} from './ffGloryService';

export type GloryCreditTier = 'basic' | 'premium';
export type GloryOrderStatus =
  | 'pending'
  | 'proof_submitted'
  | 'running'
  | 'completed'
  | 'stopped'
  | 'failed'
  | 'refunded'
  | 'rejected';

export interface GloryRegionConfig {
  code: string; // e.g. 'sg', 'bd', 'ind', 'me'
  label: string;
  tier: GloryCreditTier;
  enabled: boolean;
}

export interface GloryPackageConfig {
  key: string;
  name: string;
  subtitle: string;
  targetGlory: number; // 0 = full bot session without auto-stop target
  creditTier: GloryCreditTier;
  normalPrice: number;
  silverPrice: number;
  goldPrice: number;
  badge?: string;
  isActive: boolean;
}

export interface GloryPaymentMethodsConfig {
  shadow_wallet: boolean;
  ez_cash: boolean;
  bank_transfer: boolean;
  dialog_pay: boolean;
}

export interface FFGloryConfig {
  customerEnabled: boolean; // false = Coming Soon on customer side!
  comingSoonTitle: string;
  comingSoonMessage: string;
  apiBaseUrl: string;
  apiKey: string; // Stored server-side only; masked in Admin UI, stripped from public API
  masterKey: string; // Stored server-side only; masked in Admin UI, stripped from public API
  usdToLkrRate: number;
  basicCreditCostUsd: number;
  premiumCreditCostUsd: number;
  paymentMethods: GloryPaymentMethodsConfig;
  disclaimerText: string;
  regions: GloryRegionConfig[];
  packages: GloryPackageConfig[];
  updatedAt: string;
}

export interface PublicFFGloryConfig {
  customerEnabled: boolean;
  comingSoonTitle: string;
  comingSoonMessage: string;
  paymentMethods: GloryPaymentMethodsConfig;
  disclaimerText: string;
  regions: GloryRegionConfig[];
  packages: GloryPackageConfig[];
}

export interface GloryOrderRecord {
  id: string;
  user_id: string | null;
  customer_name: string | null;
  customer_email: string | null;
  clan_id: string;
  region: string;
  package_key: string;
  package_name: string;
  credit_tier: GloryCreditTier;
  target_glory: number;
  start_glory: number;
  current_glory: number;
  ffglory_group_id: string | null;
  bot_count: number;
  uptime: string | null;
  amount_lkr: number;
  subtotal_lkr: number;
  gateway_fee_lkr: number;
  provider_cost_usd: number;
  payment_method: string;
  payment_tx_id: string | null;
  receipt_url: string | null;
  status: GloryOrderStatus;
  auto_stop_enabled: boolean;
  last_polled_at: string | null;
  admin_note: string | null;
  error_message: string | null;
  provider_response: any;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export const DEFAULT_FF_GLORY_CONFIG: FFGloryConfig = {
  customerEnabled: false,
  comingSoonTitle: 'Free Fire Guild Glory Boost — Coming Soon',
  comingSoonMessage:
    'Automated Free Fire Guild Glory boosting powered by multi-region bot groups with live progress tracking and auto-stop protection is launching shortly on Shadow Store.',
  apiBaseUrl: 'https://ffglory.pro',
  apiKey: '',
  masterKey: '',
  usdToLkrRate: 300,
  basicCreditCostUsd: 1.0,
  premiumCreditCostUsd: 2.0,
  paymentMethods: {
    shadow_wallet: true,
    ez_cash: true,
    bank_transfer: true,
    dialog_pay: false,
  },
  disclaimerText:
    'I understand Guild Glory boosting is an automated third-party service not affiliated with Garena, and I accept full responsibility for submitting my Guild ID.',
  regions: [
    { code: 'sg', label: 'Singapore (SG)', tier: 'basic', enabled: true },
    { code: 'bd', label: 'Bangladesh (BD)', tier: 'basic', enabled: true },
    { code: 'ind', label: 'India (IND)', tier: 'basic', enabled: true },
    { code: 'me', label: 'Middle East (ME)', tier: 'basic', enabled: true },
    { code: 'id', label: 'Indonesia (ID)', tier: 'basic', enabled: false },
    { code: 'th', label: 'Thailand (TH)', tier: 'basic', enabled: false },
    { code: 'vn', label: 'Vietnam (VN)', tier: 'basic', enabled: false },
    { code: 'br', label: 'Brazil (BR)', tier: 'premium', enabled: false },
    { code: 'tw', label: 'Taiwan (TW)', tier: 'premium', enabled: false },
    { code: 'eu', label: 'Europe (EU)', tier: 'premium', enabled: false },
    { code: 'na', label: 'North America (NA)', tier: 'premium', enabled: false },
  ],
  packages: [
    {
      key: 'glory_10k',
      name: '10,000 Guild Glory',
      subtitle: 'Auto-stops automatically once +10,000 Glory is reached',
      targetGlory: 10000,
      creditTier: 'basic',
      normalPrice: 650,
      silverPrice: 550,
      goldPrice: 500,
      badge: 'STARTER',
      isActive: true,
    },
    {
      key: 'glory_25k',
      name: '25,000 Guild Glory',
      subtitle: 'Popular Guild Level-Up Pack with live progress bar',
      targetGlory: 25000,
      creditTier: 'basic',
      normalPrice: 1450,
      silverPrice: 1250,
      goldPrice: 1150,
      badge: 'POPULAR',
      isActive: true,
    },
    {
      key: 'glory_50k',
      name: '50,000 Guild Glory',
      subtitle: 'High-speed bot group farming with auto-stop target',
      targetGlory: 50000,
      creditTier: 'basic',
      normalPrice: 2700,
      silverPrice: 2400,
      goldPrice: 2200,
      badge: 'PRO GUILD',
      isActive: true,
    },
    {
      key: 'glory_100k',
      name: '100,000 Guild Glory',
      subtitle: 'Full guild leaderboard push with live telemetry',
      targetGlory: 100000,
      creditTier: 'basic',
      normalPrice: 4950,
      silverPrice: 4400,
      goldPrice: 4100,
      badge: 'MAX PUSH',
      isActive: true,
    },
  ],
  updatedAt: new Date().toISOString(),
};

let inMemoryConfig: FFGloryConfig = { ...DEFAULT_FF_GLORY_CONFIG };
let inMemoryOrdersFallback: GloryOrderRecord[] = [];
const inFlightLaunches = new Set<string>();

export function getGloryAdminSupabase(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || url.includes('your-supabase-project')) return null;
  return createClient(url, key);
}

export function getGloryCredentialsFromConfig(config: FFGloryConfig): FFGloryCredentials {
  return {
    baseUrl: config.apiBaseUrl || process.env.FF_GLORY_API_BASE_URL || 'https://ffglory.pro',
    apiKey: config.apiKey || process.env.FF_GLORY_API_KEY || '',
    masterKey: config.masterKey || process.env.FF_GLORY_MASTER_KEY || '',
  };
}

export function toPublicGloryConfig(config: FFGloryConfig): PublicFFGloryConfig {
  return {
    customerEnabled: config.customerEnabled,
    comingSoonTitle: config.comingSoonTitle,
    comingSoonMessage: config.comingSoonMessage,
    paymentMethods: config.paymentMethods,
    disclaimerText: config.disclaimerText,
    regions: config.regions.filter((r) => r.enabled),
    packages: config.packages.filter((p) => p.isActive),
  };
}

export function maskSecret(value?: string): string {
  const clean = String(value || '').trim();
  if (!clean) return '';
  if (clean.length <= 8) return '••••••••';
  return `${clean.slice(0, 4)}••••••${clean.slice(-4)}`;
}

export function getGloryPackagePrice(pkg: GloryPackageConfig, role?: string | null): number {
  const r = String(role || 'normal').toLowerCase();
  if (r === 'gold' || r === 'admin') return Number(pkg.goldPrice || pkg.silverPrice || pkg.normalPrice);
  if (r === 'silver') return Number(pkg.silverPrice || pkg.normalPrice);
  return Number(pkg.normalPrice);
}

function isMissingTableError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('glory_orders') && msg.includes('does not exist')) ||
    msg.includes('could not find the table')
  );
}

export async function getFFGloryConfig(): Promise<FFGloryConfig> {
  const supabase = getGloryAdminSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('pricing_settings')
        .select('*')
        .eq('setting_key', 'ff_glory_config')
        .maybeSingle();

      if (!error && data?.setting_value) {
        const val = data.setting_value as any;
        const pm = val.paymentMethods || {};
        const merged: FFGloryConfig = {
          customerEnabled: typeof val.customerEnabled === 'boolean' ? val.customerEnabled : false,
          comingSoonTitle:
            typeof val.comingSoonTitle === 'string' && val.comingSoonTitle.trim()
              ? val.comingSoonTitle.trim().slice(0, 120)
              : DEFAULT_FF_GLORY_CONFIG.comingSoonTitle,
          comingSoonMessage:
            typeof val.comingSoonMessage === 'string' && val.comingSoonMessage.trim()
              ? val.comingSoonMessage.trim().slice(0, 320)
              : DEFAULT_FF_GLORY_CONFIG.comingSoonMessage,
          apiBaseUrl:
            typeof val.apiBaseUrl === 'string' && val.apiBaseUrl.startsWith('http')
              ? val.apiBaseUrl.trim().replace(/\/$/, '')
              : DEFAULT_FF_GLORY_CONFIG.apiBaseUrl,
          apiKey: typeof val.apiKey === 'string' ? val.apiKey.trim() : '',
          masterKey: typeof val.masterKey === 'string' ? val.masterKey.trim() : '',
          usdToLkrRate:
            Number.isFinite(Number(val.usdToLkrRate)) && Number(val.usdToLkrRate) > 0
              ? Number(val.usdToLkrRate)
              : DEFAULT_FF_GLORY_CONFIG.usdToLkrRate,
          basicCreditCostUsd:
            Number.isFinite(Number(val.basicCreditCostUsd)) && Number(val.basicCreditCostUsd) >= 0
              ? Number(val.basicCreditCostUsd)
              : DEFAULT_FF_GLORY_CONFIG.basicCreditCostUsd,
          premiumCreditCostUsd:
            Number.isFinite(Number(val.premiumCreditCostUsd)) && Number(val.premiumCreditCostUsd) >= 0
              ? Number(val.premiumCreditCostUsd)
              : DEFAULT_FF_GLORY_CONFIG.premiumCreditCostUsd,
          paymentMethods: {
            shadow_wallet: typeof pm.shadow_wallet === 'boolean' ? pm.shadow_wallet : true,
            ez_cash: typeof pm.ez_cash === 'boolean' ? pm.ez_cash : true,
            bank_transfer: typeof pm.bank_transfer === 'boolean' ? pm.bank_transfer : true,
            dialog_pay: typeof pm.dialog_pay === 'boolean' ? pm.dialog_pay : false,
          },
          disclaimerText:
            typeof val.disclaimerText === 'string' && val.disclaimerText.trim()
              ? val.disclaimerText.trim().slice(0, 500)
              : DEFAULT_FF_GLORY_CONFIG.disclaimerText,
          regions:
            Array.isArray(val.regions) && val.regions.length > 0
              ? val.regions
              : DEFAULT_FF_GLORY_CONFIG.regions,
          packages:
            Array.isArray(val.packages) && val.packages.length > 0
              ? val.packages
              : DEFAULT_FF_GLORY_CONFIG.packages,
          updatedAt: data.updated_at || new Date().toISOString(),
        };
        inMemoryConfig = merged;
        return merged;
      }
    } catch (err) {
      console.warn('[FFGlory] Config load fallback:', err);
    }
  }
  return inMemoryConfig;
}

export async function updateFFGloryConfig(updates: Partial<FFGloryConfig>): Promise<FFGloryConfig> {
  const current = await getFFGloryConfig();
  const nowIso = new Date().toISOString();
  const next: FFGloryConfig = {
    ...current,
    ...updates,
    paymentMethods: {
      ...current.paymentMethods,
      ...(updates.paymentMethods || {}),
    },
    updatedAt: nowIso,
  };
  inMemoryConfig = next;

  const supabase = getGloryAdminSupabase();
  if (supabase) {
    await supabase.from('pricing_settings').upsert(
      {
        setting_key: 'ff_glory_config',
        setting_value: {
          customerEnabled: next.customerEnabled,
          comingSoonTitle: next.comingSoonTitle,
          comingSoonMessage: next.comingSoonMessage,
          apiBaseUrl: next.apiBaseUrl,
          apiKey: next.apiKey,
          masterKey: next.masterKey,
          usdToLkrRate: next.usdToLkrRate,
          basicCreditCostUsd: next.basicCreditCostUsd,
          premiumCreditCostUsd: next.premiumCreditCostUsd,
          paymentMethods: next.paymentMethods,
          disclaimerText: next.disclaimerText,
          regions: next.regions,
          packages: next.packages,
        },
        updated_at: nowIso,
      },
      { onConflict: 'setting_key' }
    );
  }
  return next;
}

async function readFallbackOrders(supabase: SupabaseClient | null): Promise<GloryOrderRecord[]> {
  if (!supabase) return inMemoryOrdersFallback;
  try {
    const { data, error } = await supabase
      .from('pricing_settings')
      .select('setting_value')
      .eq('setting_key', 'ff_glory_orders_store')
      .maybeSingle();
    if (!error && Array.isArray(data?.setting_value)) {
      inMemoryOrdersFallback = data.setting_value as GloryOrderRecord[];
      return inMemoryOrdersFallback;
    }
  } catch {}
  return inMemoryOrdersFallback;
}

async function writeFallbackOrders(supabase: SupabaseClient | null, orders: GloryOrderRecord[]) {
  const trimmed = orders.slice(0, 1000);
  inMemoryOrdersFallback = trimmed;
  if (!supabase) return;
  await supabase.from('pricing_settings').upsert(
    {
      setting_key: 'ff_glory_orders_store',
      setting_value: trimmed,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'setting_key' }
  );
}

export async function listGloryOrders(userId?: string): Promise<GloryOrderRecord[]> {
  const supabase = getGloryAdminSupabase();
  if (supabase) {
    let query = supabase
      .from('glory_orders')
      .select('*')
      .order('created_at', { ascending: false });
    if (userId) query = query.eq('user_id', userId);
    const { data, error } = await query;
    if (!error && data) {
      return (data as any[]).map((r) => ({
        ...r,
        amount_lkr: Number(r.amount_lkr || 0),
        subtotal_lkr: Number(r.subtotal_lkr || 0),
        gateway_fee_lkr: Number(r.gateway_fee_lkr || 0),
        provider_cost_usd: Number(r.provider_cost_usd || 0),
      }));
    }
    if (error && !isMissingTableError(error)) {
      console.warn('[FFGlory] listGloryOrders error:', error.message);
    }
  }

  const fallback = await readFallbackOrders(supabase);
  return userId ? fallback.filter((o) => o.user_id === userId) : fallback;
}

export async function getGloryOrderById(id: string): Promise<GloryOrderRecord | null> {
  const supabase = getGloryAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('glory_orders')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (!error) return (data as GloryOrderRecord) || null;
    if (!isMissingTableError(error)) return null;
  }
  const fallback = await readFallbackOrders(supabase);
  return fallback.find((o) => o.id === id) || null;
}

export async function findGloryOrderByTxId(txId: string): Promise<GloryOrderRecord | null> {
  const clean = String(txId || '').trim();
  if (!clean) return null;
  const supabase = getGloryAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('glory_orders')
      .select('*')
      .eq('payment_tx_id', clean)
      .limit(1)
      .maybeSingle();
    if (!error) return (data as GloryOrderRecord) || null;
    if (!isMissingTableError(error)) return null;
  }
  const fallback = await readFallbackOrders(supabase);
  return fallback.find((o) => o.payment_tx_id === clean) || null;
}

export async function createGloryOrderRecord(
  input: Omit<GloryOrderRecord, 'id' | 'created_at' | 'updated_at'>
): Promise<GloryOrderRecord> {
  const nowIso = new Date().toISOString();
  const record: GloryOrderRecord = {
    id: crypto.randomUUID(),
    ...input,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const supabase = getGloryAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('glory_orders')
      .insert([record])
      .select()
      .single();
    if (!error && data) return data as GloryOrderRecord;
    if (error && !isMissingTableError(error)) {
      console.error('[FFGlory] createGloryOrderRecord error:', error.message);
    }
  }

  const existing = await readFallbackOrders(supabase);
  await writeFallbackOrders(supabase, [record, ...existing]);
  return record;
}

export async function updateGloryOrderRecord(
  id: string,
  updates: Partial<GloryOrderRecord>
): Promise<GloryOrderRecord | null> {
  const nowIso = new Date().toISOString();
  const patch = { ...updates, updated_at: nowIso };
  const supabase = getGloryAdminSupabase();

  if (supabase) {
    const { data, error } = await supabase
      .from('glory_orders')
      .update(patch)
      .eq('id', id)
      .select()
      .maybeSingle();
    if (!error && data) return data as GloryOrderRecord;
    if (error && !isMissingTableError(error)) {
      console.error('[FFGlory] updateGloryOrderRecord error:', error.message);
      return null;
    }
  }

  const existing = await readFallbackOrders(supabase);
  let updated: GloryOrderRecord | null = null;
  const next = existing.map((o) => {
    if (o.id === id) {
      updated = { ...o, ...patch };
      return updated;
    }
    return o;
  });
  if (updated) {
    await writeFallbackOrders(supabase, next);
  }
  return updated;
}

let lastAutoPollTimestamp = 0;

export async function acquireGloryLaunchLock(orderId: string): Promise<boolean> {
  if (inFlightLaunches.has(orderId)) return false;
  inFlightLaunches.add(orderId);
  const existing = await getGloryOrderById(orderId);
  if (!existing || ['running', 'completed', 'refunded'].includes(existing.status)) {
    inFlightLaunches.delete(orderId);
    return false;
  }

  // Conditional DB lock so concurrent Vercel serverless instances (redirect + webhook)
  // cannot launch two FFGlory bot groups for the same order.
  const supabase = getGloryAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('glory_orders')
      .update({
        admin_note: `${existing.admin_note ? `${existing.admin_note} | ` : ''}[LOCK:${Date.now()}]`,
        updated_at: new Date().toISOString(),
      })
      .eq('id', orderId)
      .in('status', ['pending', 'proof_submitted'])
      .select('id');

    if (!error && (!data || data.length === 0)) {
      inFlightLaunches.delete(orderId);
      return false;
    }
  }
  return true;
}

/**
 * Throttled automatic poll for Vercel Hobby/Pro compatibility — runs at most once per
 * minIntervalMs when users or Admin check live Glory orders.
 */
export async function pollRunningGloryOrdersIfStale(minIntervalMs = 60_000, config?: FFGloryConfig) {
  const now = Date.now();
  if (now - lastAutoPollTimestamp < minIntervalMs) {
    return null;
  }
  lastAutoPollTimestamp = now;
  try {
    return await pollRunningGloryOrders(config);
  } catch (err) {
    console.warn('[FFGlory] Stale auto-poll skipped:', err);
    return null;
  }
}

export function releaseGloryLaunchLock(orderId: string) {
  inFlightLaunches.delete(orderId);
}

export async function refundGloryOrderToWallet(
  userId: string,
  amountLkr: number,
  description: string
): Promise<{ success: boolean; newBalance?: number }> {
  const supabase = getGloryAdminSupabase();
  if (!supabase || !userId || amountLkr <= 0) return { success: false };

  const { data: prof } = await supabase
    .from('profiles')
    .select('wallet_balance')
    .eq('id', userId)
    .single();
  const curBal = Number(prof?.wallet_balance || 0);
  const newBal = Math.round((curBal + amountLkr) * 100) / 100;
  const nowIso = new Date().toISOString();

  await supabase
    .from('profiles')
    .update({ wallet_balance: newBal, updated_at: nowIso })
    .eq('id', userId);

  const txPayload = {
    user_id: userId,
    amount: amountLkr,
    balance_after: newBal,
    description,
    created_at: nowIso,
  };
  const { error: txErr } = await supabase
    .from('wallet_transactions')
    .insert([{ ...txPayload, type: 'WALLET_REFUND' }]);
  if (txErr) {
    await supabase
      .from('wallet_transactions')
      .insert([{ ...txPayload, type: 'ADMIN_ADJUSTMENT' }]);
  }

  return { success: true, newBalance: newBal };
}

export async function executeGloryOrderLaunch(
  order: GloryOrderRecord,
  config?: FFGloryConfig
): Promise<{ order: GloryOrderRecord; launch: GloryLaunchResult }> {
  const cfg = config || (await getFFGloryConfig());
  const creds = getGloryCredentialsFromConfig(cfg);
  const launch = await launchAutoClanGroup(order.region, order.clan_id, creds);

  if (launch.launched) {
    const costUsd =
      order.credit_tier === 'premium' ? cfg.premiumCreditCostUsd : cfg.basicCreditCostUsd;
    const updated = await updateGloryOrderRecord(order.id, {
      status: 'running',
      ffglory_group_id: launch.groupId || order.ffglory_group_id,
      bot_count: launch.botCount || 0,
      provider_cost_usd: costUsd,
      error_message: null,
      provider_response: launch.raw ?? null,
      last_polled_at: new Date().toISOString(),
      admin_note: `${order.admin_note ? `${order.admin_note} | ` : ''}${launch.message}`,
    });
    return { order: updated || order, launch };
  }

  const failedOrder = await updateGloryOrderRecord(order.id, {
    status: 'failed',
    error_message: launch.message,
    provider_response: launch.raw ?? null,
  });
  return { order: failedOrder || order, launch };
}

/**
 * Polls all 'running' FFGlory orders, syncs live glory + uptime, and auto-stops groups
 * that have reached their target_glory threshold.
 */
export async function pollRunningGloryOrders(config?: FFGloryConfig) {
  const cfg = config || (await getFFGloryConfig());
  const creds = getGloryCredentialsFromConfig(cfg);
  const allOrders = await listGloryOrders();
  const runningOrders = allOrders.filter((o) => o.status === 'running' && o.ffglory_group_id);

  if (runningOrders.length === 0) {
    return { polled: 0, completed: 0, errors: 0, results: [] as any[] };
  }

  // Fetch live group statuses in one call so we also update uptime/status
  const myGroupsRes = await listMyGloryGroups(creds);
  const groupMap = new Map(myGroupsRes.groups.map((g) => [g.group_id, g]));

  let completed = 0;
  let errors = 0;
  const results: any[] = [];

  for (const order of runningOrders) {
    const groupId = order.ffglory_group_id!;
    const liveGroup = groupMap.get(groupId);
    const nowIso = new Date().toISOString();

    const gloryRes = await performGloryGroupAction(groupId, 'get-glory', creds);
    if (!gloryRes.success) {
      errors += 1;
      await updateGloryOrderRecord(order.id, {
        last_polled_at: nowIso,
        uptime: liveGroup?.uptime || order.uptime,
      });
      results.push({ orderId: order.id, groupId, ok: false, error: gloryRes.message });
      continue;
    }

    const currentGlory =
      gloryRes.gloryPoints !== undefined ? gloryRes.gloryPoints : order.current_glory;
    const hitTarget =
      order.auto_stop_enabled && order.target_glory > 0 && currentGlory >= order.target_glory;

    if (hitTarget) {
      const stopRes = await performGloryGroupAction(groupId, 'stop', creds);
      await updateGloryOrderRecord(order.id, {
        current_glory: currentGlory,
        uptime: liveGroup?.uptime || order.uptime,
        status: 'completed',
        completed_at: nowIso,
        last_polled_at: nowIso,
        provider_response: gloryRes.raw ?? order.provider_response,
        admin_note: `${order.admin_note ? `${order.admin_note} | ` : ''}Auto-stopped at ${currentGlory.toLocaleString()} glory (target ${order.target_glory.toLocaleString()} reached${stopRes.success ? '' : ' — stop warning: ' + stopRes.message})`,
      });
      completed += 1;
      results.push({ orderId: order.id, groupId, ok: true, currentGlory, autoStopped: true });
    } else {
      const remoteStopped =
        liveGroup && ['stopped', 'finished', 'completed'].includes(liveGroup.status.toLowerCase());
      await updateGloryOrderRecord(order.id, {
        current_glory: currentGlory,
        uptime: liveGroup?.uptime || order.uptime,
        status: remoteStopped ? 'stopped' : 'running',
        last_polled_at: nowIso,
        provider_response: gloryRes.raw ?? order.provider_response,
      });
      results.push({ orderId: order.id, groupId, ok: true, currentGlory, autoStopped: false });
    }
  }

  return { polled: runningOrders.length, completed, errors, results };
}

export function computeGloryMetrics(orders: GloryOrderRecord[], usdToLkrRate: number) {
  let totalSalesLkr = 0;
  let totalCostUsd = 0;
  let runningCount = 0;
  let completedCount = 0;
  let pendingCount = 0;
  let totalGloryFarmed = 0;

  for (const o of orders) {
    if (o.status === 'running') {
      runningCount += 1;
      totalSalesLkr += Number(o.subtotal_lkr || o.amount_lkr || 0);
      totalCostUsd += Number(o.provider_cost_usd || 0);
      totalGloryFarmed += Number(o.current_glory || 0);
    } else if (o.status === 'completed' || o.status === 'stopped') {
      completedCount += 1;
      totalSalesLkr += Number(o.subtotal_lkr || o.amount_lkr || 0);
      totalCostUsd += Number(o.provider_cost_usd || 0);
      totalGloryFarmed += Number(o.current_glory || o.target_glory || 0);
    } else if (o.status === 'pending' || o.status === 'proof_submitted') {
      pendingCount += 1;
    }
  }

  const totalCostLkr = Number((totalCostUsd * usdToLkrRate).toFixed(2));
  const netProfitLkr = Number((totalSalesLkr - totalCostLkr).toFixed(2));
  const marginPercent =
    totalSalesLkr > 0 ? Number(((netProfitLkr / totalSalesLkr) * 100).toFixed(1)) : 0;

  return {
    totalOrders: orders.length,
    runningCount,
    completedCount,
    pendingCount,
    totalGloryFarmed,
    totalSalesLkr: Number(totalSalesLkr.toFixed(2)),
    totalCostUsd: Number(totalCostUsd.toFixed(3)),
    totalCostLkr,
    netProfitLkr,
    marginPercent,
  };
}
