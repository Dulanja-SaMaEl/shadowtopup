import crypto from 'crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { BankParserRule, DEFAULT_SRI_LANKA_BANK_RULES } from './bankSmsParser';

export type MerchantPlanChannels = 'ezcash_only' | 'bank_only' | 'both';

export interface GatewayDeviceRecord {
  id: string;
  merchant_id: string;
  user_id: string | null;
  device_name: string;
  device_model: string | null;
  android_version: string | null;
  app_version: string | null;
  device_token_hash: string;
  device_secret: string;
  enabled_ezcash: boolean;
  enabled_bank: boolean;
  battery_percent: number | null;
  is_charging: boolean;
  network_type: string | null;
  total_synced: number;
  last_heartbeat_at: string | null;
  last_sync_at: string | null;
  is_revoked: boolean;
  created_at: string;
  updated_at: string;
}

export interface BankPaymentIntent {
  id: string;
  merchant_id: string;
  reference_code: string;
  base_amount_lkr: number;
  expected_amount_lkr: number;
  bank_hint: string | null;
  external_ref: string | null;
  status: 'pending' | 'matched' | 'expired' | 'cancelled';
  matched_receipt_id: string | null;
  matched_at: string | null;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

export interface BankPaymentReceipt {
  id: string;
  merchant_id: string;
  device_id: string | null;
  dedupe_hash: string;
  bank_code: string;
  bank_name: string;
  amount: number;
  reference_code: string | null;
  bank_tx_ref: string | null;
  account_last4: string | null;
  sender_name: string | null;
  sms_sender: string;
  source_channel: 'sms' | 'notification' | 'manual';
  sanitized_message: string | null;
  sms_received_at: string;
  status: 'unclaimed' | 'claimed' | 'revoked';
  claimed_at: string | null;
  claimed_by_ref: string | null;
  matched_intent_id: string | null;
  created_at: string;
}

export interface ShadowPayAppConfig {
  apkDownloadUrl: string;
  latestAppVersion: string;
  releaseNotes: string;
  useUcBotFallback: boolean;
  lowBatteryAlertPercent: number;
  bankRules: BankParserRule[];
  updatedAt: string;
}

export const DEFAULT_SHADOWPAY_APP_CONFIG: ShadowPayAppConfig = {
  apkDownloadUrl: '',
  latestAppVersion: '1.0.2',
  releaseNotes: 'ShadowPay LK v1.0.2 — Doze-proof AlarmManager + WakeLock + 6-hour missed SMS recovery + instant network reconnect sync.',
  useUcBotFallback: false,
  lowBatteryAlertPercent: 20,
  bankRules: DEFAULT_SRI_LANKA_BANK_RULES,
  updatedAt: new Date().toISOString(),
};

let memDevices: GatewayDeviceRecord[] = [];
let memIntents: BankPaymentIntent[] = [];
let memBankReceipts: BankPaymentReceipt[] = [];
let memAppConfig: ShadowPayAppConfig = { ...DEFAULT_SHADOWPAY_APP_CONFIG };

function getAdminSupabase(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || url.includes('your-supabase-project')) return null;
  return createClient(url, key);
}

function isMissingTable(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || msg.includes('could not find the table') || msg.includes('does not exist');
}

async function readSettingList<T>(supabase: SupabaseClient | null, key: string, fallback: T[]): Promise<T[]> {
  if (!supabase) return fallback;
  try {
    const { data, error } = await supabase
      .from('pricing_settings')
      .select('setting_value')
      .eq('setting_key', key)
      .maybeSingle();
    if (!error && Array.isArray(data?.setting_value)) {
      return data.setting_value as T[];
    }
  } catch {}
  return fallback;
}

async function writeSettingList<T>(supabase: SupabaseClient | null, key: string, items: T[]): Promise<void> {
  if (!supabase) return;
  await supabase.from('pricing_settings').upsert(
    {
      setting_key: key,
      setting_value: items.slice(0, 1500),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'setting_key' }
  );
}

export function hashDeviceToken(rawToken: string): string {
  return crypto.createHash('sha256').update(String(rawToken || '').trim()).digest('hex');
}

export function generateDeviceCredentials() {
  const rawToken = `spd_${crypto.randomBytes(24).toString('hex')}`;
  const tokenHash = hashDeviceToken(rawToken);
  const deviceSecret = crypto.randomBytes(32).toString('hex');
  return { rawToken, tokenHash, deviceSecret };
}

export function verifyHmacSignature(
  rawBody: string,
  timestampHeader: string,
  signatureHeader: string,
  deviceSecret: string
): boolean {
  if (!timestampHeader || !signatureHeader || !deviceSecret) return false;
  const ts = Number(timestampHeader);
  if (!Number.isFinite(ts)) return false;
  // Allow 10-minute clock skew window
  if (Math.abs(Date.now() - ts) > 10 * 60 * 1000) return false;

  const expected = crypto
    .createHmac('sha256', deviceSecret)
    .update(`${timestampHeader}.${rawBody}`)
    .digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(signatureHeader.trim(), 'utf8'));
  } catch {
    return false;
  }
}

export function generateBankReferenceCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Ambiguous 0/O/1/I excluded
  let out = 'SP';
  for (let i = 0; i < 5; i++) {
    out += chars[crypto.randomInt(0, chars.length)];
  }
  return out;
}

export function isDeviceOnline(device: Pick<GatewayDeviceRecord, 'last_heartbeat_at' | 'is_revoked'>): boolean {
  if (device.is_revoked || !device.last_heartbeat_at) return false;
  const ageMs = Date.now() - new Date(device.last_heartbeat_at).getTime();
  return Number.isFinite(ageMs) && ageMs <= 12 * 60 * 1000; // Online if pinged in last 12 min
}

export interface GatewayDebugLogEntry {
  at: string;
  device_name: string;
  sender: string;
  status: string;
  kind?: string;
  amount?: number;
  reference?: string | null;
  reason?: string;
  message_preview: string;
}

export async function getGatewayDebugLogs(): Promise<GatewayDebugLogEntry[]> {
  const supabase = getAdminSupabase();
  return readSettingList<GatewayDebugLogEntry>(supabase, 'shadowpay_debug_logs', []);
}

export async function appendGatewayDebugLogs(entries: GatewayDebugLogEntry[]): Promise<void> {
  if (!entries.length) return;
  const supabase = getAdminSupabase();
  if (!supabase) return;
  try {
    const existing = await readSettingList<GatewayDebugLogEntry>(supabase, 'shadowpay_debug_logs', []);
    const merged = [...entries, ...existing].slice(0, 40);
    await supabase.from('pricing_settings').upsert(
      {
        setting_key: 'shadowpay_debug_logs',
        setting_value: merged,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'setting_key' }
    );
  } catch {}
}

// =============================================================================
// APP CONFIG & REMOTE SRI LANKAN BANK PARSER RULES
// =============================================================================
function mergeDefaultSenderIds(savedRules: BankParserRule[]): BankParserRule[] {
  const defaultByCode = new Map(DEFAULT_SRI_LANKA_BANK_RULES.map((r) => [r.code, r]));
  return savedRules.map((rule) => {
    const def = defaultByCode.get(rule.code);
    if (!def) return rule;
    const mergedSenders = Array.from(new Set([...rule.senderIds, ...def.senderIds]));
    return { ...rule, senderIds: mergedSenders };
  });
}

export async function getShadowPayAppConfig(): Promise<ShadowPayAppConfig> {
  const supabase = getAdminSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('pricing_settings')
        .select('*')
        .eq('setting_key', 'shadowpay_app_config')
        .maybeSingle();
      if (!error && data?.setting_value) {
        const v = data.setting_value as any;
        memAppConfig = {
          apkDownloadUrl: typeof v.apkDownloadUrl === 'string' ? v.apkDownloadUrl.trim() : '',
          latestAppVersion: typeof v.latestAppVersion === 'string' && v.latestAppVersion.trim() ? v.latestAppVersion.trim() : '1.0.2',
          releaseNotes: typeof v.releaseNotes === 'string' ? v.releaseNotes.trim() : DEFAULT_SHADOWPAY_APP_CONFIG.releaseNotes,
          useUcBotFallback: v.useUcBotFallback === true, // Default OFF so ShadowPay permanent DB never throws UCBot errors!
          lowBatteryAlertPercent:
            typeof v.lowBatteryAlertPercent === 'number' && Number.isFinite(v.lowBatteryAlertPercent)
              ? Math.max(5, Math.min(50, Math.round(v.lowBatteryAlertPercent)))
              : 20,
          bankRules:
            Array.isArray(v.bankRules) && v.bankRules.length > 0
              ? mergeDefaultSenderIds(v.bankRules)
              : DEFAULT_SRI_LANKA_BANK_RULES,
          updatedAt: data.updated_at || new Date().toISOString(),
        };
        return memAppConfig;
      }
    } catch {}
  }
  return memAppConfig;
}

export async function updateShadowPayAppConfig(updates: Partial<ShadowPayAppConfig>): Promise<ShadowPayAppConfig> {
  const current = await getShadowPayAppConfig();
  const nowIso = new Date().toISOString();
  const next: ShadowPayAppConfig = {
    ...current,
    ...updates,
    updatedAt: nowIso,
  };
  memAppConfig = next;
  const supabase = getAdminSupabase();
  if (supabase) {
    await supabase.from('pricing_settings').upsert(
      {
        setting_key: 'shadowpay_app_config',
        setting_value: {
          apkDownloadUrl: next.apkDownloadUrl,
          latestAppVersion: next.latestAppVersion,
          releaseNotes: next.releaseNotes,
          useUcBotFallback: next.useUcBotFallback,
          lowBatteryAlertPercent: next.lowBatteryAlertPercent,
          bankRules: next.bankRules,
        },
        updated_at: nowIso,
      },
      { onConflict: 'setting_key' }
    );
  }
  return next;
}

// =============================================================================
// GATEWAY DEVICES
// =============================================================================
export async function listGatewayDevices(merchantId?: string): Promise<GatewayDeviceRecord[]> {
  const supabase = getAdminSupabase();
  if (supabase) {
    let q = supabase.from('gateway_devices').select('*').order('created_at', { ascending: false });
    if (merchantId) q = q.eq('merchant_id', merchantId);
    const { data, error } = await q;
    if (!error && data) return data as GatewayDeviceRecord[];
    if (error && !isMissingTable(error)) console.warn('[ShadowPay] listDevices error:', error.message);
  }
  const fb = await readSettingList<GatewayDeviceRecord>(supabase, 'shadowpay_devices_store', memDevices);
  memDevices = fb;
  return merchantId ? fb.filter((d) => d.merchant_id === merchantId) : fb;
}

export async function findDeviceByRawToken(rawToken: string): Promise<GatewayDeviceRecord | null> {
  const hash = hashDeviceToken(rawToken);
  const supabase = getAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('gateway_devices')
      .select('*')
      .eq('device_token_hash', hash)
      .maybeSingle();
    if (!error) return (data as GatewayDeviceRecord) || null;
    if (!isMissingTable(error)) return null;
  }
  const fb = await readSettingList<GatewayDeviceRecord>(supabase, 'shadowpay_devices_store', memDevices);
  memDevices = fb;
  return fb.find((d) => d.device_token_hash === hash) || null;
}

export async function createGatewayDevice(input: {
  merchantId: string;
  userId?: string | null;
  deviceName: string;
  deviceModel?: string | null;
  androidVersion?: string | null;
  appVersion?: string | null;
  enabledEzcash: boolean;
  enabledBank: boolean;
}): Promise<{ device: GatewayDeviceRecord; rawToken: string; deviceSecret: string }> {
  const { rawToken, tokenHash, deviceSecret } = generateDeviceCredentials();
  const nowIso = new Date().toISOString();
  const record: GatewayDeviceRecord = {
    id: crypto.randomUUID(),
    merchant_id: input.merchantId,
    user_id: input.userId || null,
    device_name: (input.deviceName || 'Android Device').trim().slice(0, 80),
    device_model: input.deviceModel ? input.deviceModel.trim().slice(0, 80) : null,
    android_version: input.androidVersion ? input.androidVersion.trim().slice(0, 40) : null,
    app_version: input.appVersion ? input.appVersion.trim().slice(0, 30) : '1.0.0',
    device_token_hash: tokenHash,
    device_secret: deviceSecret,
    enabled_ezcash: input.enabledEzcash,
    enabled_bank: input.enabledBank,
    battery_percent: null,
    is_charging: false,
    network_type: null,
    total_synced: 0,
    last_heartbeat_at: nowIso,
    last_sync_at: null,
    is_revoked: false,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const supabase = getAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase.from('gateway_devices').insert([record]).select().single();
    if (!error && data) {
      return { device: data as GatewayDeviceRecord, rawToken, deviceSecret };
    }
    if (error && !isMissingTable(error)) throw new Error(error.message);
  }

  const fb = await readSettingList<GatewayDeviceRecord>(supabase, 'shadowpay_devices_store', memDevices);
  memDevices = [record, ...fb];
  await writeSettingList(supabase, 'shadowpay_devices_store', memDevices);
  return { device: record, rawToken, deviceSecret };
}

export async function updateGatewayDevice(
  deviceId: string,
  updates: Partial<GatewayDeviceRecord>
): Promise<GatewayDeviceRecord | null> {
  const nowIso = new Date().toISOString();
  const patch = { ...updates, updated_at: nowIso };
  const supabase = getAdminSupabase();

  if (supabase) {
    const { data, error } = await supabase
      .from('gateway_devices')
      .update(patch)
      .eq('id', deviceId)
      .select()
      .maybeSingle();
    if (!error && data) return data as GatewayDeviceRecord;
    if (error && !isMissingTable(error)) return null;
  }

  const fb = await readSettingList<GatewayDeviceRecord>(supabase, 'shadowpay_devices_store', memDevices);
  let updated: GatewayDeviceRecord | null = null;
  const next = fb.map((d) => {
    if (d.id === deviceId) {
      updated = { ...d, ...patch };
      return updated;
    }
    return d;
  });
  if (updated) {
    memDevices = next;
    await writeSettingList(supabase, 'shadowpay_devices_store', next);
  }
  return updated;
}

export async function deleteGatewayDevice(deviceId: string): Promise<boolean> {
  const supabase = getAdminSupabase();
  if (supabase) {
    const { error } = await supabase.from('gateway_devices').delete().eq('id', deviceId);
    if (!error) return true;
    if (!isMissingTable(error)) return false;
  }
  const fb = await readSettingList<GatewayDeviceRecord>(supabase, 'shadowpay_devices_store', memDevices);
  const next = fb.filter((d) => d.id !== deviceId);
  const removed = next.length !== fb.length;
  if (removed) {
    memDevices = next;
    await writeSettingList(supabase, 'shadowpay_devices_store', next);
  }
  return removed;
}

export async function syncMerchantDevicesChannels(
  merchantId: string,
  allowEzCash: boolean,
  allowBank: boolean
): Promise<void> {
  const nowIso = new Date().toISOString();
  const patch = {
    enabled_ezcash: allowEzCash,
    enabled_bank: allowBank,
    updated_at: nowIso,
  };
  const supabase = getAdminSupabase();
  if (supabase) {
    const { error } = await supabase.from('gateway_devices').update(patch).eq('merchant_id', merchantId);
    if (!error) return;
    if (!isMissingTable(error)) return;
  }
  const fb = await readSettingList<GatewayDeviceRecord>(supabase, 'shadowpay_devices_store', memDevices);
  const next = fb.map((d) => (d.merchant_id === merchantId ? { ...d, ...patch } : d));
  memDevices = next;
  await writeSettingList(supabase, 'shadowpay_devices_store', next);
}

// =============================================================================
// BANK PAYMENT INTENTS (Reference Code + Unique Sub-Amount Auto-Matcher)
// =============================================================================
export async function listBankIntents(merchantId?: string, limit = 150): Promise<BankPaymentIntent[]> {
  const supabase = getAdminSupabase();
  if (supabase) {
    let q = supabase
      .from('bank_payment_intents')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (merchantId) q = q.eq('merchant_id', merchantId);
    const { data, error } = await q;
    if (!error && data) {
      return (data as any[]).map((r) => ({
        ...r,
        base_amount_lkr: Number(r.base_amount_lkr || 0),
        expected_amount_lkr: Number(r.expected_amount_lkr || 0),
      }));
    }
    if (error && !isMissingTable(error)) console.warn('[ShadowPay] listIntents error:', error.message);
  }
  const fb = await readSettingList<BankPaymentIntent>(supabase, 'shadowpay_bank_intents_store', memIntents);
  memIntents = fb;
  return (merchantId ? fb.filter((i) => i.merchant_id === merchantId) : fb).slice(0, limit);
}

/**
 * Creates a pending bank transfer payment intent with:
 * - Short 7-char Reference Code (e.g. SP48K92)
 * - Unique Sub-Amount (e.g. base 1500 -> 1500.37) guaranteed unique among active pending intents
 */
export async function createBankPaymentIntent(input: {
  merchantId: string;
  baseAmountLkr: number;
  bankHint?: string | null;
  externalRef?: string | null;
  ttlMinutes?: number;
  useUniqueCents?: boolean;
}): Promise<BankPaymentIntent> {
  const base = Math.round(Number(input.baseAmountLkr) * 100) / 100;
  const ttl = Math.max(5, Math.min(120, Math.floor(Number(input.ttlMinutes) || 25)));
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const expiresIso = new Date(now + ttl * 60 * 1000).toISOString();

  // Inspect active non-expired intents (and recently matched ones) to guarantee unique expected_amount_lkr
  const existing = await listBankIntents(input.merchantId, 120);
  const recentMatchedCutoff = now - 60 * 60 * 1000;
  const activeAmounts = new Set(
    existing
      .filter(
        (i) =>
          (i.status === 'pending' && new Date(i.expires_at).getTime() > now) ||
          (i.status === 'matched' && new Date(i.matched_at || i.updated_at).getTime() > recentMatchedCutoff)
      )
      .map((i) => Number(i.expected_amount_lkr).toFixed(2))
  );

  let expectedAmount = base;
  if (input.useUniqueCents !== false) {
    // Pick random cents .01..99 not currently in use for this merchant
    for (let tries = 0; tries < 40; tries++) {
      const cents = crypto.randomInt(1, 99) / 100;
      const candidate = Math.round((Math.floor(base) + cents) * 100) / 100;
      if (!activeAmounts.has(candidate.toFixed(2))) {
        expectedAmount = candidate;
        break;
      }
    }
  }

  const record: BankPaymentIntent = {
    id: crypto.randomUUID(),
    merchant_id: input.merchantId,
    reference_code: generateBankReferenceCode(),
    base_amount_lkr: base,
    expected_amount_lkr: expectedAmount,
    bank_hint: input.bankHint ? input.bankHint.trim().slice(0, 60) : null,
    external_ref: input.externalRef ? input.externalRef.trim().slice(0, 120) : null,
    status: 'pending',
    matched_receipt_id: null,
    matched_at: null,
    expires_at: expiresIso,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const supabase = getAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase.from('bank_payment_intents').insert([record]).select().single();
    if (!error && data) {
      return {
        ...(data as any),
        base_amount_lkr: Number(data.base_amount_lkr),
        expected_amount_lkr: Number(data.expected_amount_lkr),
      };
    }
    if (error && !isMissingTable(error)) throw new Error(error.message);
  }

  const fb = await readSettingList<BankPaymentIntent>(supabase, 'shadowpay_bank_intents_store', memIntents);
  memIntents = [record, ...fb];
  await writeSettingList(supabase, 'shadowpay_bank_intents_store', memIntents);
  return record;
}

/**
 * Finds an existing reusable bank intent for the same user + base amount so page refreshes
 * or switching back from a banking app NEVER generate a duplicate reference code or hide a paid transfer!
 * Priority:
 *  1) Already MATCHED intent (within 2 hours) whose matched receipt is still UNCLAIMED
 *  2) Active PENDING intent with at least 2 minutes left before expiry
 */
export async function findReusableBankIntent(input: {
  merchantId: string;
  userEmail: string;
  baseAmountLkr: number;
}): Promise<{
  intent: BankPaymentIntent;
  matchedReceipt: BankPaymentReceipt | null;
} | null> {
  const cleanEmail = String(input.userEmail || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  const targetBase = Math.round(Number(input.baseAmountLkr) * 100) / 100;
  if (!Number.isFinite(targetBase) || targetBase <= 0) return null;

  const now = Date.now();
  const matchedLookbackMs = 2 * 60 * 60 * 1000; // 2 hours
  const minRemainingPendingMs = 2 * 60 * 1000;  // 2 minutes left

  const [intents, receipts] = await Promise.all([
    listBankIntents(input.merchantId, 150),
    listBankReceipts(input.merchantId, 200),
  ]);

  const userSuffix = `:${cleanEmail}`;
  const userSameAmountIntents = intents.filter((i) => {
    const ext = String(i.external_ref || '').trim().toLowerCase();
    const belongsToUser = ext === cleanEmail || ext.endsWith(userSuffix);
    if (!belongsToUser) return false;
    return Math.abs(Number(i.base_amount_lkr) - targetBase) < 0.01;
  });

  if (userSameAmountIntents.length === 0) return null;

  // Priority 1: Already PAID & MATCHED with an UNCLAIMED receipt (last 2 hours)
  for (const intent of userSameAmountIntents) {
    if (intent.status !== 'matched' || !intent.matched_receipt_id) continue;
    const matchedAtMs = new Date(intent.matched_at || intent.updated_at || intent.created_at).getTime();
    if (now - matchedAtMs > matchedLookbackMs) continue;
    const receipt = receipts.find((r) => r.id === intent.matched_receipt_id) || null;
    if (receipt && receipt.status === 'unclaimed') {
      return { intent, matchedReceipt: receipt };
    }
  }

  // Priority 2: Unexpired PENDING intent for the same amount (at least 2 min left)
  for (const intent of userSameAmountIntents) {
    if (intent.status !== 'pending') continue;
    const expMs = new Date(intent.expires_at).getTime();
    if (expMs - now > minRemainingPendingMs) {
      return { intent, matchedReceipt: null };
    }
  }

  return null;
}

export async function updateBankIntent(
  id: string,
  updates: Partial<BankPaymentIntent>
): Promise<BankPaymentIntent | null> {
  const patch = { ...updates, updated_at: new Date().toISOString() };
  const supabase = getAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('bank_payment_intents')
      .update(patch)
      .eq('id', id)
      .select()
      .maybeSingle();
    if (!error && data) return data as BankPaymentIntent;
    if (error && !isMissingTable(error)) return null;
  }
  const fb = await readSettingList<BankPaymentIntent>(supabase, 'shadowpay_bank_intents_store', memIntents);
  let updated: BankPaymentIntent | null = null;
  const next = fb.map((i) => {
    if (i.id === id) {
      updated = { ...i, ...patch };
      return updated;
    }
    return i;
  });
  if (updated) {
    memIntents = next;
    await writeSettingList(supabase, 'shadowpay_bank_intents_store', next);
  }
  return updated;
}

// =============================================================================
// BANK PAYMENT RECEIPTS (Permanent Storage + Auto-Match Engine)
// =============================================================================
export async function listBankReceipts(merchantId?: string, limit = 300): Promise<BankPaymentReceipt[]> {
  const supabase = getAdminSupabase();
  if (supabase) {
    let q = supabase
      .from('bank_payment_receipts')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (merchantId) q = q.eq('merchant_id', merchantId);
    const { data, error } = await q;
    if (!error && data) {
      return (data as any[]).map((r) => ({ ...r, amount: Number(r.amount || 0) }));
    }
    if (error && !isMissingTable(error)) console.warn('[ShadowPay] listBankReceipts error:', error.message);
  }
  const fb = await readSettingList<BankPaymentReceipt>(supabase, 'shadowpay_bank_receipts_store', memBankReceipts);
  memBankReceipts = fb;
  return (merchantId ? fb.filter((r) => r.merchant_id === merchantId) : fb).slice(0, limit);
}

export async function ingestBankReceipt(input: {
  merchantId: string;
  deviceId?: string | null;
  dedupeHash: string;
  bankCode: string;
  bankName: string;
  amount: number;
  referenceCode?: string | null;
  bankTxRef?: string | null;
  accountLast4?: string | null;
  senderName?: string | null;
  smsSender: string;
  sourceChannel: 'sms' | 'notification' | 'manual';
  sanitizedMessage: string;
  receivedAtIso: string;
}): Promise<{ created: boolean; duplicate: boolean; receipt: BankPaymentReceipt; autoMatchedIntent?: BankPaymentIntent | null }> {
  const nowIso = new Date().toISOString();
  const cleanAmount = Math.round(Number(input.amount) * 100) / 100;
  const cleanRef = input.referenceCode ? input.referenceCode.trim().toUpperCase().slice(0, 32) : null;

  const record: BankPaymentReceipt = {
    id: crypto.randomUUID(),
    merchant_id: input.merchantId,
    device_id: input.deviceId || null,
    dedupe_hash: input.dedupeHash,
    bank_code: input.bankCode.toUpperCase().slice(0, 24),
    bank_name: input.bankName.slice(0, 80),
    amount: cleanAmount,
    reference_code: cleanRef,
    bank_tx_ref: input.bankTxRef ? input.bankTxRef.trim().slice(0, 40) : null,
    account_last4: input.accountLast4 ? input.accountLast4.trim().slice(0, 8) : null,
    sender_name: input.senderName ? input.senderName.trim().slice(0, 80) : null,
    sms_sender: input.smsSender.slice(0, 60),
    source_channel: input.sourceChannel,
    sanitized_message: input.sanitizedMessage.slice(0, 500),
    sms_received_at: input.receivedAtIso || nowIso,
    status: 'unclaimed',
    claimed_at: null,
    claimed_by_ref: null,
    matched_intent_id: null,
    created_at: nowIso,
  };

  const supabase = getAdminSupabase();
  let saved: BankPaymentReceipt | null = null;

  if (supabase) {
    const { data: existing, error: selErr } = await supabase
      .from('bank_payment_receipts')
      .select('*')
      .eq('merchant_id', input.merchantId)
      .eq('dedupe_hash', input.dedupeHash)
      .maybeSingle();

    if (!selErr) {
      if (existing) {
        return {
          created: false,
          duplicate: true,
          receipt: { ...(existing as any), amount: Number(existing.amount || 0) },
        };
      }
      const { data: inserted, error: insErr } = await supabase
        .from('bank_payment_receipts')
        .insert([record])
        .select()
        .single();
      if (!insErr && inserted) {
        saved = { ...(inserted as any), amount: Number(inserted.amount || 0) };
      } else if (insErr?.code === '23505') {
        const { data: dup } = await supabase
          .from('bank_payment_receipts')
          .select('*')
          .eq('merchant_id', input.merchantId)
          .eq('dedupe_hash', input.dedupeHash)
          .maybeSingle();
        return { created: false, duplicate: true, receipt: (dup || record) as BankPaymentReceipt };
      } else if (insErr && !isMissingTable(insErr)) {
        throw new Error(insErr.message);
      }
    }
  }

  if (!saved) {
    const fb = await readSettingList<BankPaymentReceipt>(supabase, 'shadowpay_bank_receipts_store', memBankReceipts);
    const existing = fb.find((r) => r.merchant_id === input.merchantId && r.dedupe_hash === input.dedupeHash);
    if (existing) {
      return { created: false, duplicate: true, receipt: existing };
    }
    memBankReceipts = [record, ...fb];
    await writeSettingList(supabase, 'shadowpay_bank_receipts_store', memBankReceipts);
    saved = record;
  }

  // Automatic 3-Tier Match against active pending bank_payment_intents:
  // Priority 1: Exact Reference Code + Amount >= base
  // Priority 2: Exact Unique Sub-Amount match (works even when bank SMS hides remarks!)
  const intents = await listBankIntents(input.merchantId, 100);
  const nowMs = Date.now();
  const activePending = intents.filter(
    (i) => i.status === 'pending' && new Date(i.expires_at).getTime() > nowMs
  );

  let matchedIntent: BankPaymentIntent | null = null;
  if (cleanRef) {
    matchedIntent =
      activePending.find(
        (i) => i.reference_code.toUpperCase() === cleanRef && cleanAmount >= Number(i.base_amount_lkr)
      ) || null;
  }
  if (!matchedIntent) {
    matchedIntent =
      activePending.find(
        (i) => Math.abs(Number(i.expected_amount_lkr) - cleanAmount) < 0.005
      ) || null;
  }

  if (matchedIntent) {
    await updateBankIntent(matchedIntent.id, {
      status: 'matched',
      matched_receipt_id: saved.id,
      matched_at: nowIso,
    });
    await updateBankReceipt(saved.id, {
      matched_intent_id: matchedIntent.id,
      reference_code: saved.reference_code || matchedIntent.reference_code,
    });
    saved = {
      ...saved,
      matched_intent_id: matchedIntent.id,
      reference_code: saved.reference_code || matchedIntent.reference_code,
    };
  }

  return { created: true, duplicate: false, receipt: saved, autoMatchedIntent: matchedIntent };
}

export async function updateBankReceipt(
  id: string,
  updates: Partial<BankPaymentReceipt>
): Promise<BankPaymentReceipt | null> {
  const supabase = getAdminSupabase();
  if (supabase) {
    const { data, error } = await supabase
      .from('bank_payment_receipts')
      .update(updates)
      .eq('id', id)
      .select()
      .maybeSingle();
    if (!error && data) return { ...(data as any), amount: Number(data.amount || 0) };
    if (error && !isMissingTable(error)) return null;
  }
  const fb = await readSettingList<BankPaymentReceipt>(supabase, 'shadowpay_bank_receipts_store', memBankReceipts);
  let updated: BankPaymentReceipt | null = null;
  const next = fb.map((r) => {
    if (r.id === id) {
      updated = { ...r, ...updates };
      return updated;
    }
    return r;
  });
  if (updated) {
    memBankReceipts = next;
    await writeSettingList(supabase, 'shadowpay_bank_receipts_store', next);
  }
  return updated;
}

/**
 * Verifies & atomically claims a Bank Transfer by Reference Code, Bank TX Ref, or Exact Unique Amount.
 */
export async function verifyAndClaimBankReceipt(input: {
  merchantId: string;
  referenceCode?: string | null;
  exactAmount?: number | null;
  minAmount?: number | null;
  claimedByRef?: string | null;
  dryRun?: boolean;
}) {
  const cleanRef = input.referenceCode ? input.referenceCode.trim().toUpperCase() : '';
  const exactAmt = input.exactAmount !== undefined && input.exactAmount !== null ? Number(input.exactAmount) : null;
  const minAmt = input.minAmount !== undefined && input.minAmount !== null ? Number(input.minAmount) : null;

  if (!cleanRef && (exactAmt === null || !Number.isFinite(exactAmt) || exactAmt <= 0)) {
    return {
      success: false,
      status: 'error',
      message: 'Provide either a Bank Reference Code / TX Ref or an Exact Unique Amount (LKR).',
    };
  }

  const receipts = await listBankReceipts(input.merchantId, 500);
  const intents = cleanRef ? await listBankIntents(input.merchantId, 200) : [];

  // 1. Check if referenceCode matches an already-matched bank intent
  let targetReceipt: BankPaymentReceipt | null = null;
  if (cleanRef) {
    const matchedIntent = intents.find(
      (i) => i.reference_code.toUpperCase() === cleanRef && i.matched_receipt_id
    );
    if (matchedIntent?.matched_receipt_id) {
      targetReceipt = receipts.find((r) => r.id === matchedIntent.matched_receipt_id) || null;
    }
    if (!targetReceipt) {
      targetReceipt =
        receipts.find(
          (r) =>
            (r.reference_code && r.reference_code.toUpperCase() === cleanRef) ||
            (r.bank_tx_ref && r.bank_tx_ref.toUpperCase() === cleanRef)
        ) || null;
    }
  }

  // 2. Match by exact unique sub-amount (e.g. 1500.37) if no ref match yet
  if (!targetReceipt && exactAmt !== null && Number.isFinite(exactAmt) && exactAmt > 0) {
    // Prefer unclaimed matching exact amount (newest first)
    targetReceipt =
      receipts.find((r) => r.status === 'unclaimed' && Math.abs(Number(r.amount) - exactAmt) < 0.005) ||
      receipts.find((r) => Math.abs(Number(r.amount) - exactAmt) < 0.005) ||
      null;
  }

  if (!targetReceipt) {
    return {
      success: false,
      status: 'not_found',
      message:
        'No matching bank transfer credit found yet. Please wait 30–60 seconds for the bank SMS/notification to sync and retry.',
    };
  }

  if (targetReceipt.status === 'claimed') {
    return {
      success: false,
      status: 'already_used',
      message: 'This bank transfer has already been verified and claimed.',
      amount: targetReceipt.amount,
      claimed_at: targetReceipt.claimed_at,
    };
  }

  if (targetReceipt.status === 'revoked') {
    return {
      success: false,
      status: 'revoked',
      message: 'This bank receipt was revoked by Admin.',
    };
  }

  const requiredMin = minAmt && minAmt > 0 ? minAmt : exactAmt && exactAmt > 0 ? exactAmt : 0;
  if (requiredMin > 0 && targetReceipt.amount + 0.001 < requiredMin) {
    return {
      success: false,
      status: 'amount_mismatch',
      message: `Insufficient transfer amount: received LKR ${targetReceipt.amount.toFixed(2)}, expected at least LKR ${requiredMin.toFixed(2)}.`,
      amount: targetReceipt.amount,
      expected_amount: requiredMin,
    };
  }

  const nowIso = new Date().toISOString();
  if (input.dryRun) {
    return {
      success: true,
      status: 'success',
      message: 'Bank transfer found and available (Check Only — not claimed yet).',
      transaction: {
        receipt_id: targetReceipt.id,
        bank_code: targetReceipt.bank_code,
        bank_name: targetReceipt.bank_name,
        reference_code: targetReceipt.reference_code,
        bank_tx_ref: targetReceipt.bank_tx_ref,
        amount: targetReceipt.amount,
        currency: 'LKR',
        sender: targetReceipt.sender_name,
        account_last4: targetReceipt.account_last4,
        sms_received_at: targetReceipt.sms_received_at,
        verified_at: nowIso,
      },
    };
  }

  // Atomic conditional claim on SQL (or fallback)
  const claimRef = input.claimedByRef ? input.claimedByRef.trim().slice(0, 120) : null;
  const supabase = getAdminSupabase();
  if (supabase) {
    const { data: claimedRows, error } = await supabase
      .from('bank_payment_receipts')
      .update({
        status: 'claimed',
        claimed_at: nowIso,
        claimed_by_ref: claimRef,
      })
      .eq('id', targetReceipt.id)
      .eq('status', 'unclaimed')
      .select();

    if (!error && (!claimedRows || claimedRows.length === 0)) {
      return {
        success: false,
        status: 'already_used',
        message: 'This bank transfer was just claimed by another request.',
      };
    }
    if (error && isMissingTable(error)) {
      await updateBankReceipt(targetReceipt.id, {
        status: 'claimed',
        claimed_at: nowIso,
        claimed_by_ref: claimRef,
      });
    }
  } else {
    await updateBankReceipt(targetReceipt.id, {
      status: 'claimed',
      claimed_at: nowIso,
      claimed_by_ref: claimRef,
    });
  }

  if (targetReceipt.matched_intent_id) {
    await updateBankIntent(targetReceipt.matched_intent_id, {
      status: 'matched',
      matched_at: nowIso,
    });
  }

  return {
    success: true,
    status: 'success',
    message: 'Bank transfer verified and claimed successfully.',
    transaction: {
      receipt_id: targetReceipt.id,
      bank_code: targetReceipt.bank_code,
      bank_name: targetReceipt.bank_name,
      reference_code: targetReceipt.reference_code,
      bank_tx_ref: targetReceipt.bank_tx_ref,
      amount: targetReceipt.amount,
      currency: 'LKR',
      sender: targetReceipt.sender_name,
      account_last4: targetReceipt.account_last4,
      sms_received_at: targetReceipt.sms_received_at,
      verified_at: nowIso,
    },
  };
}
