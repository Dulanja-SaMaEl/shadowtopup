import { SupabaseClient } from '@supabase/supabase-js';
import { resolveUCBotPackId } from './ucbotService';

export type ShellRegion = 'MY' | 'SG';
export type UCBotShellCode = 'lkshell' | 'lksgshell';

export interface EnrichedShellAccount {
  id: string;
  account_username: string;
  password?: string;
  autocode?: string | null;
  available_balance: number;
  shell_region: ShellRegion;
  buying_shell_amount: number;
  buying_base_price: number;
  unit_shell_cost: number;
  is_main: boolean;
  is_active: boolean;
  notes?: string | null;
  last_synced_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface ShellAccountMetaEntry {
  shell_region: ShellRegion;
  buying_shell_amount: number;
  buying_base_price: number;
}

export interface PackageShellRouteRule {
  shell_region: ShellRegion;
  shell_account_id?: string | null;
  shell_cost_override?: number | null;
}

export type PackageShellRoutingMap = Record<string, PackageShellRouteRule>;

export interface ResolvedPackageRoute {
  region: ShellRegion;
  shellCode: UCBotShellCode;
  shellCost: number;
  pinnedAccountId: string | null;
  isCustomRule: boolean;
}

export interface MultiRegionPricingConfig {
  // MY defaults (backward compatible with basePrice1300)
  myShellAmount: number;
  myBasePrice: number;
  basePrice1300: number;
  // SG defaults (editable separately!)
  sgShellAmount: number;
  sgBasePrice: number;
  normalMarkup: number;
  silverMarkup: number;
  goldMarkup: number;
  markupType: string;
  updatedAt?: string;
}

export const DEFAULT_MULTI_PRICING: MultiRegionPricingConfig = {
  myShellAmount: 1300,
  myBasePrice: 3380,
  basePrice1300: 3380,
  sgShellAmount: 1000,
  sgBasePrice: 3000,
  normalMarkup: 35,
  silverMarkup: 23,
  goldMarkup: 15,
  markupType: 'Percentage (%)',
};

export const SG_WEEKLY_LITE_SHELL_COST = 14;
export const MY_WEEKLY_LITE_SHELL_COST = 18;
export const WEEKLY_LITE_MAINTENANCE_MESSAGE =
  'Weekly Lite Pack is temporarily under maintenance while we connect our new SG server stock. Please check back shortly.';

/**
 * Weekly Lite Pack stays automatically under maintenance if its active route is SG
 * and no active SG shell account is added yet in Admin -> Shell Accounts.
 * If admin explicitly toggles Weekly Lite back to MY, it becomes immediately available.
 */
export function isWeeklyLiteUnderMaintenance(
  accounts: EnrichedShellAccount[],
  routingMap?: PackageShellRoutingMap
): boolean {
  if (routingMap) {
    const customRule =
      routingMap['11111111-1111-1111-1111-111111111009'] ||
      routingMap['weekly lite pack'] ||
      routingMap['weekly lite'] ||
      routingMap['lite'];
    if (customRule && customRule.shell_region === 'MY') {
      return false;
    }
  }
  return !accounts.some((a) => a.shell_region === 'SG' && a.is_active !== false);
}

export async function readPackageShellRoutingMap(
  adminSupabase: SupabaseClient | null
): Promise<PackageShellRoutingMap> {
  if (!adminSupabase) return {};
  try {
    const { data, error } = await adminSupabase
      .from('pricing_settings')
      .select('setting_value')
      .eq('setting_key', 'package_shell_routing')
      .maybeSingle();
    if (!error && data?.setting_value && typeof data.setting_value === 'object') {
      return data.setting_value as PackageShellRoutingMap;
    }
  } catch {}
  return {};
}

export async function savePackageShellRouteRule(
  adminSupabase: SupabaseClient | null,
  params: {
    packageId?: string | null;
    packageName?: string | null;
    shellRegion: ShellRegion;
    shellAccountId?: string | null;
    shellCostOverride?: number | null;
  }
): Promise<PackageShellRoutingMap> {
  const current = await readPackageShellRoutingMap(adminSupabase);
  const rule: PackageShellRouteRule = {
    shell_region: normalizeShellRegion(params.shellRegion),
    shell_account_id: params.shellAccountId ? String(params.shellAccountId).trim() : null,
    shell_cost_override:
      params.shellCostOverride !== undefined &&
      params.shellCostOverride !== null &&
      Number(params.shellCostOverride) > 0
        ? Math.round(Number(params.shellCostOverride))
        : null,
  };

  const next: PackageShellRoutingMap = { ...current };
  if (params.packageId) next[String(params.packageId)] = rule;
  if (params.packageName) next[String(params.packageName).trim().toLowerCase()] = rule;

  if (adminSupabase) {
    await adminSupabase.from('pricing_settings').upsert(
      {
        setting_key: 'package_shell_routing',
        setting_value: next,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'setting_key' }
    );
  }

  return next;
}

/**
 * Resolves exact shell region, UC Bot code, pinned account, and effective shell cost
 * for any package, honoring Admin per-package routing overrides first.
 */
export function resolvePackageRouting(params: {
  packageId?: string | null;
  packageName: string;
  dbShellCost: number;
  accounts: EnrichedShellAccount[];
  routingMap?: PackageShellRoutingMap;
}): ResolvedPackageRoute {
  const nameKey = String(params.packageName || '').trim().toLowerCase();
  const customRule =
    (params.packageId && params.routingMap?.[String(params.packageId)]) ||
    (nameKey && params.routingMap?.[nameKey]) ||
    null;

  if (customRule) {
    let region: ShellRegion = normalizeShellRegion(customRule.shell_region);
    let pinnedAccountId = customRule.shell_account_id || null;

    if (pinnedAccountId) {
      const pinned = params.accounts.find((a) => a.id === pinnedAccountId && a.is_active !== false);
      if (pinned) {
        region = pinned.shell_region;
      } else {
        pinnedAccountId = null;
      }
    }

    const shellCost =
      customRule.shell_cost_override && customRule.shell_cost_override > 0
        ? customRule.shell_cost_override
        : getEffectiveShellCost(params.packageName, params.dbShellCost, region);

    return {
      region,
      shellCode: getUCBotCodeForRegion(region),
      shellCost,
      pinnedAccountId,
      isCustomRule: true,
    };
  }

  const defaultRegion = getTargetShellRegionForPackage(params.packageName, params.accounts);
  const shellCost = getEffectiveShellCost(params.packageName, params.dbShellCost, defaultRegion);

  return {
    region: defaultRegion,
    shellCode: getUCBotCodeForRegion(defaultRegion),
    shellCost,
    pinnedAccountId: null,
    isCustomRule: false,
  };
}

/**
 * Picks the best shell account for a resolved route (honoring a pinned account ID if set).
 */
export function selectShellAccountForRoute(
  accounts: EnrichedShellAccount[],
  route: ResolvedPackageRoute,
  requiredShells: number
): { account: EnrichedShellAccount | null; sufficient: boolean; regionTotalStock: number } {
  if (route.pinnedAccountId) {
    const pinned = accounts.find((a) => a.id === route.pinnedAccountId && a.is_active !== false);
    if (pinned) {
      const bal = Number(pinned.available_balance || 0);
      return {
        account: pinned,
        sufficient: bal >= requiredShells,
        regionTotalStock: bal,
      };
    }
  }
  return selectShellAccountForRegion(accounts, route.region, requiredShells);
}

export function normalizeShellRegion(raw?: string | null): ShellRegion {
  return String(raw || '').trim().toUpperCase() === 'SG' ? 'SG' : 'MY';
}

export function getUCBotCodeForRegion(region: ShellRegion): UCBotShellCode {
  return region === 'SG' ? 'lksgshell' : 'lkshell';
}

export function isWeeklyLitePackage(packageNameOrCode?: string | null): boolean {
  const raw = String(packageNameOrCode || '').trim();
  if (!raw) return false;
  if (resolveUCBotPackId(raw) === 'LITE') return true;
  const lower = raw.toLowerCase();
  return lower.includes('lite');
}

/**
 * Resolves exact shell cost for a package on a specific shell region.
 * On SG shell accounts, Weekly Lite Pack costs 14 shells (4 shells lower than MY's 18 shells).
 */
export function getEffectiveShellCost(
  packageNameOrCode: string,
  baseDbShellCost: number,
  region: ShellRegion
): number {
  if (region === 'SG' && isWeeklyLitePackage(packageNameOrCode)) {
    return SG_WEEKLY_LITE_SHELL_COST;
  }
  const parsed = Number(baseDbShellCost);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  if (isWeeklyLitePackage(packageNameOrCode)) return MY_WEEKLY_LITE_SHELL_COST;
  return 50;
}

/**
 * Determines which shell region should fulfill a given package.
 * Weekly Lite Pack -> SG shell account (when at least one active SG account is configured).
 * All other packages -> MY shell account.
 */
export function getTargetShellRegionForPackage(
  packageNameOrCode: string,
  accounts: EnrichedShellAccount[]
): ShellRegion {
  if (isWeeklyLitePackage(packageNameOrCode)) {
    const hasSg = accounts.some((a) => a.shell_region === 'SG' && a.is_active !== false);
    if (hasSg) return 'SG';
  }
  return 'MY';
}

/**
 * Computes exact LKR per shell for a single shell account from its own editable
 * buying_base_price and buying_shell_amount.
 */
export function computeAccountUnitShellCost(
  acc: { buying_base_price?: number; buying_shell_amount?: number; shell_region?: ShellRegion },
  fallbackMyUnitCost: number = 3380 / 1300,
  fallbackSgUnitCost?: number
): number {
  const amt = Number(acc.buying_shell_amount || 0);
  const price = Number(acc.buying_base_price || 0);
  if (Number.isFinite(amt) && amt > 0 && Number.isFinite(price) && price > 0) {
    return price / amt;
  }
  if (acc.shell_region === 'SG' && fallbackSgUnitCost && fallbackSgUnitCost > 0) {
    return fallbackSgUnitCost;
  }
  return fallbackMyUnitCost;
}

/**
 * Loads shell account metadata fallback map from pricing_settings (in case SQL migration 010
 * hasn't been executed yet on Supabase).
 */
export async function readShellAccountMetaMap(
  adminSupabase: SupabaseClient | null
): Promise<Record<string, ShellAccountMetaEntry>> {
  if (!adminSupabase) return {};
  try {
    const { data, error } = await adminSupabase
      .from('pricing_settings')
      .select('setting_value')
      .eq('setting_key', 'shell_account_profiles')
      .maybeSingle();
    if (!error && data?.setting_value && typeof data.setting_value === 'object') {
      return data.setting_value as Record<string, ShellAccountMetaEntry>;
    }
  } catch {}
  return {};
}

export async function upsertShellAccountMetaEntry(
  adminSupabase: SupabaseClient | null,
  accountId: string,
  entry: ShellAccountMetaEntry
): Promise<void> {
  if (!adminSupabase || !accountId) return;
  try {
    const current = await readShellAccountMetaMap(adminSupabase);
    const next = {
      ...current,
      [accountId]: {
        shell_region: normalizeShellRegion(entry.shell_region),
        buying_shell_amount: Math.max(1, Math.round(Number(entry.buying_shell_amount) || 1300)),
        buying_base_price: Math.max(0, Number(entry.buying_base_price) || 0),
      },
    };
    await adminSupabase.from('pricing_settings').upsert(
      {
        setting_key: 'shell_account_profiles',
        setting_value: next,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'setting_key' }
    );
  } catch (err) {
    console.warn('[ShellRouting] Failed to persist fallback meta:', err);
  }
}

export async function deleteShellAccountMetaEntry(
  adminSupabase: SupabaseClient | null,
  accountId: string
): Promise<void> {
  if (!adminSupabase || !accountId) return;
  try {
    const current = await readShellAccountMetaMap(adminSupabase);
    if (accountId in current) {
      const next = { ...current };
      delete next[accountId];
      await adminSupabase.from('pricing_settings').upsert(
        {
          setting_key: 'shell_account_profiles',
          setting_value: next,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'setting_key' }
      );
    }
  } catch {}
}

/**
 * Loads all shell accounts enriched with shell_region, buying_shell_amount,
 * buying_base_price, and unit_shell_cost.
 */
export async function loadEnrichedShellAccounts(
  adminSupabase: SupabaseClient | null
): Promise<EnrichedShellAccount[]> {
  if (!adminSupabase) return [];

  const [{ data: rows }, metaMap, pricingCfg] = await Promise.all([
    adminSupabase
      .from('shell_accounts')
      .select('*')
      .order('is_main', { ascending: false })
      .order('available_balance', { ascending: false }),
    readShellAccountMetaMap(adminSupabase),
    loadMultiRegionPricingConfig(adminSupabase),
  ]);

  if (!rows || rows.length === 0) return [];

  const fallbackMyUnit = pricingCfg.myBasePrice / Math.max(1, pricingCfg.myShellAmount);
  const fallbackSgUnit = pricingCfg.sgBasePrice / Math.max(1, pricingCfg.sgShellAmount);

  return rows.map((row: any) => {
    const meta = metaMap[row.id];
    const region = normalizeShellRegion(row.shell_region ?? meta?.shell_region ?? 'MY');
    const defaultAmt = region === 'SG' ? pricingCfg.sgShellAmount : pricingCfg.myShellAmount;
    const defaultPrice = region === 'SG' ? pricingCfg.sgBasePrice : pricingCfg.myBasePrice;

    const buyingShellAmount =
      Number(row.buying_shell_amount) > 0
        ? Number(row.buying_shell_amount)
        : Number(meta?.buying_shell_amount) > 0
        ? Number(meta.buying_shell_amount)
        : defaultAmt;

    const buyingBasePrice =
      Number(row.buying_base_price) > 0
        ? Number(row.buying_base_price)
        : Number(meta?.buying_base_price) > 0
        ? Number(meta.buying_base_price)
        : defaultPrice;

    const unitShellCost = computeAccountUnitShellCost(
      { buying_base_price: buyingBasePrice, buying_shell_amount: buyingShellAmount, shell_region: region },
      fallbackMyUnit,
      fallbackSgUnit
    );

    return {
      ...row,
      available_balance: Number(row.available_balance || 0),
      shell_region: region,
      buying_shell_amount: buyingShellAmount,
      buying_base_price: buyingBasePrice,
      unit_shell_cost: Math.round(unitShellCost * 10000) / 10000,
      is_main: Boolean(row.is_main),
      is_active: row.is_active !== false,
    } as EnrichedShellAccount;
  });
}

/**
 * Picks the best active shell account for the requested region ('SG' or 'MY')
 * with enough balance to cover requiredShells.
 */
export function selectShellAccountForRegion(
  accounts: EnrichedShellAccount[],
  region: ShellRegion,
  requiredShells: number
): { account: EnrichedShellAccount | null; sufficient: boolean; regionTotalStock: number } {
  const regionAccounts = accounts
    .filter((a) => a.shell_region === region && a.is_active !== false)
    .sort((a, b) => {
      if (a.is_main !== b.is_main) return a.is_main ? -1 : 1;
      return b.available_balance - a.available_balance;
    });

  const regionTotalStock = regionAccounts.reduce((s, a) => s + Number(a.available_balance || 0), 0);
  const matching = regionAccounts.find((a) => Number(a.available_balance || 0) >= requiredShells);
  if (matching) {
    return { account: matching, sufficient: true, regionTotalStock };
  }

  return {
    account: regionAccounts[0] || null,
    sufficient: false,
    regionTotalStock,
  };
}

/**
 * Resolves valid 2FA autocode for a shell account (falls back to env ONLY for MY accounts).
 */
export function resolveShellAutocode(acc: EnrichedShellAccount | null): string {
  const dbAutocode = acc?.autocode ? String(acc.autocode).trim() : '';
  const isValid =
    Boolean(dbAutocode) &&
    !dbAutocode.includes('•') &&
    !dbAutocode.includes('*') &&
    dbAutocode.length >= 8;
  if (isValid) return dbAutocode.replace(/[\s-]+/g, '').trim();
  if (!acc || acc.shell_region === 'MY') {
    return String(process.env.GARENA_SHELL_AUTOCODE || '').replace(/[\s-]+/g, '').trim();
  }
  return '';
}

/**
 * Loads multi-region default pricing config from pricing_settings / pricing_rules / system_settings.
 */
export async function loadMultiRegionPricingConfig(
  adminSupabase: SupabaseClient | null
): Promise<MultiRegionPricingConfig> {
  if (!adminSupabase) return { ...DEFAULT_MULTI_PRICING };

  try {
    // 1. Prefer pricing_settings key 'multi_region_pricing_rules'
    const { data: v2 } = await adminSupabase
      .from('pricing_settings')
      .select('setting_value, updated_at')
      .eq('setting_key', 'multi_region_pricing_rules')
      .maybeSingle();

    if (v2?.setting_value && typeof v2.setting_value === 'object') {
      const val = v2.setting_value as any;
      const myShellAmount = Math.max(1, Number(val.myShellAmount ?? 1300));
      const myBasePrice = Math.max(1, Number(val.myBasePrice ?? val.basePrice1300 ?? 3380));
      const sgShellAmount = Math.max(1, Number(val.sgShellAmount ?? 1000));
      const sgBasePrice = Math.max(1, Number(val.sgBasePrice ?? 3000));
      return {
        myShellAmount,
        myBasePrice,
        basePrice1300: Math.round((myBasePrice / myShellAmount) * 1300 * 100) / 100,
        sgShellAmount,
        sgBasePrice,
        normalMarkup: Number(val.normalMarkup ?? 35),
        silverMarkup: Number(val.silverMarkup ?? 23),
        goldMarkup: Number(val.goldMarkup ?? 15),
        markupType: val.markupType ?? 'Percentage (%)',
        updatedAt: v2.updated_at || undefined,
      };
    }

    // 2. Fallback to legacy pricing_rules table
    const { data: legacy } = await adminSupabase
      .from('pricing_rules')
      .select('*')
      .eq('id', 'default')
      .maybeSingle();

    if (legacy) {
      const base = Number(legacy.base_price_1300 ?? legacy.basePrice1300 ?? 3380);
      return {
        ...DEFAULT_MULTI_PRICING,
        myShellAmount: 1300,
        myBasePrice: base,
        basePrice1300: base,
        normalMarkup: Number(legacy.normal_markup ?? 35),
        silverMarkup: Number(legacy.silver_markup ?? 23),
        goldMarkup: Number(legacy.gold_markup ?? 15),
        markupType: legacy.markup_type ?? 'Percentage (%)',
      };
    }
  } catch (err) {
    console.warn('[ShellRouting] Pricing config load fallback:', err);
  }

  return { ...DEFAULT_MULTI_PRICING };
}

/**
 * Computes weighted average unit shell cost for a region across its active accounts
 * (falls back to region default pricing if no accounts exist in that region).
 */
export function computeRegionSummary(
  accounts: EnrichedShellAccount[],
  pricing: MultiRegionPricingConfig
) {
  const myAccounts = accounts.filter((a) => a.shell_region === 'MY' && a.is_active !== false);
  const sgAccounts = accounts.filter((a) => a.shell_region === 'SG' && a.is_active !== false);

  const calcRegion = (list: EnrichedShellAccount[], defaultUnit: number) => {
    const totalShells = list.reduce((s, a) => s + Number(a.available_balance || 0), 0);
    const totalValueLkr = list.reduce(
      (s, a) => s + Number(a.available_balance || 0) * Number(a.unit_shell_cost || defaultUnit),
      0
    );
    const primary = list.find((a) => a.is_main) || list[0] || null;
    const avgUnitCost =
      totalShells > 0
        ? totalValueLkr / totalShells
        : primary
        ? Number(primary.unit_shell_cost || defaultUnit)
        : defaultUnit;

    return {
      accountsCount: list.length,
      totalShells,
      totalValueLkr: Math.round(totalValueLkr * 100) / 100,
      avgUnitCost: Math.round(avgUnitCost * 10000) / 10000,
      primaryAccount: primary ? primary.account_username : null,
    };
  };

  const myDefaultUnit = pricing.myBasePrice / Math.max(1, pricing.myShellAmount);
  const sgDefaultUnit = pricing.sgBasePrice / Math.max(1, pricing.sgShellAmount);

  const my = calcRegion(myAccounts, myDefaultUnit);
  const sg = calcRegion(sgAccounts, sgDefaultUnit);

  return {
    my,
    sg,
    totalShells: my.totalShells + sg.totalShells,
    totalValueLkr: Math.round((my.totalValueLkr + sg.totalValueLkr) * 100) / 100,
    hasActiveSgAccount: sgAccounts.length > 0,
  };
}
