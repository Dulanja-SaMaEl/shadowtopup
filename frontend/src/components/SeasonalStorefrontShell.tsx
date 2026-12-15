'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Snowflake, X, ArrowRight, Clock } from 'lucide-react';
import ChristmasSnowfall from '@/components/ChristmasSnowfall';
import { computeTimeLeft } from '@/components/ChristmasSaleBannerCard';
import { PROMO_THEME_STYLES, PromoIconGlyph } from '@/components/PromoSpotlightBanner';
import type { SeasonalPromoConfig } from '@/lib/seasonalPromoService';

const DISMISS_SESSION_KEY = 'shadow_xmas_bar_dismissed_v1';
const PROMO_STRIP_DISMISS_KEY = 'shadow_promo_strip_dismissed_v1';
const SNOW_MUTE_STORAGE_KEY = 'shadow_snow_muted_v1';

export default function SeasonalStorefrontShell() {
  const [promo, setPromo] = useState<SeasonalPromoConfig | null>(null);
  const [barDismissed, setBarDismissed] = useState(false);
  const [promoStripDismissed, setPromoStripDismissed] = useState(false);
  const [snowMuted, setSnowMuted] = useState(false);
  const [tickNow, setTickNow] = useState(0);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(DISMISS_SESSION_KEY) === '1') {
        setBarDismissed(true);
      }
      if (sessionStorage.getItem(PROMO_STRIP_DISMISS_KEY) === '1') {
        setPromoStripDismissed(true);
      }
      if (localStorage.getItem(SNOW_MUTE_STORAGE_KEY) === '1') {
        setSnowMuted(true);
      }
    } catch {}

    let active = true;
    let lastFetch = 0;

    const loadPromo = () => {
      const now = Date.now();
      if (now - lastFetch < 5000) return;
      lastFetch = now;

      fetch('/api/seasonal-promo', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (active && data?.success && data.promo) {
            setPromo(data.promo);
          }
        })
        .catch(() => {});
    };

    loadPromo();

    const handleFocus = () => {
      if (!document.hidden) loadPromo();
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);

    return () => {
      active = false;
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
    };
  }, []);

  useEffect(() => {
    if (!promo?.bannerEnabled || !promo?.countdownEnabled || !promo?.saleEndAt) return;
    const id = window.setInterval(() => setTickNow((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [promo?.bannerEnabled, promo?.countdownEnabled, promo?.saleEndAt]);

  const handleDismissBar = () => {
    setBarDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_SESSION_KEY, '1');
    } catch {}
  };

  const handleDismissPromoStrip = () => {
    setPromoStripDismissed(true);
    try {
      sessionStorage.setItem(PROMO_STRIP_DISMISS_KEY, '1');
    } catch {}
  };

  const handleToggleSnow = () => {
    setSnowMuted((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SNOW_MUTE_STORAGE_KEY, next ? '1' : '0');
      } catch {}
      return next;
    });
  };

  if (!promo) return null;

  // Trigger recomputation every tick
  void tickNow;
  const timeLeft = promo.countdownEnabled ? computeTimeLeft(promo.saleEndAt) : null;
  const isExpired = Boolean(promo.autoHideOnExpiry && timeLeft?.expired);
  const showTopBar = promo.bannerEnabled && !barDismissed && !isExpired;
  const showPromoTopStrip = Boolean(
    promo.promoBanner?.enabled && promo.promoBanner?.showTopStrip && !promoStripDismissed
  );
  const promoStripStyle = promo.promoBanner
    ? PROMO_THEME_STYLES[promo.promoBanner.theme] || PROMO_THEME_STYLES.cyan
    : PROMO_THEME_STYLES.cyan;
  const showSnow = promo.snowfallEnabled && !snowMuted;

  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <>
      {/* Global Storefront Snowfall Canvas */}
      <ChristmasSnowfall enabled={showSnow} intensity={promo.snowIntensity} />

      {/* Option A: Global Slim Dismissible Christmas Promo Ribbon */}
      {showTopBar && (
        <div
          role="region"
          aria-label="Seasonal Sale Announcement"
          className="relative z-40 bg-gradient-to-r from-[#240a1e] via-[#130e29] to-[#0a1d26] border-b border-amber-400/25 text-slate-100"
        >
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 flex items-center justify-between gap-3">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-2.5 gap-y-1 flex-1 min-w-0 text-xs">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/40 text-amber-300 text-[10px] font-extrabold uppercase tracking-wider shrink-0">
                <Snowflake className="w-3 h-3 text-cyan-300" />
                {promo.badgeText}
              </span>

              <span className="font-semibold text-white truncate max-w-[260px] sm:max-w-md lg:max-w-xl">
                {promo.headline}
              </span>

              {promo.countdownEnabled && timeLeft && !timeLeft.expired && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/40 border border-white/10 font-mono tabular-nums text-[11px] font-bold text-cyan-300 shrink-0">
                  <Clock className="w-3 h-3 text-amber-300" />
                  {timeLeft.days > 0 ? `${timeLeft.days}d ` : ''}
                  {pad(timeLeft.hours)}h:{pad(timeLeft.minutes)}m:{pad(timeLeft.seconds)}s
                </span>
              )}

              <Link
                href={promo.ctaHref || '/games/free-fire'}
                className="inline-flex items-center gap-1 text-[11px] font-extrabold text-amber-300 hover:text-amber-200 underline decoration-amber-400/50 underline-offset-2 shrink-0 transition-colors"
              >
                <span>{promo.ctaText}</span>
                <ArrowRight className="w-3 h-3" />
              </Link>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {promo.snowfallEnabled && (
                <button
                  type="button"
                  onClick={handleToggleSnow}
                  title={snowMuted ? 'Turn snowfall animation ON' : 'Turn snowfall animation OFF'}
                  aria-label={snowMuted ? 'Enable snowfall animation' : 'Disable snowfall animation'}
                  className={`p-1.5 rounded-lg border text-[10px] font-bold transition-colors ${
                    snowMuted
                      ? 'bg-slate-900/70 border-slate-700 text-slate-400 hover:text-white'
                      : 'bg-cyan-500/15 border-cyan-400/35 text-cyan-300 hover:bg-cyan-500/25'
                  }`}
                >
                  <Snowflake className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={handleDismissBar}
                aria-label="Dismiss promotional banner"
                title="Dismiss banner"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Optional Reusable Feature / Campaign Top Announcement Strip */}
      {showPromoTopStrip && promo.promoBanner && (
        <div
          role="region"
          aria-label="Store Promotion Announcement"
          className={`relative z-40 border-b text-slate-100 ${promoStripStyle.stripBg}`}
        >
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 flex items-center justify-between gap-3">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-2.5 gap-y-1 flex-1 min-w-0 text-xs">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-extrabold uppercase tracking-wider shrink-0 ${promoStripStyle.badge}`}
              >
                <PromoIconGlyph icon={promo.promoBanner.icon} className="w-3 h-3" />
                {promo.promoBanner.badgeText}
              </span>

              <span className="font-semibold text-white truncate max-w-[260px] sm:max-w-md lg:max-w-xl">
                {promo.promoBanner.headline}
              </span>

              <Link
                href={promo.promoBanner.ctaHref || '/games/free-fire-likes'}
                className="inline-flex items-center gap-1 text-[11px] font-extrabold text-cyan-300 hover:text-cyan-200 underline decoration-cyan-400/50 underline-offset-2 shrink-0 transition-colors"
              >
                <span>{promo.promoBanner.ctaText}</span>
                <ArrowRight className="w-3 h-3" />
              </Link>
            </div>

            <button
              type="button"
              onClick={handleDismissPromoStrip}
              aria-label="Dismiss promotion strip"
              title="Dismiss promotion strip"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Subtle floating Snow Toggle pill when snowfall is ON and top bar was dismissed/disabled */}
      {promo.snowfallEnabled && !showTopBar && (
        <button
          type="button"
          onClick={handleToggleSnow}
          title={snowMuted ? 'Turn snowfall animation ON' : 'Turn snowfall animation OFF'}
          aria-label={snowMuted ? 'Enable snowfall animation' : 'Disable snowfall animation'}
          className={`fixed bottom-4 left-4 z-[65] inline-flex items-center gap-1.5 px-3 py-2 rounded-full border backdrop-blur-md text-[11px] font-bold shadow-lg transition-all ${
            snowMuted
              ? 'bg-[#110e24]/85 border-slate-700/80 text-slate-400 hover:text-white'
              : 'bg-[#110e24]/85 border-cyan-400/35 text-cyan-300 hover:border-cyan-300/60'
          }`}
        >
          <Snowflake className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{snowMuted ? 'Snow Off' : 'Snow On'}</span>
        </button>
      )}
    </>
  );
}
