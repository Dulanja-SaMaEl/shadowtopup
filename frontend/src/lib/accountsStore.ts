import crypto from 'crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

export type AccountListingStatus = 'available' | 'reserved' | 'sold' | 'draft';
export type AccountOrderStatus =
  | 'pending'
  | 'proof_submitted'
  | 'reserved'
  | 'delivered'
  | 'refunded'
  | 'cancelled'
  | 'rejected';
export type AccountSubmissionStatus = 'pending' | 'approved' | 'rejected' | 'converted';
export type AccountCheckoutMode = 'both' | 'online_only' | 'whatsapp_only';

export interface AccountPaymentMethodsConfig {
  shadow_wallet: boolean;
  bank_transfer: boolean;
  ez_cash: boolean;
  dialog_pay: boolean;
}

export interface AccountsMarketplaceConfig {
  storefrontEnabled: boolean;
  checkoutMode: AccountCheckoutMode;
  allowSellSubmissions: boolean;
  showSoldListings: boolean;
  whatsappNumber: string;
  paymentMethods: AccountPaymentMethodsConfig;
  disclaimerText: string;
  updatedAt: string;
}

export interface AccountListing {
  id: string;
  listing_code: string;
  title: string;
  subtitle: string | null;
  description: string | null;
  price_lkr: number;
  original_price_lkr: number | null;
  buying_cost_lkr: number;
  server_region: string;
  bind_type: string;
  recovery_email_status: string;
  account_level: number;
  masked_uid: string | null;
  rank_br: string | null;
  rank_cs: string | null;
  evo_guns_count: number;
  evo_guns_list: string | null;
  bundles_highlights: string | null;
  gun_skins_count: number;
  badges_count: number;
  prime_level: string | null;
  images: string[];
  video_url: string | null;
  status: AccountListingStatus;
  is_featured: boolean;
  seller_source: 'admin' | 'customer_submission';
  submission_id: string | null;
  admin_notes: string | null;
  sold_at: string | null;
  created_at: string;
  updated_at: string;
}

export type PublicAccountListing = Omit<AccountListing, 'buying_cost_lkr' | 'admin_notes'>;

export interface AccountOrder {
  id: string;
  order_code: string;
  listing_id: string;
  listing_code: string;
  listing_title: string;
  user_id: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_whatsapp: string | null;
  amount_lkr: number;
  subtotal_lkr: number;
  gateway_fee_lkr: number;
  buying_cost_lkr: number;
  payment_method: string;
  payment_tx_id: string | null;
  receipt_url: string | null;
  status: AccountOrderStatus;
  disclaimer_accepted: boolean;
  admin_note: string | null;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AccountSubmission {
  id: string;
  user_id: string | null;
  seller_name: string;
  seller_email: string | null;
  seller_whatsapp: string;
  title: string;
  server_region: string;
  bind_type: string;
  recovery_email_status: string;
  account_level: number;
  masked_uid: string | null;
  rank_br: string | null;
  rank_cs: string | null;
  evo_guns_count: number;
  evo_guns_list: string | null;
  bundles_highlights: string | null;
  gun_skins_count: number;
  prime_level: string | null;
  expected_price_lkr: number;
  notes: string | null;
  images: string[];
  video_url: string | null;
  status: AccountSubmissionStatus;
  converted_listing_id: string | null;
  admin_feedback: string | null;
  created_at: string;
  updated_at: string;
}

export const DEFAULT_ACCOUNTS_CONFIG: AccountsMarketplaceConfig = {
  storefrontEnabled: true,
  checkoutMode: 'both',
  allowSellSubmissions: true,
  showSoldListings: true,
  whatsappNumber: '94765604635',
  paymentMethods: {
    shadow_wallet: true,
    bank_transfer: true,
    ez_cash: true,
    dialog_pay: false, // Disabled by default to protect Visa/Mastercard merchant account from chargebacks
  },
  disclaimerText:
    'I understand Shadow Store is an independent third-party marketplace not affiliated with Garena. Account handover is completed securely via Shadow Store Admin escrow, and I accept full responsibility for changing recovery credentials after handover.',
  updatedAt: new Date().toISOString(),
};

let inMemoryConfig: AccountsMarketplaceConfig = { ...DEFAULT_ACCOUNTS_CONFIG };
let inMemoryListings: AccountListing[] = [];
let inMemoryOrders: AccountOrder[] = [];
let inMemorySubmissions: AccountSubmission[] = [];
const inFlightListingLocks = new Set<string>();

export function getAccountsAdminSupabase(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || url.includes('your-supabase-project')) return null;
  return createClient(url, key);
}

export function toPublicAccountListing(item: AccountListing): PublicAccountListing {
  const { buying_cost_lkr: _cost, admin_notes: _notes, ...safe } = item;
  return safe;
}

export function sanitizeSafeUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizeImageList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const u of raw) {
    const safe = sanitizeSafeUrl(u);
    if (safe) out.push(safe);
    if (out.length >= 10) break;
  }
  return out;
}

export function generateListingCode(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `ACC-${num}`;
}

export function generateAccountOrderCode(): string {
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `ACORD-${rand}`;
}

function isMissingTableError(err: any, tableName: string): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes(tableName.toLowerCase()) && msg.includes('does not exist')) ||
    msg.includes('could not find the table')
  );
}

async function readSettingArray<T>(
  supabase: SupabaseClient | null,
  settingKey: string,
  fallback: T[]
): Promise<T[]> {
  if (!supabase) return fallback;
  try {
    const { data, error } = await supabase
      .from('pricing_settings')
      .select('setting_value')
      .eq('setting_key', settingKey)
      .maybeSingle();
    if (!error && Array.isArray(data?.setting_value)) {
      return data.setting_value as T[];
    }
  } catch {}
  return fallback;
}

async function writeSettingArray<T>(
  supabase: SupabaseClient | null,
  settingKey: string,
  items: T[]
): Promise<void> {
  if (!supabase) return;
  await supabase.from('pricing_settings').upsert(
    {
      setting_key: settingKey,
      setting_value: items.slice(0, 500),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'setting_key' }
  );
}

// =============================================================================
// CONFIG (pricing_settings -> ff_accounts_config)
// =============================================================================
export async function getAccountsConfig(): Promise<AccountsMarketplaceConfig> {
  const supabase = getAccountsAdminSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('pricing_settings')
        .select('*')
        .eq('setting_key', 'ff_accounts_config')
        .maybeSingle();
      if (!error && data?.setting_value) {
        const val = data.setting_value as any;
        const pm = val.paymentMethods || {};
        const merged: AccountsMarketplaceConfig = {
          storefrontEnabled:
            typeof val.storefrontEnabled === 'boolean'
              ? val.storefrontEnabled
              : DEFAULT_ACCOUNTS_CONFIG.storefrontEnabled,
          checkoutMode:
            val.checkoutMode === 'both' ||
            val.checkoutMode === 'online_only' ||
            val.checkoutMode === 'whatsapp_only'
              ? val.checkoutMode
              : DEFAULT_ACCOUNTS_CONFIG.checkoutMode,
          allowSellSubmissions:
            typeof val.allowSellSubmissions === 'boolean'
              ? val.allowSellSubmissions
              : DEFAULT_ACCOUNTS_CONFIG.allowSellSubmissions,
          showSoldListings:
            typeof val.showSoldListings === 'boolean'
              ? val.showSoldListings
              : DEFAULT_ACCOUNTS_CONFIG.showSoldListings,
          whatsappNumber:
            typeof val.whatsappNumber === 'string' && val.whatsappNumber.replace(/\D/g, '').length >= 9
              ? val.whatsappNumber.replace(/\D/g, '')
              : DEFAULT_ACCOUNTS_CONFIG.whatsappNumber,
          paymentMethods: {
            shadow_wallet: typeof pm.shadow_wallet === 'boolean' ? pm.shadow_wallet : true,
            bank_transfer: typeof pm.bank_transfer === 'boolean' ? pm.bank_transfer : true,
            ez_cash: typeof pm.ez_cash === 'boolean' ? pm.ez_cash : true,
            dialog_pay: typeof pm.dialog_pay === 'boolean' ? pm.dialog_pay : false,
          },
          disclaimerText:
            typeof val.disclaimerText === 'string' && val.disclaimerText.trim()
              ? val.disclaimerText.trim().slice(0, 500)
              : DEFAULT_ACCOUNTS_CONFIG.disclaimerText,
          updatedAt: data.updated_at || new Date().toISOString(),
        };
        inMemoryConfig = merged;
        return merged;
      }
    } catch (err) {
      console.warn('[Accounts] Config load fallback:', err);
    }
  }
  return inMemoryConfig;
}

export async function updateAccountsConfig(
  updates: Partial<AccountsMarketplaceConfig>
): Promise<AccountsMarketplaceConfig> {
  const current = await getAccountsConfig();
  const nowIso = new Date().toISOString();
  const next: AccountsMarketplaceConfig = {
    ...current,
    ...updates,
    paymentMethods: {
      ...current.paymentMethods,
      ...(updates.paymentMethods || {}),
    },
    updatedAt: nowIso,
  };
  inMemoryConfig = next;

  const supabase = getAccountsAdminSupabase();
  if (supabase) {
    await supabase.from('pricing_settings').upsert(
      {
        setting_key: 'ff_accounts_config',
        setting_value: {
          storefrontEnabled: next.storefrontEnabled,
          checkoutMode: next.checkoutMode,
          allowSellSubmissions: next.allowSellSubmissions,
          showSoldListings: next.showSoldListings,
          whatsappNumber: next.whatsappNumber,
          paymentMethods: next.paymentMethods,
          disclaimerText: next.disclaimerText,
        },
        updated_at: nowIso,
      },
      { onConflict: 'setting_key' }
    );
  }
  return next;
}

// =============================================================================
// ACCOUNT LISTINGS
// =============================================================================
export async function listAccountListings(options?: {
  includeDrafts?: boolean;
  includeSold?: boolean;
}): Promise<AccountListing[]> {
  const includeDrafts = options?.includeDrafts ?? false;
  const includeSold = options?.includeSold ?? true;
  const supabase = getAccountsAdminSupabase();

  let items: AccountListing[] | null = null;
  if (supabase) {
    const { data, error } = await supabase
      .from('account_listings')
      .select('*')
      .order('is_featured', { ascending: false })
      .order('created_at', { ascending: false });

    if (!error && data) {
      items = (data as any[]).map((r) => ({
        ...r,
        price_lkr: Number(r.price_lkr || 0),
        original_price_lkr: r.original_price_lkr !== null ? Number(r.original_price_lkr) : null,
        buying_cost_lkr: Number(r.buying_cost_lkr || 0),
        images: Array.isArray(r.images) ? r.images : [],
      }));
    } else if (error && !isMissingTableError(error, 'account_listings')) {
      console.warn('[Accounts] listAccountListings error:', error.message);
    }
  }

  if (items === null) {
    inMemoryListings = await readSettingArray<AccountListing>(
      supabase,
      'ff_accounts_listings_store',
      inMemoryListings
    );
    items = [...inMemoryListings].sort((a, b) => {
      if (a.is_featured !== b.is_featured) return a.is_featured ? -1 : 1;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }

  return items.filter((item) => {
    if (!includeDrafts && item.status === 'draft') return false;
    if (!includeSold && item.status === 'sold') return false;
    return true;
  });
}

export async function getAccountListingById(id: string): Promise<AccountListing | null> {
  const clean = String(id || '').trim();
  if (!clean) return null;
  const supabase = getAccountsAdminSupabase();

  if (supabase) {
    const { data, error } = await supabase
      .from('account_listings')
      .select('*')
      .eq('id', clean)
      .maybeSingle();
    if (!error) {
      if (!data) return null;
      return {
        ...(data as any),
        price_lkr: Number(data.price_lkr || 0),
        original_price_lkr: data.original_price_lkr !== null ? Number(data.original_price_lkr) : null,
        buying_cost_lkr: Number(data.buying_cost_lkr || 0),
        images: Array.isArray(data.images) ? data.images : [],
      };
    }
    if (!isMissingTableError(error, 'account_listings')) {
      console.warn('[Accounts] getAccountListingById error:', error.message);
      return null;
    }
  }

  const fallback = await readSettingArray<AccountListing>(
    supabase,
    'ff_accounts_listings_store',
    inMemoryListings
  );
  inMemoryListings = fallback;
  return fallback.find((l) => l.id === clean || l.listing_code === clean) || null;
}

export async function createAccountListing(
  input: Omit<AccountListing, 'id' | 'listing_code' | 'created_at' | 'updated_at'> & {
    listing_code?: string;
  }
): Promise<AccountListing> {
  const nowIso = new Date().toISOString();
  const record: AccountListing = {
    id: crypto.randomUUID(),
    ...input,
    listing_code: (input.listing_code || generateListingCode()).toUpperCase(),
    created_at: nowIso,
    updated_at: nowIso,
  };

  const supabase = getAccountsAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('account_listings')
      .insert([record])
      .select()
      .single();
    if (!error && data) {
      return {
        ...(data as any),
        price_lkr: Number(data.price_lkr || 0),
        original_price_lkr: data.original_price_lkr !== null ? Number(data.original_price_lkr) : null,
        buying_cost_lkr: Number(data.buying_cost_lkr || 0),
        images: Array.isArray(data.images) ? data.images : [],
      };
    }
    if (error && !isMissingTableError(error, 'account_listings')) {
      throw new Error(error.message);
    }
  }

  const existing = await readSettingArray<AccountListing>(
    supabase,
    'ff_accounts_listings_store',
    inMemoryListings
  );
  inMemoryListings = [record, ...existing];
  await writeSettingArray(supabase, 'ff_accounts_listings_store', inMemoryListings);
  return record;
}

export async function updateAccountListing(
  id: string,
  updates: Partial<AccountListing>
): Promise<AccountListing | null> {
  const nowIso = new Date().toISOString();
  const patch: Partial<AccountListing> = { ...updates, updated_at: nowIso };
  if (updates.status === 'sold' && !updates.sold_at) {
    patch.sold_at = nowIso;
  }

  const supabase = getAccountsAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('account_listings')
      .update(patch)
      .eq('id', id)
      .select()
      .maybeSingle();
    if (!error && data) {
      return {
        ...(data as any),
        price_lkr: Number(data.price_lkr || 0),
        original_price_lkr: data.original_price_lkr !== null ? Number(data.original_price_lkr) : null,
        buying_cost_lkr: Number(data.buying_cost_lkr || 0),
        images: Array.isArray(data.images) ? data.images : [],
      };
    }
    if (error && !isMissingTableError(error, 'account_listings')) {
      throw new Error(error.message);
    }
  }

  const existing = await readSettingArray<AccountListing>(
    supabase,
    'ff_accounts_listings_store',
    inMemoryListings
  );
  let updated: AccountListing | null = null;
  const next = existing.map((l) => {
    if (l.id === id) {
      updated = { ...l, ...patch };
      return updated;
    }
    return l;
  });
  if (updated) {
    inMemoryListings = next;
    await writeSettingArray(supabase, 'ff_accounts_listings_store', next);
  }
  return updated;
}

export async function deleteAccountListing(id: string): Promise<boolean> {
  const supabase = getAccountsAdminSupabase();
  if (supabase) {
    const { error } = await supabase.from('account_listings').delete().eq('id', id);
    if (!error) return true;
    if (!isMissingTableError(error, 'account_listings')) {
      throw new Error(error.message);
    }
  }

  const existing = await readSettingArray<AccountListing>(
    supabase,
    'ff_accounts_listings_store',
    inMemoryListings
  );
  const next = existing.filter((l) => l.id !== id);
  inMemoryListings = next;
  await writeSettingArray(supabase, 'ff_accounts_listings_store', next);
  return true;
}

/**
 * Atomically transitions a listing from 'available' -> 'reserved' so two concurrent buyers
 * can never reserve or purchase the exact same Free Fire account.
 */
export async function reserveAccountListingAtomic(listingId: string): Promise<AccountListing | null> {
  if (inFlightListingLocks.has(listingId)) return null;
  inFlightListingLocks.add(listingId);

  try {
    const nowIso = new Date().toISOString();
    const supabase = getAccountsAdminSupabase();
    if (supabase) {
      const { data, error } = await supabase
        .from('account_listings')
        .update({ status: 'reserved', updated_at: nowIso })
        .eq('id', listingId)
        .eq('status', 'available')
        .select()
        .maybeSingle();

      if (!error) {
        if (!data) return null;
        return {
          ...(data as any),
          price_lkr: Number(data.price_lkr || 0),
          original_price_lkr: data.original_price_lkr !== null ? Number(data.original_price_lkr) : null,
          buying_cost_lkr: Number(data.buying_cost_lkr || 0),
          images: Array.isArray(data.images) ? data.images : [],
        };
      }
      if (!isMissingTableError(error, 'account_listings')) {
        console.warn('[Accounts] reserveAccountListingAtomic error:', error.message);
        return null;
      }
    }

    const existing = await readSettingArray<AccountListing>(
      supabase,
      'ff_accounts_listings_store',
      inMemoryListings
    );
    const target = existing.find((l) => l.id === listingId);
    if (!target || target.status !== 'available') return null;

    const reserved: AccountListing = { ...target, status: 'reserved', updated_at: nowIso };
    const next = existing.map((l) => (l.id === listingId ? reserved : l));
    inMemoryListings = next;
    await writeSettingArray(supabase, 'ff_accounts_listings_store', next);
    return reserved;
  } finally {
    inFlightListingLocks.delete(listingId);
  }
}

export async function releaseAccountListing(listingId: string): Promise<void> {
  const listing = await getAccountListingById(listingId);
  if (listing && listing.status === 'reserved') {
    await updateAccountListing(listingId, { status: 'available' });
  }
}

// =============================================================================
// ACCOUNT ORDERS
// =============================================================================
export async function listAccountOrders(userId?: string): Promise<AccountOrder[]> {
  const supabase = getAccountsAdminSupabase();
  if (supabase) {
    let query = supabase
      .from('account_orders')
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
        buying_cost_lkr: Number(r.buying_cost_lkr || 0),
      }));
    }
    if (error && !isMissingTableError(error, 'account_orders')) {
      console.warn('[Accounts] listAccountOrders error:', error.message);
    }
  }

  const fallback = await readSettingArray<AccountOrder>(
    supabase,
    'ff_accounts_orders_store',
    inMemoryOrders
  );
  inMemoryOrders = fallback;
  return userId ? fallback.filter((o) => o.user_id === userId) : fallback;
}

export async function getAccountOrderById(id: string): Promise<AccountOrder | null> {
  const supabase = getAccountsAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('account_orders')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (!error) return (data as AccountOrder) || null;
    if (!isMissingTableError(error, 'account_orders')) return null;
  }
  const fallback = await readSettingArray<AccountOrder>(
    supabase,
    'ff_accounts_orders_store',
    inMemoryOrders
  );
  return fallback.find((o) => o.id === id) || null;
}

export async function findAccountOrderByTxId(txId: string): Promise<AccountOrder | null> {
  const clean = String(txId || '').trim();
  if (!clean) return null;
  const supabase = getAccountsAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('account_orders')
      .select('*')
      .eq('payment_tx_id', clean)
      .limit(1)
      .maybeSingle();
    if (!error) return (data as AccountOrder) || null;
    if (!isMissingTableError(error, 'account_orders')) return null;
  }
  const fallback = await readSettingArray<AccountOrder>(
    supabase,
    'ff_accounts_orders_store',
    inMemoryOrders
  );
  return fallback.find((o) => o.payment_tx_id === clean) || null;
}

export async function createAccountOrder(
  input: Omit<AccountOrder, 'id' | 'order_code' | 'created_at' | 'updated_at'>
): Promise<AccountOrder> {
  const nowIso = new Date().toISOString();
  const record: AccountOrder = {
    id: crypto.randomUUID(),
    order_code: generateAccountOrderCode(),
    ...input,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const supabase = getAccountsAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('account_orders')
      .insert([record])
      .select()
      .single();
    if (!error && data) return data as AccountOrder;
    if (error && !isMissingTableError(error, 'account_orders')) {
      throw new Error(error.message);
    }
  }

  const existing = await readSettingArray<AccountOrder>(
    supabase,
    'ff_accounts_orders_store',
    inMemoryOrders
  );
  inMemoryOrders = [record, ...existing];
  await writeSettingArray(supabase, 'ff_accounts_orders_store', inMemoryOrders);
  return record;
}

export async function updateAccountOrder(
  id: string,
  updates: Partial<AccountOrder>
): Promise<AccountOrder | null> {
  const nowIso = new Date().toISOString();
  const patch: Partial<AccountOrder> = { ...updates, updated_at: nowIso };
  if (updates.status === 'delivered' && !updates.delivered_at) {
    patch.delivered_at = nowIso;
  }

  const supabase = getAccountsAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('account_orders')
      .update(patch)
      .eq('id', id)
      .select()
      .maybeSingle();
    if (!error && data) return data as AccountOrder;
    if (error && !isMissingTableError(error, 'account_orders')) {
      throw new Error(error.message);
    }
  }

  const existing = await readSettingArray<AccountOrder>(
    supabase,
    'ff_accounts_orders_store',
    inMemoryOrders
  );
  let updated: AccountOrder | null = null;
  const next = existing.map((o) => {
    if (o.id === id) {
      updated = { ...o, ...patch };
      return updated;
    }
    return o;
  });
  if (updated) {
    inMemoryOrders = next;
    await writeSettingArray(supabase, 'ff_accounts_orders_store', next);
  }
  return updated;
}

export async function refundAccountOrderToWallet(
  userId: string,
  amountLkr: number,
  description: string
): Promise<{ success: boolean; newBalance?: number }> {
  const supabase = getAccountsAdminSupabase();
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

// =============================================================================
// CUSTOMER "SELL YOUR ACCOUNT" SUBMISSIONS
// =============================================================================
export async function listAccountSubmissions(userId?: string): Promise<AccountSubmission[]> {
  const supabase = getAccountsAdminSupabase();
  if (supabase) {
    let query = supabase
      .from('account_submissions')
      .select('*')
      .order('created_at', { ascending: false });
    if (userId) query = query.eq('user_id', userId);
    const { data, error } = await query;
    if (!error && data) {
      return (data as any[]).map((r) => ({
        ...r,
        expected_price_lkr: Number(r.expected_price_lkr || 0),
        images: Array.isArray(r.images) ? r.images : [],
      }));
    }
    if (error && !isMissingTableError(error, 'account_submissions')) {
      console.warn('[Accounts] listAccountSubmissions error:', error.message);
    }
  }

  const fallback = await readSettingArray<AccountSubmission>(
    supabase,
    'ff_accounts_submissions_store',
    inMemorySubmissions
  );
  inMemorySubmissions = fallback;
  return userId ? fallback.filter((s) => s.user_id === userId) : fallback;
}

export async function getAccountSubmissionById(id: string): Promise<AccountSubmission | null> {
  const supabase = getAccountsAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('account_submissions')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (!error) return (data as AccountSubmission) || null;
    if (!isMissingTableError(error, 'account_submissions')) return null;
  }
  const fallback = await readSettingArray<AccountSubmission>(
    supabase,
    'ff_accounts_submissions_store',
    inMemorySubmissions
  );
  return fallback.find((s) => s.id === id) || null;
}

export async function createAccountSubmission(
  input: Omit<AccountSubmission, 'id' | 'status' | 'converted_listing_id' | 'admin_feedback' | 'created_at' | 'updated_at'>
): Promise<AccountSubmission> {
  const nowIso = new Date().toISOString();
  const record: AccountSubmission = {
    id: crypto.randomUUID(),
    ...input,
    status: 'pending',
    converted_listing_id: null,
    admin_feedback: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const supabase = getAccountsAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('account_submissions')
      .insert([record])
      .select()
      .single();
    if (!error && data) return data as AccountSubmission;
    if (error && !isMissingTableError(error, 'account_submissions')) {
      throw new Error(error.message);
    }
  }

  const existing = await readSettingArray<AccountSubmission>(
    supabase,
    'ff_accounts_submissions_store',
    inMemorySubmissions
  );
  inMemorySubmissions = [record, ...existing];
  await writeSettingArray(supabase, 'ff_accounts_submissions_store', inMemorySubmissions);
  return record;
}

export async function updateAccountSubmission(
  id: string,
  updates: Partial<AccountSubmission>
): Promise<AccountSubmission | null> {
  const nowIso = new Date().toISOString();
  const patch = { ...updates, updated_at: nowIso };
  const supabase = getAccountsAdminSupabase();

  if (supabase) {
    const { data, error } = await supabase
      .from('account_submissions')
      .update(patch)
      .eq('id', id)
      .select()
      .maybeSingle();
    if (!error && data) return data as AccountSubmission;
    if (error && !isMissingTableError(error, 'account_submissions')) {
      throw new Error(error.message);
    }
  }

  const existing = await readSettingArray<AccountSubmission>(
    supabase,
    'ff_accounts_submissions_store',
    inMemorySubmissions
  );
  let updated: AccountSubmission | null = null;
  const next = existing.map((s) => {
    if (s.id === id) {
      updated = { ...s, ...patch };
      return updated;
    }
    return s;
  });
  if (updated) {
    inMemorySubmissions = next;
    await writeSettingArray(supabase, 'ff_accounts_submissions_store', next);
  }
  return updated;
}

// =============================================================================
// ISOLATED ACCOUNTS METRICS (Separate from Top-Ups & Likes)
// =============================================================================
export function computeAccountMetrics(
  listings: AccountListing[],
  orders: AccountOrder[],
  submissions: AccountSubmission[]
) {
  let availableCount = 0;
  let reservedCount = 0;
  let soldCount = 0;
  let availableInventoryValueLkr = 0;

  for (const l of listings) {
    if (l.status === 'available') {
      availableCount += 1;
      availableInventoryValueLkr += Number(l.price_lkr || 0);
    } else if (l.status === 'reserved') {
      reservedCount += 1;
    } else if (l.status === 'sold') {
      soldCount += 1;
    }
  }

  let totalSalesLkr = 0;
  let totalBuyingCostLkr = 0;
  let deliveredCount = 0;
  let pendingOrdersCount = 0;

  for (const o of orders) {
    if (o.status === 'delivered') {
      deliveredCount += 1;
      totalSalesLkr += Number(o.subtotal_lkr || o.amount_lkr || 0);
      totalBuyingCostLkr += Number(o.buying_cost_lkr || 0);
    } else if (o.status === 'pending' || o.status === 'proof_submitted' || o.status === 'reserved') {
      pendingOrdersCount += 1;
    }
  }

  const netProfitLkr = Number((totalSalesLkr - totalBuyingCostLkr).toFixed(2));
  const marginPercent = totalSalesLkr > 0 ? Number(((netProfitLkr / totalSalesLkr) * 100).toFixed(1)) : 0;
  const pendingSubmissionsCount = submissions.filter((s) => s.status === 'pending').length;

  return {
    totalListings: listings.length,
    availableCount,
    reservedCount,
    soldCount,
    availableInventoryValueLkr: Number(availableInventoryValueLkr.toFixed(2)),
    totalOrders: orders.length,
    deliveredCount,
    pendingOrdersCount,
    totalSalesLkr: Number(totalSalesLkr.toFixed(2)),
    totalBuyingCostLkr: Number(totalBuyingCostLkr.toFixed(2)),
    netProfitLkr,
    marginPercent,
    pendingSubmissionsCount,
  };
}
