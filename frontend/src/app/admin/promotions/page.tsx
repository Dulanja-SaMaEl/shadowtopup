'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Snowflake,
  Gift,
  Save,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Clock,
  Sparkles,
  Eye,
  RotateCcw,
  ArrowRight,
  ExternalLink,
  Megaphone,
  Palette,
} from 'lucide-react';
import ChristmasSaleBannerCard, { computeTimeLeft } from '@/components/ChristmasSaleBannerCard';
import ChristmasSnowfall from '@/components/ChristmasSnowfall';
import PromoSpotlightBanner, { PromoIconGlyph } from '@/components/PromoSpotlightBanner';
import type {
  PromoBannerIcon,
  PromoBannerTheme,
  PromoSpotlightConfig,
  SeasonalPromoConfig,
  SnowIntensity,
} from '@/lib/seasonalPromoService';

const DEFAULT_PROMO_BANNER: PromoSpotlightConfig = {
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

const PROMO_BANNER_PRESETS: { label: string; config: Partial<PromoSpotlightConfig> }[] = [
  {
    label: 'FF Likes (Coming Soon)',
    config: {
      theme: 'cyan',
      icon: 'thumbsup',
      badgeText: 'NEW SERVICE · COMING SOON',
      highlightTag: 'FREE FIRE LIKES',
      headline: 'Free Fire Profile Likes Boost — Launching Soon on Shadow Store!',
      subtext:
        'Boost your Free Fire profile with fast, safe Player UID likes delivery. Zero password required — automated checkout with Shadow Wallet, Dialog eZ Cash & Visa/Mastercard.',
      ctaText: 'Preview Free Fire Likes',
      ctaHref: '/games/free-fire-likes',
    },
  },
  {
    label: 'FF Likes (Live Now)',
    config: {
      theme: 'emerald',
      icon: 'thumbsup',
      badgeText: 'NEW · LIVE NOW',
      highlightTag: 'FREE FIRE LIKES',
      headline: 'Free Fire Profile Likes Are Now Live — Instant Daily Likes Boost!',
      subtext:
        'Order instant Free Fire profile likes using only your Player UID. Fast automated delivery with Shadow Wallet, Dialog eZ Cash, Visa & Mastercard.',
      ctaText: 'Order Free Fire Likes',
      ctaHref: '/games/free-fire-likes',
    },
  },
  {
    label: 'Flash Sale',
    config: {
      theme: 'rose',
      icon: 'flame',
      badgeText: 'FLASH SALE',
      highlightTag: 'LIMITED TIME OFFER',
      headline: 'Weekend Flash Sale — Extra Discounts on Weekly & Monthly Passes!',
      subtext:
        'Grab discounted Free Fire memberships and diamond bundles with instant automated Player UID delivery while the flash deal lasts.',
      ctaText: 'Shop Flash Sale',
      ctaHref: '/games/free-fire',
    },
  },
  {
    label: 'Reseller Promo',
    config: {
      theme: 'purple',
      icon: 'zap',
      badgeText: 'RESELLER PROGRAM',
      highlightTag: 'WHOLESALE RATES',
      headline: 'Become a Shadow Store Reseller — Unlock Standard & Elite Wholesale Pricing!',
      subtext:
        'Start your own Free Fire top-up business with instant Shadow Wallet checkout, discounted shell margins, and automated 24/7 delivery.',
      ctaText: 'View Reseller Plans',
      ctaHref: '/reseller',
    },
  },
];

const DEFAULT_FORM: SeasonalPromoConfig = {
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
  promoBanner: { ...DEFAULT_PROMO_BANNER },
  updatedAt: '',
};

/**
 * Convert ISO timestamp into YYYY-MM-DDTHH:mm formatted in browser local timezone for datetime-local input
 */
function toDatetimeLocalValue(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function AdminPromotionsPage() {
  const [form, setForm] = useState<SeasonalPromoConfig>(DEFAULT_FORM);
  const [dateInput, setDateInput] = useState<string>(() => toDatetimeLocalValue(DEFAULT_FORM.saleEndAt));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    let active = true;
    async function loadPromo() {
      try {
        const res = await fetch('/api/admin/seasonal-promo', { cache: 'no-store' });
        const json = await res.json();
        if (active && res.ok && json.success && json.promo) {
          setForm({
            ...DEFAULT_FORM,
            ...json.promo,
            promoBanner: {
              ...DEFAULT_PROMO_BANNER,
              ...(json.promo.promoBanner || {}),
            },
          });
          setDateInput(toDatetimeLocalValue(json.promo.saleEndAt || ''));
        }
      } catch (err) {
        console.error('Failed to load seasonal promo:', err);
      } finally {
        if (active) setLoading(false);
      }
    }
    loadPromo();
    return () => {
      active = false;
    };
  }, []);

  const handleDateChange = (val: string) => {
    setDateInput(val);
    if (!val) {
      setForm((prev) => ({ ...prev, saleEndAt: '' }));
      return;
    }
    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime())) {
      setForm((prev) => ({ ...prev, saleEndAt: parsed.toISOString() }));
    }
  };

  const applyDatePreset = (isoLocal: string) => {
    setDateInput(isoLocal);
    const parsed = new Date(isoLocal);
    if (!Number.isNaN(parsed.getTime())) {
      setForm((prev) => ({ ...prev, countdownEnabled: true, saleEndAt: parsed.toISOString() }));
    }
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSaving(true);
    setFeedback(null);

    try {
      const res = await fetch('/api/admin/seasonal-promo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const json = await res.json();

      if (!res.ok || !json.success) {
        setFeedback({ type: 'error', message: json.message || 'Failed to save seasonal promo settings.' });
      } else {
        if (json.promo) {
          setForm({
            ...DEFAULT_FORM,
            ...json.promo,
            promoBanner: {
              ...DEFAULT_PROMO_BANNER,
              ...(json.promo.promoBanner || {}),
            },
          });
          setDateInput(toDatetimeLocalValue(json.promo.saleEndAt || ''));
        }
        setFeedback({
          type: 'success',
          message: 'Saved! Snowfall, seasonal banner, and promotion spotlight banner are now live on the storefront.',
        });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Network error while saving settings.' });
    } finally {
      setSaving(false);
    }
  };

  const updatePromoBanner = (patch: Partial<PromoSpotlightConfig>) => {
    setForm((prev) => ({
      ...prev,
      promoBanner: {
        ...prev.promoBanner,
        ...patch,
      },
    }));
  };

  const handleResetDefaults = () => {
    setForm({ ...DEFAULT_FORM, promoBanner: { ...DEFAULT_PROMO_BANNER }, updatedAt: form.updatedAt });
    setDateInput(toDatetimeLocalValue(DEFAULT_FORM.saleEndAt));
    setFeedback(null);
  };

  const previewTime = form.countdownEnabled ? computeTimeLeft(form.saleEndAt) : null;
  const pad = (n: number) => String(n).padStart(2, '0');

  if (loading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <div className="flex items-center gap-3 text-slate-400 text-xs font-mono">
          <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          Loading Seasonal Promo Controls...
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-6xl">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/35 text-amber-300 text-[10px] font-extrabold uppercase tracking-wider">
              <Snowflake className="w-3 h-3 text-cyan-300" /> Seasonal Controls
            </span>
          </div>
          <h1 className="text-2xl font-black text-white tracking-wide uppercase mt-1.5">
            Seasonal Effects &amp; Promotion Banners
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Toggle storefront snowfall, edit seasonal sale banners, and publish reusable promotion spotlights (like Free Fire Likes or any upcoming campaign).
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link
            href="/"
            target="_blank"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#141229] hover:bg-[#1c1938] border border-purple-900/50 text-slate-200 text-xs font-bold transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5 text-cyan-400" />
            View Live Store
          </Link>
          <button
            type="button"
            onClick={() => handleSave()}
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-extrabold uppercase tracking-wider shadow-lg shadow-purple-600/30 transition-all disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {saving ? 'Publishing...' : 'Save & Publish'}
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-4 rounded-2xl border flex items-center gap-3 text-xs font-semibold ${
            feedback.type === 'success'
              ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
              : 'bg-red-950/50 border-red-500/40 text-red-300'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Top Row: Two Master Toggle Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Card 1: Snowfall Animation */}
          <div className="p-6 rounded-2xl bg-[#141229] border border-purple-950/60 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Snowflake className="w-4 h-4 text-cyan-400" />
                  <h2 className="text-sm font-black text-white uppercase tracking-wider">
                    Snowfall Animation
                  </h2>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Lightweight canvas snowfall across public storefront pages (auto-hidden on Admin pages).
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={form.snowfallEnabled}
                onClick={() => setForm((prev) => ({ ...prev, snowfallEnabled: !prev.snowfallEnabled }))}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors ${
                  form.snowfallEnabled
                    ? 'bg-cyan-500/90 border-cyan-300/60'
                    : 'bg-slate-800 border-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    form.snowfallEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="pt-2 border-t border-white/5">
              <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400 mb-2">
                Snowfall Intensity
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['light', 'medium', 'heavy'] as SnowIntensity[]).map((level) => (
                  <button
                    key={level}
                    type="button"
                    disabled={!form.snowfallEnabled}
                    onClick={() => setForm((prev) => ({ ...prev, snowIntensity: level }))}
                    className={`py-2 px-3 rounded-xl text-xs font-bold capitalize border transition-all disabled:opacity-40 ${
                      form.snowIntensity === level
                        ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-300'
                        : 'bg-[#0e0c1f] border-slate-800 text-slate-400 hover:text-white hover:border-slate-700'
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Card 2: Christmas Sales Banner */}
          <div className="p-6 rounded-2xl bg-[#141229] border border-purple-950/60 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Gift className="w-4 h-4 text-amber-400" />
                  <h2 className="text-sm font-black text-white uppercase tracking-wider">
                    Christmas Sales Banner
                  </h2>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Option A: Global top promo ribbon across all pages + Featured Sale Card on Homepage &amp; Free Fire page.
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={form.bannerEnabled}
                onClick={() => setForm((prev) => ({ ...prev, bannerEnabled: !prev.bannerEnabled }))}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors ${
                  form.bannerEnabled
                    ? 'bg-amber-500 border-amber-300/60'
                    : 'bg-slate-800 border-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    form.bannerEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="pt-2 border-t border-white/5 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-slate-200">Show Featured Sale Card</div>
                <div className="text-[11px] text-slate-400">
                  Displays the rich banner card on Homepage &amp; Free Fire Top-Up page
                </div>
              </div>
              <input
                type="checkbox"
                checked={form.showFeaturedCard}
                disabled={!form.bannerEnabled}
                onChange={(e) => setForm((prev) => ({ ...prev, showFeaturedCard: e.target.checked }))}
                className="w-4 h-4 rounded accent-amber-400 cursor-pointer disabled:opacity-40"
              />
            </div>
          </div>
        </div>

        {/* Middle Row: Banner Content & Countdown Settings */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Offer Copy Form */}
          <div className="lg:col-span-7 p-6 rounded-2xl bg-[#141229] border border-purple-950/60 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-400" />
                Sales Banner Copy &amp; CTA
              </h2>
              <button
                type="button"
                onClick={handleResetDefaults}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-400 hover:text-cyan-300 transition-colors"
              >
                <RotateCcw className="w-3 h-3" /> Reset Defaults
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                  Badge Label
                </label>
                <input
                  type="text"
                  maxLength={32}
                  value={form.badgeText}
                  onChange={(e) => setForm((prev) => ({ ...prev, badgeText: e.target.value }))}
                  placeholder="CHRISTMAS SALE"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0c1f] border border-slate-800 focus:border-amber-400/60 focus:outline-none text-xs text-white font-semibold"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                  Secondary Tag
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={form.highlightTag}
                  onChange={(e) => setForm((prev) => ({ ...prev, highlightTag: e.target.value }))}
                  placeholder="LIMITED HOLIDAY DEALS"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0c1f] border border-slate-800 focus:border-amber-400/60 focus:outline-none text-xs text-white font-semibold"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                Main Sale Headline
              </label>
              <input
                type="text"
                maxLength={140}
                value={form.headline}
                onChange={(e) => setForm((prev) => ({ ...prev, headline: e.target.value }))}
                placeholder="Christmas Mega Sale — Up to 15% Off Free Fire Diamonds & Passes"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0c1f] border border-slate-800 focus:border-amber-400/60 focus:outline-none text-xs text-white font-semibold"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                Offer Description / Subtext (Featured Card)
              </label>
              <textarea
                rows={3}
                maxLength={260}
                value={form.subtext}
                onChange={(e) => setForm((prev) => ({ ...prev, subtext: e.target.value }))}
                placeholder="Celebrate the season with discounted LKR rates, instant 30-second delivery..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0c1f] border border-slate-800 focus:border-amber-400/60 focus:outline-none text-xs text-white leading-relaxed resize-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                  CTA Button Text
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={form.ctaText}
                  onChange={(e) => setForm((prev) => ({ ...prev, ctaText: e.target.value }))}
                  placeholder="Shop Christmas Sale"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0c1f] border border-slate-800 focus:border-amber-400/60 focus:outline-none text-xs text-white font-semibold"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                  CTA Destination Path
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={form.ctaHref}
                  onChange={(e) => setForm((prev) => ({ ...prev, ctaHref: e.target.value }))}
                  placeholder="/games/free-fire"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0c1f] border border-slate-800 focus:border-amber-400/60 focus:outline-none text-xs text-cyan-300 font-mono"
                />
              </div>
            </div>
          </div>

          {/* Countdown Timer Configuration */}
          <div className="lg:col-span-5 p-6 rounded-2xl bg-[#141229] border border-purple-950/60 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                <Clock className="w-4 h-4 text-cyan-400" />
                Sale Countdown Timer
              </h2>
              <button
                type="button"
                role="switch"
                aria-checked={form.countdownEnabled}
                onClick={() => setForm((prev) => ({ ...prev, countdownEnabled: !prev.countdownEnabled }))}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  form.countdownEnabled
                    ? 'bg-cyan-500 border-cyan-300/60'
                    : 'bg-slate-800 border-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    form.countdownEnabled ? 'translate-x-5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                Sale End Date &amp; Time (Local Time)
              </label>
              <input
                type="datetime-local"
                disabled={!form.countdownEnabled}
                value={dateInput}
                onChange={(e) => handleDateChange(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0c1f] border border-slate-800 focus:border-cyan-400/60 focus:outline-none text-xs text-white font-mono disabled:opacity-40"
              />
            </div>

            <div className="space-y-2">
              <span className="block text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                Quick Holiday Presets
              </span>
              <div className="flex flex-wrap gap-2">
                {[
                  { label: 'Christmas (Dec 25)', val: '2026-12-25T23:59' },
                  { label: 'Boxing Day (Dec 26)', val: '2026-12-26T23:59' },
                  { label: 'New Year (Dec 31)', val: '2026-12-31T23:59' },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => applyDatePreset(preset.val)}
                    className="px-3 py-1.5 rounded-lg bg-[#0e0c1f] hover:bg-purple-950/60 border border-slate-800 hover:border-purple-500/40 text-[11px] font-bold text-slate-300 hover:text-white transition-colors"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-white/5 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-slate-200">Auto-hide when expired</div>
                <div className="text-[11px] text-slate-400">
                  Automatically hide the sales banner after the end date passes
                </div>
              </div>
              <input
                type="checkbox"
                checked={form.autoHideOnExpiry}
                disabled={!form.countdownEnabled}
                onChange={(e) => setForm((prev) => ({ ...prev, autoHideOnExpiry: e.target.checked }))}
                className="w-4 h-4 rounded accent-cyan-400 cursor-pointer disabled:opacity-40"
              />
            </div>

            {form.updatedAt && (
              <p className="text-[10px] font-mono text-slate-500 pt-2">
                Last saved: {new Date(form.updatedAt).toLocaleString()}
              </p>
            )}
          </div>
        </div>

        {/* Reusable Promotion / Feature Spotlight Banner Section */}
        <div className="p-6 rounded-2xl bg-[#141229] border border-cyan-500/30 space-y-5 shadow-xl shadow-black/30">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-white/5 pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <Megaphone className="w-4 h-4 text-cyan-400" />
                <h2 className="text-sm font-black text-white uppercase tracking-wider">
                  Feature / Campaign Promotion Banner
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/35 text-cyan-300 text-[10px] font-mono font-bold uppercase">
                  Reusable Any Promo
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Independent promotion banner for new features (currently preset for <strong className="text-cyan-300">Free Fire Likes</strong>) or any future flash sale, event, or announcement.
              </p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <span className={`text-xs font-mono font-bold ${form.promoBanner.enabled ? 'text-cyan-300' : 'text-slate-500'}`}>
                {form.promoBanner.enabled ? 'ENABLED' : 'OFF'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={form.promoBanner.enabled}
                aria-label="Toggle Feature Promotion Banner"
                onClick={() => updatePromoBanner({ enabled: !form.promoBanner.enabled })}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors ${
                  form.promoBanner.enabled
                    ? 'bg-cyan-500 border-cyan-300/60'
                    : 'bg-slate-800 border-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    form.promoBanner.enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* 1-Click Campaign Templates */}
          <div className="space-y-2">
            <span className="block text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
              1-Click Promotion Templates (Edit freely after applying)
            </span>
            <div className="flex flex-wrap gap-2">
              {PROMO_BANNER_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => updatePromoBanner({ ...preset.config, enabled: true })}
                  className="px-3 py-1.5 rounded-xl bg-[#0e0c1f] hover:bg-cyan-950/60 border border-slate-800 hover:border-cyan-500/40 text-[11px] font-bold text-slate-300 hover:text-cyan-200 transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Placement + Theme + Icon Controls */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left: Copy & CTA */}
            <div className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                    Promo Badge
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={form.promoBanner.badgeText}
                    onChange={(e) => updatePromoBanner({ badgeText: e.target.value })}
                    placeholder="NEW SERVICE · COMING SOON"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0c1f] border border-slate-800 focus:border-cyan-400/60 focus:outline-none text-xs text-white font-semibold"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                    Highlight Tag
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={form.promoBanner.highlightTag}
                    onChange={(e) => updatePromoBanner({ highlightTag: e.target.value })}
                    placeholder="FREE FIRE LIKES"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0c1f] border border-slate-800 focus:border-cyan-400/60 focus:outline-none text-xs text-white font-semibold"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                  Promotion Headline
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={form.promoBanner.headline}
                  onChange={(e) => updatePromoBanner({ headline: e.target.value })}
                  placeholder="Free Fire Profile Likes Boost — Launching Soon on Shadow Store!"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0c1f] border border-slate-800 focus:border-cyan-400/60 focus:outline-none text-xs text-white font-semibold"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                  Promotion Description
                </label>
                <textarea
                  rows={2}
                  maxLength={280}
                  value={form.promoBanner.subtext}
                  onChange={(e) => updatePromoBanner({ subtext: e.target.value })}
                  placeholder="Describe your promotion or new feature..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0c1f] border border-slate-800 focus:border-cyan-400/60 focus:outline-none text-xs text-white leading-relaxed resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                    Button Text
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={form.promoBanner.ctaText}
                    onChange={(e) => updatePromoBanner({ ctaText: e.target.value })}
                    placeholder="Preview Free Fire Likes"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0c1f] border border-slate-800 focus:border-cyan-400/60 focus:outline-none text-xs text-white font-semibold"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                    Destination Path
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={form.promoBanner.ctaHref}
                    onChange={(e) => updatePromoBanner({ ctaHref: e.target.value })}
                    placeholder="/games/free-fire-likes"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0c1f] border border-slate-800 focus:border-cyan-400/60 focus:outline-none text-xs text-cyan-300 font-mono"
                  />
                </div>
              </div>
            </div>

            {/* Right: Placement, Theme & Icon */}
            <div className="lg:col-span-5 space-y-4 p-4 rounded-2xl bg-[#0e0c1f] border border-slate-800/80">
              <div className="space-y-2.5">
                <span className="block text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                  Where To Show
                </span>
                <label className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[#141229] border border-slate-800 cursor-pointer">
                  <div>
                    <div className="text-xs font-bold text-slate-200">Homepage Spotlight Card</div>
                    <div className="text-[11px] text-slate-400">Featured promotion banner on homepage</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={form.promoBanner.showHomepageCard}
                    disabled={!form.promoBanner.enabled}
                    onChange={(e) => updatePromoBanner({ showHomepageCard: e.target.checked })}
                    className="w-4 h-4 rounded accent-cyan-400 cursor-pointer disabled:opacity-40"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[#141229] border border-slate-800 cursor-pointer">
                  <div>
                    <div className="text-xs font-bold text-slate-200">Global Top Announcement Strip</div>
                    <div className="text-[11px] text-slate-400">Slim dismissible ribbon across all pages</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={form.promoBanner.showTopStrip}
                    disabled={!form.promoBanner.enabled}
                    onChange={(e) => updatePromoBanner({ showTopStrip: e.target.checked })}
                    className="w-4 h-4 rounded accent-cyan-400 cursor-pointer disabled:opacity-40"
                  />
                </label>
              </div>

              <div className="space-y-2 pt-2 border-t border-white/5">
                <span className="flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                  <Palette className="w-3 h-3 text-cyan-400" />
                  Banner Color Theme
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                  {(
                    [
                      { id: 'cyan', label: 'Cyan', dot: 'bg-cyan-400' },
                      { id: 'purple', label: 'Purple', dot: 'bg-purple-400' },
                      { id: 'emerald', label: 'Green', dot: 'bg-emerald-400' },
                      { id: 'amber', label: 'Gold', dot: 'bg-amber-400' },
                      { id: 'rose', label: 'Rose', dot: 'bg-rose-400' },
                    ] as { id: PromoBannerTheme; label: string; dot: string }[]
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => updatePromoBanner({ theme: t.id })}
                      className={`py-2 px-1.5 rounded-xl border text-[10px] font-mono font-bold flex flex-col items-center gap-1 transition-all ${
                        form.promoBanner.theme === t.id
                          ? 'bg-white/10 border-white/40 text-white'
                          : 'bg-[#141229] border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      <span className={`w-3 h-3 rounded-full ${t.dot}`} />
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-white/5">
                <span className="block text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                  Banner Icon
                </span>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {(
                    [
                      { id: 'thumbsup', label: 'Likes' },
                      { id: 'sparkles', label: 'New' },
                      { id: 'megaphone', label: 'Promo' },
                      { id: 'flame', label: 'Hot' },
                      { id: 'zap', label: 'Fast' },
                      { id: 'gift', label: 'Gift' },
                    ] as { id: PromoBannerIcon; label: string }[]
                  ).map((ic) => (
                    <button
                      key={ic.id}
                      type="button"
                      onClick={() => updatePromoBanner({ icon: ic.id })}
                      className={`py-2 rounded-xl border text-[9px] font-mono font-bold flex flex-col items-center gap-1 transition-all ${
                        form.promoBanner.icon === ic.id
                          ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-300'
                          : 'bg-[#141229] border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      <PromoIconGlyph icon={ic.id} className="w-3.5 h-3.5" />
                      <span>{ic.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Live Preview of Reusable Promotion Banner */}
          <div className="space-y-2 pt-3 border-t border-white/5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                Live Promotion Spotlight Preview
              </span>
              <span className="text-[10px] font-mono text-slate-500">
                Status: <strong className={form.promoBanner.enabled ? 'text-cyan-300' : 'text-slate-500'}>{form.promoBanner.enabled ? 'VISIBLE ON STOREFRONT' : 'HIDDEN'}</strong>
              </span>
            </div>
            <PromoSpotlightBanner bannerOverride={form.promoBanner} isPreview />
          </div>
        </div>

        {/* Live Storefront Preview */}
        <div className="relative overflow-hidden p-6 rounded-2xl bg-[#100d20] border border-purple-900/40 space-y-5">
          <ChristmasSnowfall enabled={form.snowfallEnabled} intensity={form.snowIntensity} contained />
          <div className="relative z-10 flex items-center justify-between">
            <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
              <Eye className="w-4 h-4 text-purple-400" />
              Live Storefront Preview
            </h2>
            <span className="text-[10px] font-mono text-slate-400">
              Snowfall: <strong className={form.snowfallEnabled ? 'text-cyan-300' : 'text-slate-500'}>{form.snowfallEnabled ? `ON (${form.snowIntensity})` : 'OFF'}</strong>
              {' • '}
              Banner: <strong className={form.bannerEnabled ? 'text-amber-300' : 'text-slate-500'}>{form.bannerEnabled ? 'ON' : 'OFF'}</strong>
            </span>
          </div>

          {/* Preview 1: Global Top Promo Bar */}
          <div className="space-y-1.5">
            <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-slate-500">
              1. Global Top Promo Bar (All Storefront Pages)
            </span>
            <div className="rounded-xl overflow-hidden border border-amber-400/25 bg-gradient-to-r from-[#240a1e] via-[#130e29] to-[#0a1d26] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/40 text-amber-300 text-[10px] font-extrabold uppercase tracking-wider">
                  <Snowflake className="w-3 h-3 text-cyan-300" />
                  {form.badgeText || 'CHRISTMAS SALE'}
                </span>
                <span className="font-semibold text-white truncate max-w-lg">
                  {form.headline || 'Christmas Mega Sale'}
                </span>
                {form.countdownEnabled && previewTime && !previewTime.expired && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/40 border border-white/10 font-mono tabular-nums text-[11px] font-bold text-cyan-300">
                    <Clock className="w-3 h-3 text-amber-300" />
                    {previewTime.days > 0 ? `${previewTime.days}d ` : ''}
                    {pad(previewTime.hours)}h:{pad(previewTime.minutes)}m:{pad(previewTime.seconds)}s
                  </span>
                )}
                <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-amber-300 underline decoration-amber-400/50">
                  {form.ctaText || 'Shop Now'} <ArrowRight className="w-3 h-3" />
                </span>
              </div>
            </div>
          </div>

          {/* Preview 2: Featured Hero Banner Card */}
          <div className="space-y-1.5">
            <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-slate-500">
              2. Featured Christmas Sale Card (Homepage &amp; Free Fire Top-Up Page)
            </span>
            <ChristmasSaleBannerCard initialPromo={form} variant="hero" isPreview />
          </div>
        </div>
      </form>
    </div>
  );
}
