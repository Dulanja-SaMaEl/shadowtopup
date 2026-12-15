'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ThumbsUp,
  Sparkles,
  Megaphone,
  Flame,
  Zap,
  Gift,
  ArrowRight,
} from 'lucide-react';
import type {
  PromoBannerIcon,
  PromoBannerTheme,
  PromoSpotlightConfig,
  SeasonalPromoConfig,
} from '@/lib/seasonalPromoService';

interface ThemeStyles {
  surface: string;
  topAccent: string;
  iconBox: string;
  iconColor: string;
  badge: string;
  tag: string;
  cta: string;
  stripBg: string;
}

export const PROMO_THEME_STYLES: Record<PromoBannerTheme, ThemeStyles> = {
  cyan: {
    surface: 'bg-gradient-to-br from-[#091826] via-[#110e24] to-[#0b1329] border-cyan-400/30',
    topAccent: 'from-transparent via-cyan-400/80 to-purple-400/70',
    iconBox: 'bg-cyan-500/15 border-cyan-400/35 shadow-cyan-500/20',
    iconColor: 'text-cyan-300',
    badge: 'bg-cyan-400/15 border-cyan-400/40 text-cyan-200',
    tag: 'bg-purple-500/15 border-purple-400/30 text-purple-200',
    cta: 'bg-gradient-to-r from-cyan-400 via-sky-400 to-indigo-500 hover:from-cyan-300 hover:to-indigo-400 text-slate-950 shadow-cyan-500/25',
    stripBg: 'bg-gradient-to-r from-[#081b29] via-[#100e26] to-[#170e2e] border-cyan-400/30',
  },
  purple: {
    surface: 'bg-gradient-to-br from-[#1b0c2e] via-[#120e24] to-[#0f1328] border-purple-400/30',
    topAccent: 'from-transparent via-purple-400/80 to-fuchsia-400/70',
    iconBox: 'bg-purple-500/15 border-purple-400/35 shadow-purple-500/20',
    iconColor: 'text-purple-300',
    badge: 'bg-purple-400/15 border-purple-400/40 text-purple-200',
    tag: 'bg-cyan-500/15 border-cyan-400/30 text-cyan-200',
    cta: 'bg-gradient-to-r from-purple-500 via-fuchsia-500 to-indigo-500 hover:from-purple-400 hover:to-indigo-400 text-white shadow-purple-500/25',
    stripBg: 'bg-gradient-to-r from-[#1d0b30] via-[#120e27] to-[#0d1829] border-purple-400/30',
  },
  emerald: {
    surface: 'bg-gradient-to-br from-[#071f1a] via-[#101224] to-[#0a1a24] border-emerald-400/30',
    topAccent: 'from-transparent via-emerald-400/80 to-cyan-400/70',
    iconBox: 'bg-emerald-500/15 border-emerald-400/35 shadow-emerald-500/20',
    iconColor: 'text-emerald-300',
    badge: 'bg-emerald-400/15 border-emerald-400/40 text-emerald-200',
    tag: 'bg-cyan-500/15 border-cyan-400/30 text-cyan-200',
    cta: 'bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400 hover:from-emerald-300 hover:to-cyan-300 text-slate-950 shadow-emerald-500/25',
    stripBg: 'bg-gradient-to-r from-[#06201b] via-[#101225] to-[#0a1b26] border-emerald-400/30',
  },
  amber: {
    surface: 'bg-gradient-to-br from-[#231507] via-[#141024] to-[#1a0d1f] border-amber-400/30',
    topAccent: 'from-transparent via-amber-400/85 to-orange-400/70',
    iconBox: 'bg-amber-500/15 border-amber-400/35 shadow-amber-500/20',
    iconColor: 'text-amber-300',
    badge: 'bg-amber-400/15 border-amber-400/40 text-amber-200',
    tag: 'bg-orange-500/15 border-orange-400/30 text-orange-200',
    cta: 'bg-gradient-to-r from-amber-400 via-amber-500 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 shadow-amber-500/25',
    stripBg: 'bg-gradient-to-r from-[#261607] via-[#151026] to-[#1f0d1c] border-amber-400/30',
  },
  rose: {
    surface: 'bg-gradient-to-br from-[#260918] via-[#140e24] to-[#180d29] border-rose-400/30',
    topAccent: 'from-transparent via-rose-400/85 to-pink-400/70',
    iconBox: 'bg-rose-500/15 border-rose-400/35 shadow-rose-500/20',
    iconColor: 'text-rose-300',
    badge: 'bg-rose-400/15 border-rose-400/40 text-rose-200',
    tag: 'bg-amber-500/15 border-amber-400/30 text-amber-200',
    cta: 'bg-gradient-to-r from-rose-500 via-pink-500 to-purple-500 hover:from-rose-400 hover:to-purple-400 text-white shadow-rose-500/25',
    stripBg: 'bg-gradient-to-r from-[#28091a] via-[#140e26] to-[#1b0d2c] border-rose-400/30',
  },
};

export function PromoIconGlyph({
  icon,
  className = 'w-5 h-5',
}: {
  icon: PromoBannerIcon;
  className?: string;
}) {
  switch (icon) {
    case 'thumbsup':
      return <ThumbsUp className={className} />;
    case 'megaphone':
      return <Megaphone className={className} />;
    case 'flame':
      return <Flame className={className} />;
    case 'zap':
      return <Zap className={className} />;
    case 'gift':
      return <Gift className={className} />;
    case 'sparkles':
    default:
      return <Sparkles className={className} />;
  }
}

interface PromoSpotlightBannerProps {
  initialPromo?: SeasonalPromoConfig | null;
  bannerOverride?: PromoSpotlightConfig | null;
  isPreview?: boolean;
}

export default function PromoSpotlightBanner({
  initialPromo = null,
  bannerOverride = null,
  isPreview = false,
}: PromoSpotlightBannerProps) {
  const [banner, setBanner] = useState<PromoSpotlightConfig | null>(
    bannerOverride || initialPromo?.promoBanner || null
  );

  useEffect(() => {
    if (bannerOverride) {
      setBanner(bannerOverride);
    } else if (initialPromo?.promoBanner) {
      setBanner(initialPromo.promoBanner);
    }
  }, [bannerOverride, initialPromo]);

  useEffect(() => {
    if (bannerOverride || initialPromo || isPreview) return;
    let active = true;
    fetch('/api/seasonal-promo', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.success && data.promo?.promoBanner) {
          setBanner(data.promo.promoBanner);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [bannerOverride, initialPromo, isPreview]);

  if (!banner) return null;
  if (!isPreview && (!banner.enabled || !banner.showHomepageCard)) return null;

  const style = PROMO_THEME_STYLES[banner.theme] || PROMO_THEME_STYLES.cyan;

  return (
    <section
      aria-label={banner.headline || 'Featured Promotion'}
      className={`relative overflow-hidden rounded-2xl border shadow-2xl shadow-black/50 ${style.surface}`}
    >
      {/* Top Hairline Accent */}
      <div className={`h-[2px] w-full bg-gradient-to-r ${style.topAccent}`} />

      {/* Subtle Structural Grid */}
      <div className="absolute inset-0 cyber-grid-cyan opacity-25 pointer-events-none [mask-image:radial-gradient(ellipse_at_right,black_25%,transparent_80%)]" />

      <div className="relative z-10 p-6 sm:p-7 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
        <div className="flex items-start gap-4 max-w-3xl">
          <div
            className={`hidden sm:flex w-12 h-12 rounded-2xl border items-center justify-center shrink-0 shadow-lg ${style.iconBox}`}
          >
            <PromoIconGlyph icon={banner.icon} className={`w-6 h-6 ${style.iconColor}`} />
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[10px] font-extrabold uppercase tracking-wider ${style.badge}`}
              >
                <PromoIconGlyph icon={banner.icon} className="w-3 h-3" />
                {banner.badgeText}
              </span>
              {banner.highlightTag && (
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[10px] font-mono font-bold uppercase tracking-wider ${style.tag}`}
                >
                  <Sparkles className="w-3 h-3" />
                  {banner.highlightTag}
                </span>
              )}
            </div>

            <h2 className="text-lg sm:text-xl lg:text-2xl font-extrabold text-white tracking-tight leading-snug">
              {banner.headline}
            </h2>

            {banner.subtext && (
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-2xl">
                {banner.subtext}
              </p>
            )}
          </div>
        </div>

        <div className="w-full lg:w-auto shrink-0">
          {isPreview ? (
            <span
              className={`w-full lg:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-extrabold text-xs uppercase tracking-wider shadow-lg min-h-[44px] ${style.cta}`}
            >
              <PromoIconGlyph icon={banner.icon} className="w-4 h-4" />
              <span>{banner.ctaText}</span>
              <ArrowRight className="w-4 h-4" />
            </span>
          ) : (
            <Link
              href={banner.ctaHref || '/games/free-fire-likes'}
              className={`w-full lg:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-extrabold text-xs uppercase tracking-wider shadow-lg transition-all duration-200 min-h-[44px] group ${style.cta}`}
            >
              <PromoIconGlyph icon={banner.icon} className="w-4 h-4" />
              <span>{banner.ctaText}</span>
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
