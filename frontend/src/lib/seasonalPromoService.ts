import { createClient } from '@supabase/supabase-js';

export type SnowIntensity = 'light' | 'medium' | 'heavy';
export type PromoBannerTheme = 'cyan' | 'purple' | 'emerald' | 'amber' | 'rose';
export type PromoBannerIcon = 'thumbsup' | 'sparkles' | 'megaphone' | 'flame' | 'zap' | 'gift';

export interface PromoSpotlightConfig {
  enabled: boolean;
  showHomepageCard: boolean;
  showTopStrip: boolean;
  theme: PromoBannerTheme;
  icon: PromoBannerIcon;
  badgeText: string;
  highlightTag: string;
  headline: string;
  subtext: string;
  ctaText: string;
  ctaHref: string;
}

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
  promoBanner: PromoSpotlightConfig;
  updatedAt: string;
}

export const DEFAULT_PROMO_SPOTLIGHT: PromoSpotlightConfig = {
  enabled: true,
  showHomepageCard: true,
  showTopStrip: false,
  theme: 'cyan',
  icon: 'thumbsup',
  badgeText: 'NEW SERVICE · COMING SOON',
  highlightTag: 'FREE FIRE LIKES',
  headline: 'Free Fire Profile Likes Boost — Launching Soon on Shadow Store!',
  subtext:
    'Boost your Free Fire profile with fast, safe Player UID likes delivery. Zero password required — automated checkout with Shadow Wallet, Dialog eZ Cash & Visa/Mastercard.',
  ctaText: 'Preview Free Fire Likes',
  ctaHref: '/games/free-fire-likes',
};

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
  promoBanner: { ...DEFAULT_PROMO_SPOTLIGHT },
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

function sanitizeHref(raw: unknown, fallback: string = DEFAULT_SEASONAL_PROMO.ctaHref): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  // Only allow safe internal app routes
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.includes('javascript:')) {
    return trimmed.slice(0, 120);
  }
  return fallback;
}

function sanitizeTheme(raw: unknown): PromoBannerTheme {
  if (raw === 'cyan' || raw === 'purple' || raw === 'emerald' || raw === 'amber' || raw === 'rose') {
    return raw;
  }
  return DEFAULT_PROMO_SPOTLIGHT.theme;
}

function sanitizeIcon(raw: unknown): PromoBannerIcon {
  if (
    raw === 'thumbsup' ||
    raw === 'sparkles' ||
    raw === 'megaphone' ||
    raw === 'flame' ||
    raw === 'zap' ||
    raw === 'gift'
  ) {
    return raw;
  }
  return DEFAULT_PROMO_SPOTLIGHT.icon;
}

function normalizePromoBanner(raw: any): PromoSpotlightConfig {
  return {
    enabled:
      typeof raw?.enabled === 'boolean' ? raw.enabled : DEFAULT_PROMO_SPOTLIGHT.enabled,
    showHomepageCard:
      typeof raw?.showHomepageCard === 'boolean'
        ? raw.showHomepageCard
        : DEFAULT_PROMO_SPOTLIGHT.showHomepageCard,
    showTopStrip:
      typeof raw?.showTopStrip === 'boolean'
        ? raw.showTopStrip
        : DEFAULT_PROMO_SPOTLIGHT.showTopStrip,
    theme: sanitizeTheme(raw?.theme),
    icon: sanitizeIcon(raw?.icon),
    badgeText: sanitizeText(raw?.badgeText, DEFAULT_PROMO_SPOTLIGHT.badgeText, 40),
    highlightTag: sanitizeText(raw?.highlightTag, DEFAULT_PROMO_SPOTLIGHT.highlightTag, 40),
    headline: sanitizeText(raw?.headline, DEFAULT_PROMO_SPOTLIGHT.headline, 140),
    subtext: sanitizeText(raw?.subtext, DEFAULT_PROMO_SPOTLIGHT.subtext, 280),
    ctaText: sanitizeText(raw?.ctaText, DEFAULT_PROMO_SPOTLIGHT.ctaText, 40),
    ctaHref: sanitizeHref(raw?.ctaHref, DEFAULT_PROMO_SPOTLIGHT.ctaHref),
  };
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
    promoBanner: normalizePromoBanner(val?.promoBanner),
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
  const nextConfig = normalizeConfig(
    {
      ...current,
      ...updates,
      promoBanner: updates.promoBanner
        ? { ...current.promoBanner, ...updates.promoBanner }
        : current.promoBanner,
    },
    nowIso
  );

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
            promoBanner: nextConfig.promoBanner,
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
