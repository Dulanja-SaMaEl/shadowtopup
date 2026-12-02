'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Snowflake, Gift, ArrowRight, Clock, Sparkles } from 'lucide-react';
import type { SeasonalPromoConfig } from '@/lib/seasonalPromoService';

interface TimeLeft {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  expired: boolean;
}

export function computeTimeLeft(saleEndAt?: string): TimeLeft | null {
  if (!saleEndAt) return null;
  const endMs = Date.parse(saleEndAt);
  if (Number.isNaN(endMs)) return null;
  const diff = endMs - Date.now();
  if (diff <= 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, expired: true };
  }
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return { days, hours, minutes, seconds, expired: false };
}

interface ChristmasSaleBannerCardProps {
  initialPromo?: SeasonalPromoConfig | null;
  variant?: 'hero' | 'compact';
  isPreview?: boolean;
}

export default function ChristmasSaleBannerCard({
  initialPromo = null,
  variant = 'hero',
  isPreview = false,
}: ChristmasSaleBannerCardProps) {
  const [promo, setPromo] = useState<SeasonalPromoConfig | null>(initialPromo);
  const [timeLeft, setTimeLeft] = useState<TimeLeft | null>(() =>
    initialPromo?.countdownEnabled ? computeTimeLeft(initialPromo.saleEndAt) : null
  );

  // Keep synced with preview props when used inside Admin Panel
  useEffect(() => {
    if (initialPromo) {
      setPromo(initialPromo);
    }
  }, [initialPromo]);

  // Fetch live config if not server-seeded
  useEffect(() => {
    if (initialPromo || isPreview) return;
    let active = true;
    fetch('/api/seasonal-promo', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.success && data.promo) {
          setPromo(data.promo);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [initialPromo, isPreview]);

  // Live 1-second countdown ticker
  useEffect(() => {
    if (!promo?.countdownEnabled || !promo.saleEndAt) {
      setTimeLeft(null);
      return;
    }
    const update = () => setTimeLeft(computeTimeLeft(promo.saleEndAt));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [promo?.countdownEnabled, promo?.saleEndAt]);

  if (!promo) return null;
  if (!isPreview && (!promo.bannerEnabled || !promo.showFeaturedCard)) return null;
  if (!isPreview && promo.autoHideOnExpiry && timeLeft?.expired) return null;

  const showCountdown = Boolean(promo.countdownEnabled && timeLeft && !timeLeft.expired);
  const pad = (n: number) => String(n).padStart(2, '0');

  if (variant === 'compact') {
    return (
      <section
        aria-label="Christmas Sale Promotion"
        className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#1f0b1d] via-[#130e27] to-[#0b1b26] border border-amber-400/25 shadow-xl shadow-black/40"
      >
        <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-amber-400/80 via-cyan-300/70 to-transparent" />
        <div className="relative z-10 px-5 py-4 sm:px-6 sm:py-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/40 text-amber-300 text-[10px] font-extrabold uppercase tracking-wider">
                <Snowflake className="w-3 h-3 text-cyan-300" />
                {promo.badgeText}
              </span>
              {promo.highlightTag && (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-rose-300 uppercase tracking-wider">
                  <Sparkles className="w-3 h-3 text-amber-300" />
                  {promo.highlightTag}
                </span>
              )}
            </div>
            <h2 className="text-base sm:text-lg font-extrabold text-white tracking-tight">
              {promo.headline}
            </h2>
            {promo.subtext && (
              <p className="text-xs text-slate-300 leading-relaxed">{promo.subtext}</p>
            )}
          </div>

          {showCountdown && timeLeft && (
            <div className="flex items-center gap-2 shrink-0 self-stretch md:self-auto">
              {[
                { label: 'Days', value: pad(timeLeft.days) },
                { label: 'Hrs', value: pad(timeLeft.hours) },
                { label: 'Min', value: pad(timeLeft.minutes) },
                { label: 'Sec', value: pad(timeLeft.seconds) },
              ].map((unit) => (
                <div
                  key={unit.label}
                  className="min-w-[48px] px-2 py-1.5 rounded-xl bg-[#0a0816]/80 border border-white/10 text-center"
                >
                  <div className="text-sm sm:text-base font-black font-mono tabular-nums text-amber-300 leading-none">
                    {unit.value}
                  </div>
                  <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400 mt-1">
                    {unit.label}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    );
  }

  // Hero / Homepage Featured Banner Card
  return (
    <section
      aria-label="Christmas Sale Promotion"
      className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#210b1d] via-[#120e26] to-[#0a1b24] border border-amber-400/25 shadow-2xl shadow-black/50"
    >
      {/* Subtle Frost-Gold Top Hairline */}
      <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-rose-400/70 via-amber-300/80 to-cyan-300/70" />

      {/* Subtle Frost Grid Backdrop */}
      <div className="absolute inset-0 cyber-grid-cyan opacity-35 pointer-events-none [mask-image:radial-gradient(ellipse_at_right,black_30%,transparent_80%)]" />

      <div className="relative z-10 p-6 sm:p-8 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
        {/* Left: Offer Messaging */}
        <div className="space-y-3 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/40 text-amber-300 text-[11px] font-extrabold uppercase tracking-wider">
              <Snowflake className="w-3.5 h-3.5 text-cyan-300" />
              {promo.badgeText}
            </span>
            {promo.highlightTag && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-400/30 text-rose-200 text-[10px] font-mono font-bold uppercase tracking-wider">
                <Gift className="w-3 h-3 text-rose-300" />
                {promo.highlightTag}
              </span>
            )}
          </div>

          <h2 className="text-xl sm:text-2xl lg:text-[26px] font-extrabold text-white tracking-tight leading-snug">
            {promo.headline}
          </h2>

          {promo.subtext && (
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              {promo.subtext}
            </p>
          )}
        </div>

        {/* Right: Countdown + CTA */}
        <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-4 w-full lg:w-auto shrink-0">
          {showCountdown && timeLeft && (
            <div className="space-y-1.5">
              <div className="flex items-center lg:justify-end gap-1.5 text-[10px] font-mono font-bold uppercase tracking-widest text-cyan-300/90">
                <Clock className="w-3 h-3 text-amber-300" />
                <span>Holiday Offer Ends In</span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {[
                  { label: 'Days', value: pad(timeLeft.days) },
                  { label: 'Hours', value: pad(timeLeft.hours) },
                  { label: 'Mins', value: pad(timeLeft.minutes) },
                  { label: 'Secs', value: pad(timeLeft.seconds) },
                ].map((unit) => (
                  <div
                    key={unit.label}
                    className="min-w-[58px] px-2.5 py-2 rounded-xl bg-[#090714]/85 border border-white/10 text-center shadow-inner"
                  >
                    <div className="text-lg sm:text-xl font-black font-mono tabular-nums text-amber-300 leading-none">
                      {unit.value}
                    </div>
                    <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400 mt-1">
                      {unit.label}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {isPreview ? (
            <span className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 text-slate-950 font-extrabold text-xs uppercase tracking-wider shadow-lg shadow-amber-500/20">
              <Gift className="w-4 h-4" />
              <span>{promo.ctaText}</span>
              <ArrowRight className="w-4 h-4" />
            </span>
          ) : (
            <Link
              href={promo.ctaHref || '/games/free-fire'}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-amber-400 via-amber-500 to-rose-500 hover:from-amber-300 hover:to-rose-400 text-slate-950 font-extrabold text-xs uppercase tracking-wider shadow-lg shadow-amber-500/20 transition-all min-h-[44px]"
            >
              <Gift className="w-4 h-4" />
              <span>{promo.ctaText}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
