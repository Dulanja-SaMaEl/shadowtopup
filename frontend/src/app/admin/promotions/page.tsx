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
} from 'lucide-react';
import ChristmasSaleBannerCard, { computeTimeLeft } from '@/components/ChristmasSaleBannerCard';
import ChristmasSnowfall from '@/components/ChristmasSnowfall';
import type { SeasonalPromoConfig, SnowIntensity } from '@/lib/seasonalPromoService';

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
          setForm(json.promo);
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
          setForm(json.promo);
          setDateInput(toDatetimeLocalValue(json.promo.saleEndAt || ''));
        }
        setFeedback({
          type: 'success',
          message: 'Saved! Snowfall animation and Christmas sales banner are now live on the storefront.',
        });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Network error while saving settings.' });
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = () => {
    setForm({ ...DEFAULT_FORM, updatedAt: form.updatedAt });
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
            Christmas Snowfall &amp; Sales Banner
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Toggle storefront snowfall, edit Christmas sale copy, and schedule your live countdown timer without code changes.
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
