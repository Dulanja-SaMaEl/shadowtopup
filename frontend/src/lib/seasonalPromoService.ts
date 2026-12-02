import { createClient } from '@supabase/supabase-js';

export type SnowIntensity = 'light' | 'medium' | 'heavy';

export interface SeasonalPromoConfig {
  snowfallEnabled: boolean;
  snowIntensity: SnowIntensity;
  bannerEnabled: boolean;
  showFeaturedCard: boolean;
  badgeText: string;
  highlightTag: string;
  headline: string;
  subtext: string;
  ctaText: string;
  ctaHref: string;
  countdownEnabled: boolean;
  saleEndAt: string;
  autoHideOnExpiry: boolean;
  updatedAt: string;
}

export const DEFAULT_SEASONAL_PROMO: SeasonalPromoConfig = {
  snowfallEnabled: true,
  snowIntensity: 'medium',
  bannerEnabled: true,
  showFeaturedCard: true,
  badgeText: 'CHRISTMAS SALE',
  highlightTag: 'LIMITED HOLIDAY DEALS',
  headline: 'Christmas Mega Sale — Special Holiday Rates on Free Fire Diamonds & Passes',
  subtext:
    'Celebrate the season with discounted LKR rates, instant 30-second Player UID delivery, and Visa, Mastercard & Dialog eZ Cash support.',
  ctaText: 'Shop Christmas Sale',
  ctaHref: '/games/free-fire',
  countdownEnabled: true,
  saleEndAt: '2026-12-26T23:59:59+05:30',
  autoHideOnExpiry: false,
  updatedAt: new Date().toISOString(),
};

let inMemorySeasonalPromo: SeasonalPromoConfig = { ...DEFAULT_SEASONAL_PROMO };

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (url && key && !url.includes('your-supabase-project')) {
    return createClient(url, key);
  }
  return null;
}

function sanitizeHref(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_SEASONAL_PROMO.ctaHref;
  const trimmed = raw.trim();
  // Only allow safe internal app routes
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.includes('javascript:')) {
    return trimmed.slice(0, 120);
  }
  return DEFAULT_SEASONAL_PROMO.ctaHref;
}

function sanitizeIntensity(raw: unknown): SnowIntensity {
  if (raw === 'light' || raw === 'medium' || raw === 'heavy') return raw;
  return 'medium';
}

function sanitizeText(raw: unknown, fallback: string, maxLen: number): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function sanitizeDateString(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const ts = Date.parse(trimmed);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toISOString();
}

function normalizeConfig(val: any, updatedAt?: string): SeasonalPromoConfig {
  return {
    snowfallEnabled:
      typeof val?.snowfallEnabled === 'boolean'
        ? val.snowfallEnabled
        : DEFAULT_SEASONAL_PROMO.snowfallEnabled,
    snowIntensity: sanitizeIntensity(val?.snowIntensity),
    bannerEnabled:
      typeof val?.bannerEnabled === 'boolean'
        ? val.bannerEnabled
        : DEFAULT_SEASONAL_PROMO.bannerEnabled,
    showFeaturedCard:
      typeof val?.showFeaturedCard === 'boolean'
        ? val.showFeaturedCard
        : DEFAULT_SEASONAL_PROMO.showFeaturedCard,
    badgeText: sanitizeText(val?.badgeText, DEFAULT_SEASONAL_PROMO.badgeText, 32),
    highlightTag: sanitizeText(val?.highlightTag, DEFAULT_SEASONAL_PROMO.highlightTag, 40),
    headline: sanitizeText(val?.headline, DEFAULT_SEASONAL_PROMO.headline, 140),
    subtext: sanitizeText(val?.subtext, DEFAULT_SEASONAL_PROMO.subtext, 260),
    ctaText: sanitizeText(val?.ctaText, DEFAULT_SEASONAL_PROMO.ctaText, 40),
    ctaHref: sanitizeHref(val?.ctaHref),
    countdownEnabled:
      typeof val?.countdownEnabled === 'boolean'
        ? val.countdownEnabled
        : DEFAULT_SEASONAL_PROMO.countdownEnabled,
    saleEndAt:
      typeof val?.saleEndAt === 'string'
        ? val.saleEndAt.trim() === ''
          ? ''
          : sanitizeDateString(val.saleEndAt) || DEFAULT_SEASONAL_PROMO.saleEndAt
        : DEFAULT_SEASONAL_PROMO.saleEndAt,
    autoHideOnExpiry:
      typeof val?.autoHideOnExpiry === 'boolean'
        ? val.autoHideOnExpiry
        : DEFAULT_SEASONAL_PROMO.autoHideOnExpiry,
    updatedAt: updatedAt || val?.updatedAt || new Date().toISOString(),
  };
}

/**
 * Fetch current seasonal promo configuration from pricing_settings table
 */
export async function getSeasonalPromo(): Promise<SeasonalPromoConfig> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('pricing_settings')
        .select('*')
        .eq('setting_key', 'seasonal_promo')
        .maybeSingle();

      if (!error && data && data.setting_value) {
        const config = normalizeConfig(data.setting_value, data.updated_at);
        inMemorySeasonalPromo = config;
        return config;
      }
    } catch (e) {
      console.warn('[SeasonalPromo] Error fetching from pricing_settings, using fallback:', e);
    }
  }

  return inMemorySeasonalPromo;
}

/**
 * Persist seasonal promo updates to pricing_settings table
 */
export async function updateSeasonalPromo(
  updates: Partial<SeasonalPromoConfig>
): Promise<SeasonalPromoConfig> {
  const current = await getSeasonalPromo();
  const nowIso = new Date().toISOString();
  const nextConfig = normalizeConfig({ ...current, ...updates }, nowIso);

  inMemorySeasonalPromo = nextConfig;

  const supabase = getSupabaseAdmin();
  if (supabase) {
    try {
      const { error } = await supabase.from('pricing_settings').upsert(
        {
          setting_key: 'seasonal_promo',
          setting_value: {
            snowfallEnabled: nextConfig.snowfallEnabled,
            snowIntensity: nextConfig.snowIntensity,
            bannerEnabled: nextConfig.bannerEnabled,
            showFeaturedCard: nextConfig.showFeaturedCard,
            badgeText: nextConfig.badgeText,
            highlightTag: nextConfig.highlightTag,
            headline: nextConfig.headline,
            subtext: nextConfig.subtext,
            ctaText: nextConfig.ctaText,
            ctaHref: nextConfig.ctaHref,
            countdownEnabled: nextConfig.countdownEnabled,
            saleEndAt: nextConfig.saleEndAt,
            autoHideOnExpiry: nextConfig.autoHideOnExpiry,
          },
          updated_at: nowIso,
        },
        { onConflict: 'setting_key' }
      );

      if (error) {
        console.error('[SeasonalPromo] Failed to upsert pricing_settings:', error);
      }
    } catch (e) {
      console.error('[SeasonalPromo] Exception upserting pricing_settings:', e);
    }
  }

  return nextConfig;
}
