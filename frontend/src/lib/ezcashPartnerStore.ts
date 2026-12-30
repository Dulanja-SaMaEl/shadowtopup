import crypto from 'crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { normalizeTrxId } from './ezcashSmsParser';
import { verifyEZCashTransaction } from './ezcashService';
import type { MerchantPlanChannels } from './shadowPayStore';

export type EzCashSourceMode = 'shared_site_feed' | 'sms_forwarder';
export type { MerchantPlanChannels };

export const SITE_EZCASH_NUMBER = process.env.NEXT_PUBLIC_EZCASH_NUMBER || '0765604635';
export const SHADOW_MASTER_MERCHANT_ID = '00000000-0000-0000-0000-000000000001';

export function isShadowMasterMerchant(id?: string | null): boolean {
  return String(id || '').trim() === SHADOW_MASTER_MERCHANT_ID;
}

export function merchantAllowsEzCash(plan?: MerchantPlanChannels | null): boolean {
  return plan !== 'bank_only';
}

export function merchantAllowsBank(plan?: MerchantPlanChannels | null): boolean {
  return plan !== 'ezcash_only';
}

/**
 * Determines which channels a paired Android phone is allowed to sync:
 * - Shadow Store Master Phone always syncs BOTH (0765604635 + store banks).
 * - External client with `bank_only` -> Bank ONLY.
 * - External client with `both` + `shared_site_feed` (uses Shadow Store's eZ Cash number) -> Bank ONLY on their phone!
 * - External client with `both` + `sms_forwarder` (own SIM) -> eZ Cash + Bank.
 * - External client with `ezcash_only` + `sms_forwarder` (own SIM) -> eZ Cash ONLY.
 * - External client with `ezcash_only` + `shared_site_feed` -> Neither (no phone app needed!).
 */
export function getDeviceAllowedChannels(
  merchant: Pick<EzCashApiMerchant, 'id' | 'plan_channels' | 'source_mode'>
): { allowDeviceEzCash: boolean; allowDeviceBank: boolean } {
  const isMaster = isShadowMasterMerchant(merchant.id);
  if (isMaster) {
    return { allowDeviceEzCash: true, allowDeviceBank: true };
  }
  const planAllowsEz = merchantAllowsEzCash(merchant.plan_channels);
  const planAllowsBank = merchantAllowsBank(merchant.plan_channels);
  const allowDeviceEzCash = planAllowsEz && merchant.source_mode !== 'shared_site_feed';
  const allowDeviceBank = planAllowsBank;
  return { allowDeviceEzCash, allowDeviceBank };
}

export interface EzCashApiMerchant {
  id: string;
  name: string;
  owner_contact: string | null;
  ezcash_number: string | null;
  api_key: string;
  ingest_token: string;
  is_active: boolean;
  source_mode: EzCashSourceMode;
  plan_channels: MerchantPlanChannels;
  allow_any_sender: boolean;
  monthly_fee_lkr: number;
  expires_at: string | null;
  total_ingested: number;
  total_verified: number;
  last_sms_at: string | null;
  last_verify_at: string | null;
  assigned_user_id: string | null;
  assigned_user_email: string | null;
  allow_manual_verify: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface PortalUserLinkEntry {
  user_id: string | null;
  email: string | null;
  allow_manual_verify?: boolean;
  plan_channels?: MerchantPlanChannels;
}

export interface EzCashApiReceipt {
  id: string;
  merchant_id: string;
  trx_id: string;
  amount: number;
  sender_phone: string | null;
  sms_sender: string | null;
  raw_message: string | null;
  sms_received_at: string;
  status: 'unclaimed' | 'claimed' | 'revoked';
  claimed_at: string | null;
  claimed_by_ref: string | null;
  created_at: string;
}

export interface VerifyReceiptResult {
  success: boolean;
  status: 'success' | 'already_used' | 'amount_mismatch' | 'not_found' | 'revoked' | 'error';
  message: string;
  transaction?: {
    trx_id: string;
    amount: number;
    currency: 'LKR';
    sender: string | null;
    provider: string;
    sms_received_at: string;
    verified_at: string;
    reference: string | null;
  };
  amount?: number;
  expected_amount?: number;
  claimed_at?: string | null;
}

let inMemoryMerchants: EzCashApiMerchant[] = [];
let inMemoryReceipts: EzCashApiReceipt[] = [];
const inFlightClaims = new Set<string>();

function getAdminSupabase(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || url.includes('your-supabase-project')) return null;
  return createClient(url, key);
}

function isMissingTableError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    (msg.includes('ezcash_api_') && msg.includes('does not exist'))
  );
}

function isMissingColumnError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('source_mode') ||
    msg.includes('plan_channels') ||
    msg.includes('assigned_user_id') ||
    msg.includes('assigned_user_email') ||
    msg.includes('allow_manual_verify')
  );
}

function normalizePlanChannels(val: any): MerchantPlanChannels {
  if (val === 'ezcash_only' || val === 'bank_only' || val === 'both') return val;
  return 'both';
}

function normalizeMerchant(row: any, linkMap?: Record<string, PortalUserLinkEntry>): EzCashApiMerchant {
  const rawMode = row?.source_mode;
  const cleanNum = String(row?.ezcash_number || '').replace(/\D/g, '');
  const siteNum = SITE_EZCASH_NUMBER.replace(/\D/g, '');
  const inferredMode: EzCashSourceMode =
    rawMode === 'sms_forwarder'
      ? 'sms_forwarder'
      : rawMode === 'shared_site_feed'
      ? 'shared_site_feed'
      : !cleanNum || cleanNum.endsWith(siteNum.slice(-9))
      ? 'shared_site_feed'
      : 'sms_forwarder';

  const link = row?.id && linkMap ? linkMap[row.id] : undefined;
  const assignedUserId =
    row?.assigned_user_id !== undefined && row?.assigned_user_id !== null
      ? String(row.assigned_user_id)
      : link?.user_id || null;
  const assignedUserEmail =
    row?.assigned_user_email !== undefined && row?.assigned_user_email !== null
      ? String(row.assigned_user_email).trim().toLowerCase()
      : link?.email
      ? String(link.email).trim().toLowerCase()
      : null;

  const allowManualVerify =
    typeof row?.allow_manual_verify === 'boolean'
      ? row.allow_manual_verify
      : typeof link?.allow_manual_verify === 'boolean'
      ? link.allow_manual_verify
      : true; // Enabled by default for assigned API users (Admin can toggle OFF per client)

  const planChannels: MerchantPlanChannels =
    row?.plan_channels === 'ezcash_only' || row?.plan_channels === 'bank_only' || row?.plan_channels === 'both'
      ? row.plan_channels
      : link?.plan_channels
      ? normalizePlanChannels(link.plan_channels)
      : 'both';

  return {
    ...row,
    source_mode: inferredMode,
    plan_channels: planChannels,
    ezcash_number: row?.ezcash_number || (inferredMode === 'shared_site_feed' ? SITE_EZCASH_NUMBER : null),
    assigned_user_id: assignedUserId,
    assigned_user_email: assignedUserEmail,
    allow_manual_verify: allowManualVerify,
  } as EzCashApiMerchant;
}

async function readPortalUserLinksMap(supabase: SupabaseClient | null): Promise<Record<string, PortalUserLinkEntry>> {
  if (!supabase) return {};
  try {
    const { data, error } = await supabase
      .from('pricing_settings')
      .select('setting_value')
      .eq('setting_key', 'ezcash_portal_user_links')
      .maybeSingle();
    if (!error && data?.setting_value && typeof data.setting_value === 'object' && !Array.isArray(data.setting_value)) {
      return data.setting_value as Record<string, PortalUserLinkEntry>;
    }
  } catch {}
  return {};
}

async function upsertPortalUserLink(
  supabase: SupabaseClient | null,
  merchantId: string,
  link: Partial<PortalUserLinkEntry> | null
): Promise<void> {
  if (!supabase || !merchantId) return;
  try {
    const current = await readPortalUserLinksMap(supabase);
    const next = { ...current };
    if (link === null) {
      delete next[merchantId];
    } else {
      const prev = current[merchantId] || { user_id: null, email: null, allow_manual_verify: true, plan_channels: 'both' as MerchantPlanChannels };
      const merged: PortalUserLinkEntry = {
        user_id: 'user_id' in link ? (link.user_id ? String(link.user_id).trim() : null) : prev.user_id,
        email: 'email' in link ? (link.email ? String(link.email).trim().toLowerCase() : null) : prev.email,
        allow_manual_verify:
          typeof link.allow_manual_verify === 'boolean'
            ? link.allow_manual_verify
            : typeof prev.allow_manual_verify === 'boolean'
            ? prev.allow_manual_verify
            : true,
        plan_channels: link.plan_channels
          ? normalizePlanChannels(link.plan_channels)
          : prev.plan_channels
          ? normalizePlanChannels(prev.plan_channels)
          : 'both',
      };
      next[merchantId] = merged;
    }
    await supabase.from('pricing_settings').upsert(
      {
        setting_key: 'ezcash_portal_user_links',
        setting_value: next,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'setting_key' }
    );
  } catch {}
}

export function generateMerchantApiKey(): string {
  return `ezk_live_${crypto.randomBytes(20).toString('hex')}`;
}

export function generateMerchantIngestToken(): string {
  return `ezin_${crypto.randomBytes(20).toString('hex')}`;
}

export function isMerchantExpired(merchant: EzCashApiMerchant): boolean {
  if (!merchant.expires_at) return false;
  const exp = new Date(merchant.expires_at).getTime();
  return Number.isFinite(exp) && Date.now() > exp;
}

async function readFallback<T>(supabase: SupabaseClient | null, key: string, mem: T[]): Promise<T[]> {
  if (!supabase) return mem;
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
  return mem;
}

async function writeFallback<T>(supabase: SupabaseClient | null, key: string, list: T[]) {
  if (!supabase) return;
  await supabase.from('pricing_settings').upsert(
    {
      setting_key: key,
      setting_value: list,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'setting_key' }
  );
}

export async function listEzCashMerchants(): Promise<{ merchants: EzCashApiMerchant[]; storageMode: 'sql' | 'fallback' }> {
  const supabase = getAdminSupabase();
  const linkMap = await readPortalUserLinksMap(supabase);
  if (supabase) {
    const { data, error } = await supabase
      .from('ezcash_api_merchants')
      .select('*')
      .order('created_at', { ascending: false });
    if (!error && data) {
      return { merchants: data.map((row) => normalizeMerchant(row, linkMap)), storageMode: 'sql' };
    }
    if (error && !isMissingTableError(error)) {
      console.error('[EzCashPartner] listMerchants error:', error.message);
    }
  }
  const fb = await readFallback(supabase, 'ezcash_partner_merchants_store', inMemoryMerchants);
  inMemoryMerchants = fb.map((row) => normalizeMerchant(row, linkMap));
  return { merchants: inMemoryMerchants, storageMode: 'fallback' };
}

export async function getMerchantsByAssignedUser(
  userId: string,
  email?: string | null
): Promise<EzCashApiMerchant[]> {
  const cleanUid = String(userId || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanUid && !cleanEmail) return [];
  const { merchants } = await listEzCashMerchants();
  return merchants.filter((m) => {
    const uidMatch = Boolean(cleanUid && m.assigned_user_id && m.assigned_user_id === cleanUid);
    const emailMatch = Boolean(
      cleanEmail && m.assigned_user_email && m.assigned_user_email.toLowerCase() === cleanEmail
    );
    return uidMatch || emailMatch;
  });
}

export async function getMerchantById(id: string): Promise<EzCashApiMerchant | null> {
  const supabase = getAdminSupabase();
  const linkMap = await readPortalUserLinksMap(supabase);
  if (supabase) {
    const { data, error } = await supabase
      .from('ezcash_api_merchants')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (!error) return data ? normalizeMerchant(data, linkMap) : null;
    if (!isMissingTableError(error)) return null;
  }
  const fb = await readFallback(supabase, 'ezcash_partner_merchants_store', inMemoryMerchants);
  inMemoryMerchants = fb.map((row) => normalizeMerchant(row, linkMap));
  return inMemoryMerchants.find((m) => m.id === id) || null;
}

export async function getMerchantByApiKey(apiKey: string): Promise<EzCashApiMerchant | null> {
  const clean = String(apiKey || '').trim();
  if (!clean) return null;
  const supabase = getAdminSupabase();
  const linkMap = await readPortalUserLinksMap(supabase);
  if (supabase) {
    const { data, error } = await supabase
      .from('ezcash_api_merchants')
      .select('*')
      .eq('api_key', clean)
      .maybeSingle();
    if (!error) return data ? normalizeMerchant(data, linkMap) : null;
    if (!isMissingTableError(error)) return null;
  }
  const fb = await readFallback(supabase, 'ezcash_partner_merchants_store', inMemoryMerchants);
  inMemoryMerchants = fb.map((row) => normalizeMerchant(row, linkMap));
  return inMemoryMerchants.find((m) => m.api_key === clean) || null;
}

export async function getMerchantByIngestToken(token: string): Promise<EzCashApiMerchant | null> {
  const clean = String(token || '').trim();
  if (!clean) return null;
  const supabase = getAdminSupabase();
  const linkMap = await readPortalUserLinksMap(supabase);
  if (supabase) {
    const { data, error } = await supabase
      .from('ezcash_api_merchants')
      .select('*')
      .eq('ingest_token', clean)
      .maybeSingle();
    if (!error) return data ? normalizeMerchant(data, linkMap) : null;
    if (!isMissingTableError(error)) return null;
  }
  const fb = await readFallback(supabase, 'ezcash_partner_merchants_store', inMemoryMerchants);
  inMemoryMerchants = fb.map((row) => normalizeMerchant(row, linkMap));
  return inMemoryMerchants.find((m) => m.ingest_token === clean) || null;
}

/**
 * Ensures Shadow Store's own Master Gateway merchant exists (00000000-0000-0000-0000-000000000001)
 * so Admin can pair the store phone (0765604635 + store bank accounts) directly to ShadowPay LK!
 */
export async function ensureShadowMasterMerchant(): Promise<EzCashApiMerchant> {
  const existing = await getMerchantById(SHADOW_MASTER_MERCHANT_ID);
  if (existing) return existing;

  const nowIso = new Date().toISOString();
  const record: EzCashApiMerchant = {
    id: SHADOW_MASTER_MERCHANT_ID,
    name: 'Shadow Store Master Gateway',
    owner_contact: SITE_EZCASH_NUMBER,
    ezcash_number: SITE_EZCASH_NUMBER,
    api_key: generateMerchantApiKey(),
    ingest_token: generateMerchantIngestToken(),
    is_active: true,
    source_mode: 'sms_forwarder',
    plan_channels: 'both',
    allow_any_sender: false,
    monthly_fee_lkr: 0,
    expires_at: null,
    total_ingested: 0,
    total_verified: 0,
    last_sms_at: null,
    last_verify_at: null,
    assigned_user_id: null,
    assigned_user_email: null,
    allow_manual_verify: true,
    notes: 'Internal Shadow Store master phone gateway (feeds store checkout + shared_site_feed partners permanently).',
    created_at: nowIso,
    updated_at: nowIso,
  };

  const supabase = getAdminSupabase();
  await upsertPortalUserLink(supabase, record.id, {
    user_id: null,
    email: null,
    allow_manual_verify: true,
    plan_channels: 'both',
  });

  if (supabase) {
    const { data, error } = await supabase.from('ezcash_api_merchants').upsert([record], { onConflict: 'id' }).select().single();
    if (!error && data) return normalizeMerchant(data);
    if (error && isMissingColumnError(error)) {
      const {
        source_mode: _m,
        plan_channels: _p,
        assigned_user_id: _u,
        assigned_user_email: _e,
        allow_manual_verify: _a,
        ...withoutOptional
      } = record;
      const retry = await supabase
        .from('ezcash_api_merchants')
        .upsert([withoutOptional], { onConflict: 'id' })
        .select()
        .single();
      if (!retry.error && retry.data) return normalizeMerchant({ ...retry.data, source_mode: 'sms_forwarder', plan_channels: 'both' });
    }
  }

  const fb = await readFallback(supabase, 'ezcash_partner_merchants_store', inMemoryMerchants);
  if (!fb.some((m) => m.id === SHADOW_MASTER_MERCHANT_ID)) {
    inMemoryMerchants = [record, ...fb];
    await writeFallback(supabase, 'ezcash_partner_merchants_store', inMemoryMerchants);
  }
  return record;
}

export async function createEzCashMerchant(input: {
  name: string;
  ownerContact?: string | null;
  ezcashNumber?: string | null;
  sourceMode?: EzCashSourceMode;
  planChannels?: MerchantPlanChannels;
  monthlyFeeLkr?: number;
  expiresAt?: string | null;
  allowAnySender?: boolean;
  allowManualVerify?: boolean;
  assignedUserId?: string | null;
  assignedUserEmail?: string | null;
  notes?: string | null;
}): Promise<EzCashApiMerchant> {
  const nowIso = new Date().toISOString();
  const mode: EzCashSourceMode = input.sourceMode === 'sms_forwarder' ? 'sms_forwarder' : 'shared_site_feed';
  const planChannels: MerchantPlanChannels = normalizePlanChannels(input.planChannels);
  const effectiveNumber =
    mode === 'shared_site_feed'
      ? SITE_EZCASH_NUMBER
      : input.ezcashNumber
      ? input.ezcashNumber.trim().slice(0, 24)
      : null;

  const assignedUid = input.assignedUserId ? String(input.assignedUserId).trim() : null;
  const assignedEmail = input.assignedUserEmail ? String(input.assignedUserEmail).trim().toLowerCase() : null;
  const allowManualVerify = typeof input.allowManualVerify === 'boolean' ? input.allowManualVerify : true;

  const record: EzCashApiMerchant = {
    id: crypto.randomUUID(),
    name: input.name.trim().slice(0, 100),
    owner_contact: input.ownerContact ? input.ownerContact.trim().slice(0, 120) : null,
    ezcash_number: effectiveNumber,
    api_key: generateMerchantApiKey(),
    ingest_token: generateMerchantIngestToken(),
    is_active: true,
    source_mode: mode,
    plan_channels: planChannels,
    allow_any_sender: Boolean(input.allowAnySender),
    monthly_fee_lkr: Math.max(0, Number(input.monthlyFeeLkr ?? 2500)),
    expires_at: input.expiresAt || null,
    total_ingested: 0,
    total_verified: 0,
    last_sms_at: null,
    last_verify_at: null,
    assigned_user_id: assignedUid,
    assigned_user_email: assignedEmail,
    allow_manual_verify: allowManualVerify,
    notes: input.notes ? input.notes.trim().slice(0, 300) : null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const supabase = getAdminSupabase();
  await upsertPortalUserLink(supabase, record.id, {
    user_id: assignedUid,
    email: assignedEmail,
    allow_manual_verify: allowManualVerify,
    plan_channels: planChannels,
  });
  if (supabase) {
    const { data, error } = await supabase.from('ezcash_api_merchants').insert([record]).select().single();
    if (!error && data) return normalizeMerchant(data);
    if (error && isMissingColumnError(error)) {
      // Retry without newer optional columns if SQL migration hasn't been upgraded yet
      const {
        source_mode: _omitMode,
        plan_channels: _omitPlan,
        assigned_user_id: _omitUid,
        assigned_user_email: _omitEmail,
        allow_manual_verify: _omitManual,
        ...withoutOptional
      } = record;
      const retry = await supabase.from('ezcash_api_merchants').insert([withoutOptional]).select().single();
      if (!retry.error && retry.data) {
        return normalizeMerchant({
          ...retry.data,
          source_mode: mode,
          plan_channels: planChannels,
          assigned_user_id: assignedUid,
          assigned_user_email: assignedEmail,
          allow_manual_verify: allowManualVerify,
        });
      }
    }
    if (error && !isMissingTableError(error)) {
      throw new Error(error.message);
    }
  }

  const fb = await readFallback(supabase, 'ezcash_partner_merchants_store', inMemoryMerchants);
  const next = [record, ...fb];
  inMemoryMerchants = next;
  await writeFallback(supabase, 'ezcash_partner_merchants_store', next);
  return record;
}

export async function updateEzCashMerchant(
  id: string,
  updates: Partial<EzCashApiMerchant>
): Promise<EzCashApiMerchant | null> {
  const patch: Record<string, any> = { ...updates, updated_at: new Date().toISOString() };
  if (patch.source_mode === 'shared_site_feed' && !patch.ezcash_number) {
    patch.ezcash_number = SITE_EZCASH_NUMBER;
  }

  const supabase = getAdminSupabase();
  if ('assigned_user_id' in patch || 'assigned_user_email' in patch || 'allow_manual_verify' in patch || 'plan_channels' in patch) {
    const linkPatch: Partial<PortalUserLinkEntry> = {};
    if ('assigned_user_id' in patch) linkPatch.user_id = patch.assigned_user_id ?? null;
    if ('assigned_user_email' in patch) linkPatch.email = patch.assigned_user_email ?? null;
    if ('allow_manual_verify' in patch) linkPatch.allow_manual_verify = Boolean(patch.allow_manual_verify);
    if ('plan_channels' in patch) linkPatch.plan_channels = normalizePlanChannels(patch.plan_channels);
    await upsertPortalUserLink(supabase, id, linkPatch);
  }
  const linkMap = await readPortalUserLinksMap(supabase);
  if (supabase) {
    const { data, error } = await supabase
      .from('ezcash_api_merchants')
      .update(patch)
      .eq('id', id)
      .select()
      .maybeSingle();
    if (!error && data) return normalizeMerchant(data, linkMap);
    if (error && isMissingColumnError(error)) {
      const {
        source_mode: _omitMode,
        plan_channels: _omitPlan,
        assigned_user_id: _omitUid,
        assigned_user_email: _omitEmail,
        allow_manual_verify: _omitManual,
        ...withoutOptional
      } = patch;
      const retry = await supabase
        .from('ezcash_api_merchants')
        .update(withoutOptional)
        .eq('id', id)
        .select()
        .maybeSingle();
      if (!retry.error && retry.data) {
        return normalizeMerchant(
          {
            ...retry.data,
            ...(updates.source_mode ? { source_mode: updates.source_mode } : {}),
            ...(updates.plan_channels ? { plan_channels: normalizePlanChannels(updates.plan_channels) } : {}),
            ...('assigned_user_id' in patch ? { assigned_user_id: patch.assigned_user_id } : {}),
            ...('assigned_user_email' in patch ? { assigned_user_email: patch.assigned_user_email } : {}),
            ...('allow_manual_verify' in patch ? { allow_manual_verify: patch.allow_manual_verify } : {}),
          },
          linkMap
        );
      }
    }
    if (error && !isMissingTableError(error)) {
      console.error('[EzCashPartner] updateMerchant error:', error.message);
      return null;
    }
  }

  const fb = await readFallback(supabase, 'ezcash_partner_merchants_store', inMemoryMerchants);
  let updated: EzCashApiMerchant | null = null;
  const next = fb.map((m) => {
    if (m.id === id) {
      updated = normalizeMerchant({ ...m, ...patch });
      return updated;
    }
    return m;
  });
  if (updated) {
    inMemoryMerchants = next;
    await writeFallback(supabase, 'ezcash_partner_merchants_store', next);
  }
  return updated;
}

export async function deleteEzCashMerchant(id: string): Promise<boolean> {
  const supabase = getAdminSupabase();
  await upsertPortalUserLink(supabase, id, null);
  if (supabase) {
    const { error } = await supabase.from('ezcash_api_merchants').delete().eq('id', id);
    if (!error) return true;
    if (!isMissingTableError(error)) return false;
  }

  const fbM = await readFallback(supabase, 'ezcash_partner_merchants_store', inMemoryMerchants);
  const nextM = fbM.filter((m) => m.id !== id);
  inMemoryMerchants = nextM;
  await writeFallback(supabase, 'ezcash_partner_merchants_store', nextM);

  const fbR = await readFallback(supabase, 'ezcash_partner_receipts_store', inMemoryReceipts);
  const nextR = fbR.filter((r) => r.merchant_id !== id);
  inMemoryReceipts = nextR;
  await writeFallback(supabase, 'ezcash_partner_receipts_store', nextR);
  return true;
}

export async function listAllEzCashReceiptsForMerchant(merchantId: string): Promise<EzCashApiReceipt[]> {
  const supabase = getAdminSupabase();
  if (supabase) {
    const all: EzCashApiReceipt[] = [];
    let from = 0;
    while (true) {
      const { data, error } = await supabase
        .from('ezcash_api_receipts')
        .select('*')
        .eq('merchant_id', merchantId)
        .order('created_at', { ascending: false })
        .range(from, from + 999);
      if (error) {
        if (!isMissingTableError(error)) {
          console.error('[EzCashPartner] listAllReceipts error:', error.message);
          return all;
        }
        break;
      }
      if (!data || data.length === 0) break;
      all.push(...(data as EzCashApiReceipt[]));
      if (data.length < 1000) return all;
      from += 1000;
    }
    if (all.length > 0) return all;
  }

  const fb = await readFallback(supabase, 'ezcash_partner_receipts_store', inMemoryReceipts);
  inMemoryReceipts = fb;
  return fb.filter((r) => r.merchant_id === merchantId);
}

export async function listEzCashReceipts(merchantId?: string, limit: number = 200): Promise<EzCashApiReceipt[]> {
  const supabase = getAdminSupabase();
  if (supabase) {
    let query = supabase
      .from('ezcash_api_receipts')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (merchantId) query = query.eq('merchant_id', merchantId);

    const { data, error } = await query;
    if (!error && data) return data as EzCashApiReceipt[];
    if (error && !isMissingTableError(error)) {
      console.error('[EzCashPartner] listReceipts error:', error.message);
      return [];
    }
  }

  const fb = await readFallback(supabase, 'ezcash_partner_receipts_store', inMemoryReceipts);
  inMemoryReceipts = fb;
  const filtered = merchantId ? fb.filter((r) => r.merchant_id === merchantId) : fb;
  return filtered.slice(0, limit);
}

export async function ingestEzCashReceipt(input: {
  merchant: EzCashApiMerchant;
  trxId: string;
  amount: number;
  senderPhone: string | null;
  smsSender: string | null;
  rawMessage: string;
  receivedAtIso: string;
  initialStatus?: 'unclaimed' | 'claimed';
  claimedByRef?: string | null;
}): Promise<{ created: boolean; duplicate: boolean; receipt: EzCashApiReceipt }> {
  const cleanTrx = normalizeTrxId(input.trxId);
  const nowIso = new Date().toISOString();
  const initialStatus = input.initialStatus === 'claimed' ? 'claimed' : 'unclaimed';

  const record: EzCashApiReceipt = {
    id: crypto.randomUUID(),
    merchant_id: input.merchant.id,
    trx_id: cleanTrx,
    amount: Math.round(Number(input.amount) * 100) / 100,
    sender_phone: input.senderPhone || null,
    sms_sender: input.smsSender || null,
    raw_message: input.rawMessage.slice(0, 600),
    sms_received_at: input.receivedAtIso || nowIso,
    status: initialStatus,
    claimed_at: initialStatus === 'claimed' ? nowIso : null,
    claimed_by_ref: initialStatus === 'claimed' ? input.claimedByRef || null : null,
    created_at: nowIso,
  };

  const supabase = getAdminSupabase();
  if (supabase) {
    const { data: existing, error: selErr } = await supabase
      .from('ezcash_api_receipts')
      .select('*')
      .eq('merchant_id', input.merchant.id)
      .eq('trx_id', cleanTrx)
      .maybeSingle();

    if (!selErr) {
      if (existing) {
        await updateEzCashMerchant(input.merchant.id, { last_sms_at: nowIso });
        return { created: false, duplicate: true, receipt: existing as EzCashApiReceipt };
      }

      const { data: inserted, error: insErr } = await supabase
        .from('ezcash_api_receipts')
        .insert([record])
        .select()
        .single();

      if (!insErr && inserted) {
        await updateEzCashMerchant(input.merchant.id, {
          total_ingested: (input.merchant.total_ingested || 0) + 1,
          last_sms_at: nowIso,
        });
        return { created: true, duplicate: false, receipt: inserted as EzCashApiReceipt };
      }

      if (insErr?.code === '23505') {
        const { data: dupRow } = await supabase
          .from('ezcash_api_receipts')
          .select('*')
          .eq('merchant_id', input.merchant.id)
          .eq('trx_id', cleanTrx)
          .single();
        return { created: false, duplicate: true, receipt: (dupRow || record) as EzCashApiReceipt };
      }

      if (insErr && !isMissingTableError(insErr)) {
        throw new Error(insErr.message);
      }
    } else if (!isMissingTableError(selErr)) {
      throw new Error(selErr.message);
    }
  }

  const fb = await readFallback(supabase, 'ezcash_partner_receipts_store', inMemoryReceipts);
  const existing = fb.find((r) => r.merchant_id === input.merchant.id && r.trx_id === cleanTrx);
  if (existing) {
    await updateEzCashMerchant(input.merchant.id, { last_sms_at: nowIso });
    return { created: false, duplicate: true, receipt: existing };
  }
  const next = [record, ...fb].slice(0, 1500);
  inMemoryReceipts = next;
  await writeFallback(supabase, 'ezcash_partner_receipts_store', next);
  await updateEzCashMerchant(input.merchant.id, {
    total_ingested: (input.merchant.total_ingested || 0) + 1,
    last_sms_at: nowIso,
  });
  return { created: true, duplicate: false, receipt: record };
}

/**
 * Checks whether an RN was ALREADY used anywhere on Shadow Store's shared 0765604635 number
 * (Diamond Orders, Shadow Wallet Deposits, FF Likes, or ezcash_transactions).
 */
async function isTrxUsedOnShadowStoreSite(
  supabase: SupabaseClient | null,
  cleanTrx: string
): Promise<{ used: boolean; source?: string }> {
  if (!supabase) return { used: false };

  // 1. Check dedicated ezcash_transactions table (UNIQUE trx_id)
  try {
    const { data: ezTx } = await supabase
      .from('ezcash_transactions')
      .select('id, purpose')
      .ilike('trx_id', cleanTrx)
      .limit(1);
    if (ezTx && ezTx.length > 0) {
      return { used: true, source: ezTx[0].purpose || 'ezcash_transactions' };
    }
  } catch {}

  // 2. Check Diamond orders & Wallet transactions
  const [ordRes, walRes] = await Promise.all([
    supabase.from('orders').select('id').ilike('admin_note', `%${cleanTrx}%`).limit(1),
    supabase.from('wallet_transactions').select('id').ilike('description', `%${cleanTrx}%`).limit(1),
  ]);

  if (ordRes.data && ordRes.data.length > 0) return { used: true, source: 'orders' };
  if (walRes.data && walRes.data.length > 0) return { used: true, source: 'wallet_transactions' };

  // 3. Check Free Fire Likes, Account Orders, and Glory Orders if tables exist
  for (const tbl of ['like_orders', 'account_orders', 'glory_orders']) {
    try {
      const { data } = await supabase
        .from(tbl)
        .select('id')
        .ilike('payment_tx_id', cleanTrx)
        .limit(1);
      if (data && data.length > 0) return { used: true, source: tbl };
    } catch {}
  }

  return { used: false };
}

/**
 * Records a claimed shared-feed RN into public.ezcash_transactions (UNIQUE trx_id)
 * so Shadow Store website checkout & wallet deposits can NEVER reuse the same RN!
 */
async function lockTrxInSiteEzCashTable(
  supabase: SupabaseClient | null,
  params: {
    trxId: string;
    amount: number;
    sender: string | null;
    merchant: EzCashApiMerchant;
    reference: string | null;
  }
): Promise<{ ok: boolean; duplicate: boolean }> {
  if (!supabase) return { ok: true, duplicate: false };
  try {
    const { error } = await supabase.from('ezcash_transactions').insert([
      {
        user_id: null,
        trx_id: params.trxId,
        amount: params.amount,
        sender_number: params.sender || null,
        verified_at: new Date().toISOString(),
        purpose: `partner_api:${params.merchant.name}`,
        raw_payload: {
          merchant_id: params.merchant.id,
          merchant_name: params.merchant.name,
          reference: params.reference,
        },
      },
    ]);
    if (!error) return { ok: true, duplicate: false };
    if (error.code === '23505') return { ok: false, duplicate: true };
    // Don't crash if ezcash_transactions table doesn't exist yet
    return { ok: true, duplicate: false };
  } catch {
    return { ok: true, duplicate: false };
  }
}

/**
 * Verifies & atomically claims a Transaction ID (RN) for a specific merchant.
 * - If merchant.source_mode === 'shared_site_feed': verifies against Shadow Store's live 0765604635
 *   eZ Cash gateway (verifyEZCashTransaction) with cross-system replay protection!
 * - If merchant.source_mode === 'sms_forwarder': verifies against that merchant's own Android SMS receipts.
 */
export async function verifyAndClaimEzCashReceipt(input: {
  merchant: EzCashApiMerchant;
  trxId: string;
  expectedAmount?: number | null;
  reference?: string | null;
  dryRun?: boolean;
}): Promise<VerifyReceiptResult> {
  const cleanTrx = normalizeTrxId(input.trxId);
  if (!cleanTrx || cleanTrx.length < 4) {
    return {
      success: false,
      status: 'error',
      message: 'A valid eZ Cash RN / Transaction ID is required.',
    };
  }

  const isSharedFeed = input.merchant.source_mode === 'shared_site_feed';
  const lockKey = isSharedFeed ? `SHARED:${cleanTrx}` : `${input.merchant.id}:${cleanTrx}`;

  if (!input.dryRun) {
    if (inFlightClaims.has(lockKey)) {
      return {
        success: false,
        status: 'already_used',
        message: 'This transaction ID is already being processed.',
      };
    }
    inFlightClaims.add(lockKey);
  }

  const nowIso = new Date().toISOString();
  const refClean = input.reference ? String(input.reference).trim().slice(0, 120) : null;
  const supabase = getAdminSupabase();

  try {
    // 1. Check local ezcash_api_receipts first (works for both modes + handles simulated or previously cached RNs)
    let localRow: EzCashApiReceipt | null = null;
    let usingSql = false;

    if (supabase) {
      const { data: row, error: selErr } = await supabase
        .from('ezcash_api_receipts')
        .select('*')
        .eq('merchant_id', input.merchant.id)
        .eq('trx_id', cleanTrx)
        .maybeSingle();

      if (!selErr) {
        usingSql = true;
        localRow = (row as EzCashApiReceipt) || null;
      } else if (!isMissingTableError(selErr)) {
        return { success: false, status: 'error', message: selErr.message };
      }
    }

    if (!usingSql) {
      const fb = await readFallback(supabase, 'ezcash_partner_receipts_store', inMemoryReceipts);
      inMemoryReceipts = fb;
      localRow = fb.find((r) => r.merchant_id === input.merchant.id && r.trx_id === cleanTrx) || null;
    }

    // If found locally in ezcash_api_receipts, process locally
    if (localRow) {
      if (localRow.status === 'claimed') {
        return {
          success: false,
          status: 'already_used',
          message: 'This transaction ID has already been verified and claimed.',
          amount: Number(localRow.amount),
          claimed_at: localRow.claimed_at,
        };
      }
      if (localRow.status === 'revoked') {
        return {
          success: false,
          status: 'revoked',
          message: 'This transaction ID was revoked by the administrator.',
        };
      }

      const paidAmount = Number(localRow.amount);
      if (
        input.expectedAmount !== undefined &&
        input.expectedAmount !== null &&
        Number(input.expectedAmount) > 0 &&
        paidAmount < Number(input.expectedAmount)
      ) {
        return {
          success: false,
          status: 'amount_mismatch',
          message: `Insufficient amount: received LKR ${paidAmount.toFixed(2)}, expected at least LKR ${Number(input.expectedAmount).toFixed(2)}.`,
          amount: paidAmount,
          expected_amount: Number(input.expectedAmount),
        };
      }

      if (input.dryRun) {
        return {
          success: true,
          status: 'success',
          message: 'Transaction found and available (dry_run mode — not claimed).',
          transaction: {
            trx_id: localRow.trx_id,
            amount: paidAmount,
            currency: 'LKR',
            sender: localRow.sender_phone,
            provider: 'Dialog eZ Cash',
            sms_received_at: localRow.sms_received_at,
            verified_at: nowIso,
            reference: refClean,
          },
        };
      }

      // If shared_site_feed, also lock in Shadow Store's ezcash_transactions table
      if (isSharedFeed) {
        const siteLock = await lockTrxInSiteEzCashTable(supabase, {
          trxId: cleanTrx,
          amount: paidAmount,
          sender: localRow.sender_phone,
          merchant: input.merchant,
          reference: refClean,
        });
        if (siteLock.duplicate) {
          return {
            success: false,
            status: 'already_used',
            message: 'This transaction ID has already been claimed on Shadow Store.',
          };
        }
      }

      if (usingSql && supabase) {
        const { data: claimedRows, error: updErr } = await supabase
          .from('ezcash_api_receipts')
          .update({
            status: 'claimed',
            claimed_at: nowIso,
            claimed_by_ref: refClean,
          })
          .eq('id', localRow.id)
          .eq('status', 'unclaimed')
          .select();

        if (updErr || !claimedRows || claimedRows.length === 0) {
          return {
            success: false,
            status: 'already_used',
            message: 'This transaction ID has already been claimed by another request.',
          };
        }
      } else {
        const fb = await readFallback(supabase, 'ezcash_partner_receipts_store', inMemoryReceipts);
        const next = fb.map((r) =>
          r.id === localRow!.id ? { ...r, status: 'claimed' as const, claimed_at: nowIso, claimed_by_ref: refClean } : r
        );
        inMemoryReceipts = next;
        await writeFallback(supabase, 'ezcash_partner_receipts_store', next);
      }

      await updateEzCashMerchant(input.merchant.id, {
        total_verified: (input.merchant.total_verified || 0) + 1,
        last_verify_at: nowIso,
      });

      return {
        success: true,
        status: 'success',
        message: 'eZ Cash transaction verified and claimed successfully.',
        transaction: {
          trx_id: localRow.trx_id,
          amount: paidAmount,
          currency: 'LKR',
          sender: localRow.sender_phone,
          provider: 'Dialog eZ Cash',
          sms_received_at: localRow.sms_received_at,
          verified_at: nowIso,
          reference: refClean,
        },
      };
    }

    // 2. Not found locally: if sms_forwarder mode, return not_found immediately
    if (!isSharedFeed) {
      return {
        success: false,
        status: 'not_found',
        message:
          'Transaction ID not found. If the customer just paid, please wait 15–30 seconds for the SMS to sync and try again.',
      };
    }

    // 3. SHARED SITE FEED MODE (Connected to Shadow Store's own 0765604635 eZ Cash Gateway!)
    // 3a. Cross-system replay check across Shadow Store website & all other shared-feed clients
    const siteCheck = await isTrxUsedOnShadowStoreSite(supabase, cleanTrx);
    if (siteCheck.used) {
      return {
        success: false,
        status: 'already_used',
        message: 'This eZ Cash transaction ID has already been claimed.',
      };
    }

    // 3b. Query Shadow Store's live 0765604635 eZ Cash verification service
    // (Checks ShadowPay LK permanent Supabase master pool FIRST, then falls back to UCBot Firebase!)
    const liveVerify = await verifyEZCashTransaction(cleanTrx, {
      dryRun: Boolean(input.dryRun),
      claimedByRef: refClean ? `partner:${input.merchant.name}:${refClean}` : `partner:${input.merchant.name}`,
    });
    if (!liveVerify.success || !liveVerify.transaction) {
      return {
        success: false,
        status: liveVerify.status === 'already_used' ? 'already_used' : liveVerify.status === 'not_found' ? 'not_found' : 'error',
        message: liveVerify.message,
      };
    }

    const paidAmount = Math.round(Number(liveVerify.transaction.amount || 0) * 100) / 100;
    const senderPhone = liveVerify.transaction.sender || null;
    const smsTimeIso = liveVerify.transaction.timestamp
      ? new Date(
          liveVerify.transaction.timestamp < 10_000_000_000
            ? liveVerify.transaction.timestamp * 1000
            : liveVerify.transaction.timestamp
        ).toISOString()
      : nowIso;

    if (!Number.isFinite(paidAmount) || paidAmount <= 0) {
      return {
        success: false,
        status: 'error',
        message: 'Verified transaction returned an invalid LKR amount.',
      };
    }

    // 3c. If expected_amount is not met OR dryRun is true:
    // Save locally as 'unclaimed' so the verified receipt isn't lost on retry (since upstream marks RNs used once checked!)
    if (
      input.expectedAmount !== undefined &&
      input.expectedAmount !== null &&
      Number(input.expectedAmount) > 0 &&
      paidAmount < Number(input.expectedAmount)
    ) {
      await ingestEzCashReceipt({
        merchant: input.merchant,
        trxId: cleanTrx,
        amount: paidAmount,
        senderPhone,
        smsSender: `Site Feed (${SITE_EZCASH_NUMBER})`,
        rawMessage: `Live verified via ${SITE_EZCASH_NUMBER}: LKR ${paidAmount.toFixed(2)} from ${senderPhone || 'eZ Cash'} (RN: ${cleanTrx})`,
        receivedAtIso: smsTimeIso,
        initialStatus: 'unclaimed',
      });

      return {
        success: false,
        status: 'amount_mismatch',
        message: `Insufficient amount: received LKR ${paidAmount.toFixed(2)}, expected at least LKR ${Number(input.expectedAmount).toFixed(2)}.`,
        amount: paidAmount,
        expected_amount: Number(input.expectedAmount),
      };
    }

    if (input.dryRun) {
      await ingestEzCashReceipt({
        merchant: input.merchant,
        trxId: cleanTrx,
        amount: paidAmount,
        senderPhone,
        smsSender: `Site Feed (${SITE_EZCASH_NUMBER})`,
        rawMessage: `Live verified (dry_run) via ${SITE_EZCASH_NUMBER}: LKR ${paidAmount.toFixed(2)} from ${senderPhone || 'eZ Cash'} (RN: ${cleanTrx})`,
        receivedAtIso: smsTimeIso,
        initialStatus: 'unclaimed',
      });

      return {
        success: true,
        status: 'success',
        message: 'Transaction verified and cached (dry_run mode — not claimed yet).',
        transaction: {
          trx_id: cleanTrx,
          amount: paidAmount,
          currency: 'LKR',
          sender: senderPhone,
          provider: liveVerify.transaction.provider || 'Dialog eZ Cash',
          sms_received_at: smsTimeIso,
          verified_at: nowIso,
          reference: refClean,
        },
      };
    }

    // 3d. Lock in Shadow Store's ezcash_transactions table FIRST (PostgreSQL UNIQUE(trx_id) atomic lock!)
    const siteLock = await lockTrxInSiteEzCashTable(supabase, {
      trxId: cleanTrx,
      amount: paidAmount,
      sender: senderPhone,
      merchant: input.merchant,
      reference: refClean,
    });

    if (siteLock.duplicate) {
      return {
        success: false,
        status: 'already_used',
        message: 'This eZ Cash transaction ID has already been claimed.',
      };
    }

    // 3e. Store claimed audit receipt in ezcash_api_receipts & update merchant metrics
    await ingestEzCashReceipt({
      merchant: input.merchant,
      trxId: cleanTrx,
      amount: paidAmount,
      senderPhone,
      smsSender: `Site Feed (${SITE_EZCASH_NUMBER})`,
      rawMessage: `Live verified via ${SITE_EZCASH_NUMBER}: LKR ${paidAmount.toFixed(2)} from ${senderPhone || 'eZ Cash'} (RN: ${cleanTrx})`,
      receivedAtIso: smsTimeIso,
      initialStatus: 'claimed',
      claimedByRef: refClean,
    });

    await updateEzCashMerchant(input.merchant.id, {
      total_verified: (input.merchant.total_verified || 0) + 1,
      last_verify_at: nowIso,
    });

    return {
      success: true,
      status: 'success',
      message: 'eZ Cash transaction verified and claimed successfully.',
      transaction: {
        trx_id: cleanTrx,
        amount: paidAmount,
        currency: 'LKR',
        sender: senderPhone,
        provider: liveVerify.transaction.provider || 'Dialog eZ Cash',
        sms_received_at: smsTimeIso,
        verified_at: nowIso,
        reference: refClean,
      },
    };
  } finally {
    if (!input.dryRun) inFlightClaims.delete(lockKey);
  }
}

export async function updateEzCashReceiptStatus(
  receiptId: string,
  status: 'unclaimed' | 'revoked'
): Promise<boolean> {
  const patch =
    status === 'unclaimed'
      ? { status: 'unclaimed' as const, claimed_at: null, claimed_by_ref: null }
      : { status: 'revoked' as const };

  const supabase = getAdminSupabase();
  if (supabase) {
    const { error } = await supabase.from('ezcash_api_receipts').update(patch).eq('id', receiptId);
    if (!error) return true;
    if (!isMissingTableError(error)) return false;
  }

  const fb = await readFallback(supabase, 'ezcash_partner_receipts_store', inMemoryReceipts);
  const next = fb.map((r) => (r.id === receiptId ? { ...r, ...patch } : r));
  inMemoryReceipts = next;
  await writeFallback(supabase, 'ezcash_partner_receipts_store', next);
  return true;
}
