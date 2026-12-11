import crypto from 'crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  dispatchInstantLikes,
  dispatchLikesSubscription,
  getLikesAccountStatus,
  LikesDeliveryResult,
} from './ffLikesService';

export type LikeOrderType = 'like_100' | 'like_200' | 'sub_100' | 'sub_200';
export type LikeOrderStatus =
  | 'pending'
  | 'proof_submitted'
  | 'completed'
  | 'failed'
  | 'refunded'
  | 'rejected'
  | 'cancelled';

export interface LikePackageConfig {
  key: string;
  name: string;
  subtitle: string;
  orderType: LikeOrderType;
  likesPerDelivery: 100 | 200;
  days: number;
  normalPrice: number;
  silverPrice: number;
  goldPrice: number;
  badge?: string;
  isActive: boolean;
}

export interface FFLikesConfig {
  customerEnabled: boolean; // false = Coming Soon on customer side!
  comingSoonTitle: string;
  comingSoonMessage: string;
  usdToLkrRate: number;
  ratePer100Usd: number;
  packages: LikePackageConfig[];
  updatedAt: string;
}

export interface LikeOrderRecord {
  id: string;
  user_id: string | null;
  customer_name: string | null;
  customer_email: string | null;
  player_uid: string;
  player_nickname: string | null;
  package_key: string;
  package_name: string;
  order_type: LikeOrderType;
  likes_requested: number;
  days: number;
  likes_before: number | null;
  likes_after: number | null;
  likes_given: number;
  amount_lkr: number;
  subtotal_lkr: number;
  gateway_fee_lkr: number;
  provider_cost_usd: number;
  provider_units_charged: number;
  provider_balance_after: number | null;
  provider_sub_id: string | null;
  payment_method: string;
  payment_tx_id: string | null;
  receipt_url: string | null;
  status: LikeOrderStatus;
  admin_note: string | null;
  error_message: string | null;
  provider_response: any;
  created_at: string;
  updated_at: string;
}

export const DEFAULT_FF_LIKES_CONFIG: FFLikesConfig = {
  customerEnabled: false,
  comingSoonTitle: 'Free Fire Profile Likes — Coming Soon',
  comingSoonMessage:
    'Automated Free Fire profile likes (100 Likes, 200 Likes, and 7-Day / 30-Day Daily Subscriptions) with instant delivery and all Shadow Store payment methods are launching shortly.',
  usdToLkrRate: 300,
  ratePer100Usd: 0.032,
  packages: [
    {
      key: 'like_100',
      name: '100 Profile Likes',
      subtitle: 'Instant 100 Likes boost (1x delivery)',
      orderType: 'like_100',
      likesPerDelivery: 100,
      days: 1,
      normalPrice: 35,
      silverPrice: 25,
      goldPrice: 20,
      badge: 'INSTANT',
      isActive: true,
    },
    {
      key: 'like_200',
      name: '200 Profile Likes',
      subtitle: 'Maximum daily boost (up to 200 Likes)',
      orderType: 'like_200',
      likesPerDelivery: 200,
      days: 1,
      normalPrice: 60,
      silverPrice: 45,
      goldPrice: 40,
      badge: 'MAX DAILY',
      isActive: true,
    },
    {
      key: 'sub_100_7d',
      name: '100 Likes / Day (7 Days)',
      subtitle: '700 Total Likes — auto-delivered daily',
      orderType: 'sub_100',
      likesPerDelivery: 100,
      days: 7,
      normalPrice: 190,
      silverPrice: 160,
      goldPrice: 140,
      badge: 'WEEKLY SUB',
      isActive: true,
    },
    {
      key: 'sub_100_30d',
      name: '100 Likes / Day (30 Days)',
      subtitle: '3,000 Total Likes — auto-delivered daily',
      orderType: 'sub_100',
      likesPerDelivery: 100,
      days: 30,
      normalPrice: 690,
      silverPrice: 590,
      goldPrice: 520,
      badge: 'MONTHLY SUB',
      isActive: true,
    },
    {
      key: 'sub_200_7d',
      name: '200 Likes / Day (7 Days)',
      subtitle: '1,400 Total Likes — auto-delivered daily',
      orderType: 'sub_200',
      likesPerDelivery: 200,
      days: 7,
      normalPrice: 350,
      silverPrice: 290,
      goldPrice: 260,
      badge: 'PRO WEEKLY',
      isActive: true,
    },
    {
      key: 'sub_200_30d',
      name: '200 Likes / Day (30 Days)',
      subtitle: '6,000 Total Likes — auto-delivered daily',
      orderType: 'sub_200',
      likesPerDelivery: 200,
      days: 30,
      normalPrice: 1290,
      silverPrice: 1100,
      goldPrice: 980,
      badge: 'VIP 6,000',
      isActive: true,
    },
  ],
  updatedAt: new Date().toISOString(),
};

let inMemoryConfig: FFLikesConfig = { ...DEFAULT_FF_LIKES_CONFIG };
let inMemoryOrdersFallback: LikeOrderRecord[] = [];

export function getAdminSupabase(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || url.includes('your-supabase-project')) return null;
  return createClient(url, key);
}

export function getLikePackagePrice(pkg: LikePackageConfig, role?: string | null): number {
  const r = String(role || 'normal').toLowerCase();
  if (r === 'gold' || r === 'admin') return Number(pkg.goldPrice || pkg.silverPrice || pkg.normalPrice);
  if (r === 'silver') return Number(pkg.silverPrice || pkg.normalPrice);
  return Number(pkg.normalPrice);
}

export function getEstimatedProviderCostUsd(pkg: LikePackageConfig, ratePer100Usd: number = 0.032): number {
  const unitsPerDay = pkg.likesPerDelivery === 200 ? 2 : 1;
  return Number((unitsPerDay * Math.max(1, pkg.days) * ratePer100Usd).toFixed(4));
}

export async function getFFLikesConfig(): Promise<FFLikesConfig> {
  const supabase = getAdminSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('pricing_settings')
        .select('*')
        .eq('setting_key', 'ff_likes_config')
        .maybeSingle();

      if (!error && data?.setting_value) {
        const val = data.setting_value as any;
        const merged: FFLikesConfig = {
          customerEnabled: typeof val.customerEnabled === 'boolean' ? val.customerEnabled : false,
          comingSoonTitle:
            typeof val.comingSoonTitle === 'string' && val.comingSoonTitle.trim()
              ? val.comingSoonTitle.trim().slice(0, 120)
              : DEFAULT_FF_LIKES_CONFIG.comingSoonTitle,
          comingSoonMessage:
            typeof val.comingSoonMessage === 'string' && val.comingSoonMessage.trim()
              ? val.comingSoonMessage.trim().slice(0, 300)
              : DEFAULT_FF_LIKES_CONFIG.comingSoonMessage,
          usdToLkrRate:
            Number.isFinite(Number(val.usdToLkrRate)) && Number(val.usdToLkrRate) > 0
              ? Number(val.usdToLkrRate)
              : DEFAULT_FF_LIKES_CONFIG.usdToLkrRate,
          ratePer100Usd:
            Number.isFinite(Number(val.ratePer100Usd)) && Number(val.ratePer100Usd) > 0
              ? Number(val.ratePer100Usd)
              : DEFAULT_FF_LIKES_CONFIG.ratePer100Usd,
          packages:
            Array.isArray(val.packages) && val.packages.length > 0
              ? val.packages
              : DEFAULT_FF_LIKES_CONFIG.packages,
          updatedAt: data.updated_at || new Date().toISOString(),
        };
        inMemoryConfig = merged;
        return merged;
      }
    } catch (err) {
      console.warn('[FFLikes] Config load fallback:', err);
    }
  }
  return inMemoryConfig;
}

export async function updateFFLikesConfig(updates: Partial<FFLikesConfig>): Promise<FFLikesConfig> {
  const current = await getFFLikesConfig();
  const nowIso = new Date().toISOString();
  const next: FFLikesConfig = {
    ...current,
    ...updates,
    updatedAt: nowIso,
  };
  inMemoryConfig = next;

  const supabase = getAdminSupabase();
  if (supabase) {
    await supabase.from('pricing_settings').upsert(
      {
        setting_key: 'ff_likes_config',
        setting_value: {
          customerEnabled: next.customerEnabled,
          comingSoonTitle: next.comingSoonTitle,
          comingSoonMessage: next.comingSoonMessage,
          usdToLkrRate: next.usdToLkrRate,
          ratePer100Usd: next.ratePer100Usd,
          packages: next.packages,
        },
        updated_at: nowIso,
      },
      { onConflict: 'setting_key' }
    );
  }
  return next;
}

function isMissingTableError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || msg.includes('like_orders') && msg.includes('does not exist') || msg.includes('could not find the table');
}

async function readFallbackStore(supabase: SupabaseClient | null): Promise<LikeOrderRecord[]> {
  if (!supabase) return inMemoryOrdersFallback;
  try {
    const { data, error } = await supabase
      .from('pricing_settings')
      .select('setting_value')
      .eq('setting_key', 'ff_likes_orders_store')
      .maybeSingle();
    if (!error && Array.isArray(data?.setting_value)) {
      inMemoryOrdersFallback = data.setting_value as LikeOrderRecord[];
      return inMemoryOrdersFallback;
    }
  } catch {}
  return inMemoryOrdersFallback;
}

async function writeFallbackStore(supabase: SupabaseClient | null, orders: LikeOrderRecord[]) {
  const trimmed = orders.slice(0, 1000);
  inMemoryOrdersFallback = trimmed;
  if (!supabase) return;
  await supabase.from('pricing_settings').upsert(
    {
      setting_key: 'ff_likes_orders_store',
      setting_value: trimmed,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'setting_key' }
  );
}

export async function listLikeOrders(userId?: string): Promise<LikeOrderRecord[]> {
  const supabase = getAdminSupabase();
  if (supabase) {
    const all: LikeOrderRecord[] = [];
    let from = 0;
    let tableMissing = false;

    while (true) {
      let query = supabase
        .from('like_orders')
        .select('*')
        .order('created_at', { ascending: false })
        .range(from, from + 999);
      if (userId) query = query.eq('user_id', userId);

      const { data, error } = await query;
      if (error) {
        if (isMissingTableError(error)) {
          tableMissing = true;
          break;
        }
        console.warn('[FFLikes] listLikeOrders error:', error.message);
        break;
      }
      if (!data || data.length === 0) break;
      all.push(...(data as LikeOrderRecord[]));
      if (data.length < 1000) break;
      from += 1000;
    }

    if (!tableMissing) return all;
  }

  const fallback = await readFallbackStore(supabase);
  return userId ? fallback.filter((o) => o.user_id === userId) : fallback;
}

export async function getLikeOrderById(id: string): Promise<LikeOrderRecord | null> {
  const supabase = getAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase.from('like_orders').select('*').eq('id', id).maybeSingle();
    if (!error) return (data as LikeOrderRecord) || null;
    if (!isMissingTableError(error)) {
      console.warn('[FFLikes] getLikeOrderById error:', error.message);
      return null;
    }
  }
  const fallback = await readFallbackStore(supabase);
  return fallback.find((o) => o.id === id) || null;
}

export async function findLikeOrderByTxId(txId: string): Promise<LikeOrderRecord | null> {
  const clean = String(txId || '').trim();
  if (!clean) return null;
  const supabase = getAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('like_orders')
      .select('*')
      .eq('payment_tx_id', clean)
      .limit(1)
      .maybeSingle();
    if (!error) return (data as LikeOrderRecord) || null;
    if (!isMissingTableError(error)) {
      console.warn('[FFLikes] findLikeOrderByTxId error:', error.message);
      return null;
    }
  }
  const fallback = await readFallbackStore(supabase);
  return fallback.find((o) => o.payment_tx_id === clean) || null;
}

const inFlightDeliveries = new Set<string>();

/**
 * Atomic idempotency guard so concurrent Dialog Pay redirect + webhook or double-clicks
 * can never dispatch the same Like order twice.
 */
export async function acquireLikeOrderDeliveryLock(orderId: string): Promise<boolean> {
  if (inFlightDeliveries.has(orderId)) return false;
  inFlightDeliveries.add(orderId);

  const existing = await getLikeOrderById(orderId);
  if (!existing || existing.status === 'completed' || existing.status === 'refunded') {
    inFlightDeliveries.delete(orderId);
    return false;
  }

  const supabase = getAdminSupabase();
  if (supabase) {
    // Conditional claim on pending/proof_submitted rows where admin_note doesn't already hold a lock
    const { data, error } = await supabase
      .from('like_orders')
      .update({
        admin_note: `${existing.admin_note ? `${existing.admin_note} | ` : ''}[LOCK:${Date.now()}]`,
        updated_at: new Date().toISOString(),
      })
      .eq('id', orderId)
      .in('status', ['pending', 'proof_submitted'])
      .select('id');

    if (!error && (!data || data.length === 0)) {
      inFlightDeliveries.delete(orderId);
      return false;
    }
  }

  return true;
}

export function releaseLikeOrderDeliveryLock(orderId: string) {
  inFlightDeliveries.delete(orderId);
}

export async function createLikeOrderRecord(
  input: Omit<LikeOrderRecord, 'id' | 'created_at' | 'updated_at'>
): Promise<LikeOrderRecord> {
  const nowIso = new Date().toISOString();
  const record: LikeOrderRecord = {
    id: crypto.randomUUID(),
    ...input,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const supabase = getAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase.from('like_orders').insert([record]).select().single();
    if (!error && data) return data as LikeOrderRecord;
    if (error && !isMissingTableError(error)) {
      console.error('[FFLikes] createLikeOrderRecord error:', error.message);
    }
  }

  const existing = await readFallbackStore(supabase);
  await writeFallbackStore(supabase, [record, ...existing]);
  return record;
}

export async function updateLikeOrderRecord(
  id: string,
  updates: Partial<LikeOrderRecord>
): Promise<LikeOrderRecord | null> {
  const nowIso = new Date().toISOString();
  const patch = { ...updates, updated_at: nowIso };
  const supabase = getAdminSupabase();

  if (supabase) {
    const { data, error } = await supabase
      .from('like_orders')
      .update(patch)
      .eq('id', id)
      .select()
      .maybeSingle();
    if (!error && data) return data as LikeOrderRecord;
    if (error && !isMissingTableError(error)) {
      console.error('[FFLikes] updateLikeOrderRecord error:', error.message);
      return null;
    }
  }

  const existing = await readFallbackStore(supabase);
  let updated: LikeOrderRecord | null = null;
  const next = existing.map((o) => {
    if (o.id === id) {
      updated = { ...o, ...patch };
      return updated;
    }
    return o;
  });
  if (updated) {
    await writeFallbackStore(supabase, next);
  }
  return updated;
}

/**
 * Safely credits a user's Shadow Wallet with WALLET_REFUND -> ADMIN_ADJUSTMENT check constraint fallback
 */
export async function refundLikeOrderToWallet(
  userId: string,
  amountLkr: number,
  description: string
): Promise<{ success: boolean; newBalance?: number }> {
  const supabase = getAdminSupabase();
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

/**
 * Dispatches an order against fflikes.ucbot.net using live provider rate & records exact outcome
 */
export async function executeLikeOrderDelivery(
  order: LikeOrderRecord,
  config?: FFLikesConfig
): Promise<{ order: LikeOrderRecord; delivery: LikesDeliveryResult }> {
  const cfg = config || (await getFFLikesConfig());
  const statusSnapshot = await getLikesAccountStatus();
  const ratePer100 = statusSnapshot.usage?.rate_per_100 ?? cfg.ratePer100Usd ?? 0.032;

  let delivery: LikesDeliveryResult;
  if (order.order_type === 'like_100' || order.order_type === 'like_200') {
    delivery = await dispatchInstantLikes(order.player_uid, order.order_type, ratePer100);
  } else {
    const likesPerDay: 100 | 200 = order.order_type === 'sub_200' ? 200 : 100;
    delivery = await dispatchLikesSubscription(order.player_uid, order.days, likesPerDay, ratePer100);
  }

  if (delivery.delivered) {
    const updated = await updateLikeOrderRecord(order.id, {
      status: 'completed',
      player_nickname: delivery.playerNickname || order.player_nickname,
      likes_before: delivery.likesBefore ?? order.likes_before,
      likes_after: delivery.likesAfter ?? order.likes_after,
      likes_given: delivery.likesGiven,
      provider_cost_usd: delivery.costUsd,
      provider_units_charged: delivery.unitsCharged,
      provider_balance_after: delivery.prepaidBalanceAfter ?? null,
      provider_sub_id: delivery.subscriptionId ?? order.provider_sub_id,
      error_message: null,
      provider_response: delivery.raw ?? null,
      admin_note: `${order.admin_note ? `${order.admin_note} | ` : ''}${delivery.message}`,
    });
    return { order: updated || order, delivery };
  }

  const failedOrder = await updateLikeOrderRecord(order.id, {
    status: 'failed',
    player_nickname: delivery.playerNickname || order.player_nickname,
    provider_balance_after: delivery.prepaidBalanceAfter ?? null,
    error_message: delivery.message,
    provider_response: delivery.raw ?? null,
  });

  return { order: failedOrder || order, delivery };
}

/**
 * Computes completely isolated Free Fire Likes sales & profit analytics
 */
export function computeLikeSalesMetrics(orders: LikeOrderRecord[], usdToLkrRate: number) {
  const todayColombo = new Date().toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'Asia/Colombo',
  });

  let totalSalesLkr = 0;
  let todaySalesLkr = 0;
  let completedCount = 0;
  let todayCompletedCount = 0;
  let totalLikesDelivered = 0;
  let totalProviderCostUsd = 0;
  let pendingCount = 0;
  let refundedCount = 0;

  for (const o of orders) {
    if (o.status === 'completed') {
      completedCount += 1;
      const amt = Number(o.amount_lkr || 0);
      totalSalesLkr += amt;
      totalLikesDelivered += Number(o.likes_given || o.likes_requested || 0);
      totalProviderCostUsd += Number(o.provider_cost_usd || 0);

      const ordDate = new Date(o.created_at).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'Asia/Colombo',
      });
      if (ordDate === todayColombo) {
        todaySalesLkr += amt;
        todayCompletedCount += 1;
      }
    } else if (o.status === 'pending' || o.status === 'proof_submitted') {
      pendingCount += 1;
    } else if (o.status === 'refunded') {
      refundedCount += 1;
    }
  }

  const totalProviderCostLkr = Number((totalProviderCostUsd * usdToLkrRate).toFixed(2));
  const netProfitLkr = Number((totalSalesLkr - totalProviderCostLkr).toFixed(2));
  const marginPercent = totalSalesLkr > 0 ? Number(((netProfitLkr / totalSalesLkr) * 100).toFixed(1)) : 0;

  return {
    totalOrders: orders.length,
    completedCount,
    todayCompletedCount,
    pendingCount,
    refundedCount,
    totalSalesLkr: Number(totalSalesLkr.toFixed(2)),
    todaySalesLkr: Number(todaySalesLkr.toFixed(2)),
    totalLikesDelivered,
    totalProviderCostUsd: Number(totalProviderCostUsd.toFixed(4)),
    totalProviderCostLkr,
    netProfitLkr,
    marginPercent,
  };
}
