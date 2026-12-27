'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Home,
  ChevronRight,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Trash2,
  ShieldCheck,
  Send,
  Clock,
  ArrowLeft,
} from 'lucide-react';
import type { AccountSubmission } from '@/lib/accountsStore';

export default function SellAccountPage() {
  const [userId, setUserId] = useState<string | null>(null);
  const [mySubmissions, setMySubmissions] = useState<AccountSubmission[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // All required fields
  const [sellerName, setSellerName] = useState('');
  const [sellerWhatsapp, setSellerWhatsapp] = useState('');
  const [title, setTitle] = useState('');
  const [serverRegion, setServerRegion] = useState('SG');
  const [bindType, setBindType] = useState('Google');
  const [recoveryEmailStatus, setRecoveryEmailStatus] = useState('Clean / Changeable');
  const [accountLevel, setAccountLevel] = useState('');
  const [maskedUid, setMaskedUid] = useState('');
  const [rankBr, setRankBr] = useState('');
  const [rankCs, setRankCs] = useState('');
  const [evoGunsCount, setEvoGunsCount] = useState('0');
  const [evoGunsList, setEvoGunsList] = useState('');
  const [bundlesHighlights, setBundlesHighlights] = useState('');
  const [gunSkinsCount, setGunSkinsCount] = useState('');
  const [primeLevel, setPrimeLevel] = useState('');
  const [expectedPriceLkr, setExpectedPriceLkr] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [images, setImages] = useState<string[]>([]);

  useEffect(() => {
    async function loadUser() {
      try {
        const { createClient } = await import('@/lib/supabase/client');
        const supabase = createClient();
        const { data } = await supabase.auth.getUser();
        if (data?.user?.id) {
          setUserId(data.user.id);
          const { data: prof } = await supabase
            .from('profiles')
            .select('name')
            .eq('id', data.user.id)
            .maybeSingle();
          if (prof?.name) setSellerName(prof.name);
          const res = await fetch('/api/accounts/submissions', { cache: 'no-store' });
          const json = await res.json().catch(() => null);
          if (json?.success && Array.isArray(json.submissions)) {
            setMySubmissions(json.submissions);
          }
        }
      } catch {}
    }
    loadUser();
  }, []);

  const handleImageUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    if (!userId) {
      setFeedback({ type: 'error', text: 'Please log in first to upload screenshots.' });
      return;
    }
    setUploading(true);
    setFeedback(null);
    const uploaded: string[] = [];

    try {
      for (const file of Array.from(files).slice(0, Math.max(0, 8 - images.length))) {
        const fd = new FormData();
        fd.append('file', file);
        const res = await fetch('/api/accounts/upload-image', { method: 'POST', body: fd });
        const data = await res.json();
        if (res.ok && data.success && data.url) {
          uploaded.push(data.url);
        } else {
          setFeedback({ type: 'error', text: data.message || `Failed to upload ${file.name}` });
        }
      }
      if (uploaded.length > 0) {
        setImages((prev) => [...prev, ...uploaded].slice(0, 8));
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Image upload failed.' });
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) {
      setFeedback({ type: 'error', text: 'Please log in to your Shadow Store account to submit.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/accounts/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sellerName,
          sellerWhatsapp,
          title,
          serverRegion,
          bindType,
          recoveryEmailStatus,
          accountLevel: Number(accountLevel) || 0,
          maskedUid,
          rankBr,
          rankCs,
          evoGunsCount: Number(evoGunsCount) || 0,
          evoGunsList,
          bundlesHighlights,
          gunSkinsCount: Number(gunSkinsCount) || 0,
          primeLevel,
          expectedPriceLkr: Number(expectedPriceLkr) || 0,
          videoUrl,
          notes,
          images,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.message || 'Submission failed.' });
      } else {
        setFeedback({ type: 'success', text: data.message });
        if (data.submission) {
          setMySubmissions((prev) => [data.submission, ...prev]);
        }
        setTitle('');
        setAccountLevel('');
        setMaskedUid('');
        setEvoGunsList('');
        setBundlesHighlights('');
        setExpectedPriceLkr('');
        setVideoUrl('');
        setNotes('');
        setImages([]);
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error submitting account.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <nav className="flex items-center justify-between text-xs font-mono text-slate-400 border-b border-purple-950/30 pb-4">
        <div className="flex items-center gap-2">
          <Link href="/" className="hover:text-cyan-400 flex items-center gap-1">
            <Home className="w-3.5 h-3.5" /> Home
          </Link>
          <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
          <Link href="/accounts" className="hover:text-cyan-400">
            Accounts
          </Link>
          <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
          <span className="text-purple-300 font-bold">Sell Your Account</span>
        </div>
        <Link href="/accounts" className="text-cyan-400 hover:underline flex items-center gap-1">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Listings
        </Link>
      </nav>

      <div className="rounded-2xl bg-[#110e24] border border-purple-500/35 p-6 sm:p-8 space-y-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase text-emerald-400">
          <ShieldCheck className="w-3.5 h-3.5" /> Admin Reviewed • Safe Escrow Payout
        </span>
        <h1 className="text-2xl sm:text-3xl font-black text-white">Sell Your Free Fire Account</h1>
        <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
          Submit your account screenshots and full specs below. Do <strong className="text-white">NOT</strong> enter your login password here — Admin will contact you on WhatsApp to verify and agree on payout.
        </p>
      </div>

      {!userId && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/40 text-amber-200 text-xs flex items-center justify-between gap-3">
          <span>Please log in to submit your Free Fire account for Admin review.</span>
          <Link
            href="/login"
            className="px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-bold uppercase text-[11px] shrink-0"
          >
            Sign In
          </Link>
        </div>
      )}

      {feedback && (
        <div
          className={`p-4 rounded-xl border flex items-start gap-2.5 text-xs font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/40 text-rose-300'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="p-6 sm:p-8 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">Your Name *</label>
            <input
              required
              type="text"
              value={sellerName}
              onChange={(e) => setSellerName(e.target.value)}
              placeholder="e.g. Kasun Perera"
              className="w-full px-3.5 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">Your WhatsApp Number *</label>
            <input
              required
              type="tel"
              value={sellerWhatsapp}
              onChange={(e) => setSellerWhatsapp(e.target.value)}
              placeholder="e.g. 077 123 4567"
              className="w-full px-3.5 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-xs font-mono text-white"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">Account Headline / Title *</label>
            <input
              required
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Lv.74 SG Max Evo MP40 Cobra + Criminal Bundle Account"
              className="w-full px-3.5 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">Expected Selling Price (LKR) *</label>
            <input
              required
              type="number"
              min={500}
              value={expectedPriceLkr}
              onChange={(e) => setExpectedPriceLkr(e.target.value)}
              placeholder="e.g. 12500"
              className="w-full px-3.5 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-xs font-mono text-emerald-300"
            />
          </div>
          <div>
            <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">Account Level *</label>
            <input
              required
              type="number"
              min={1}
              max={100}
              value={accountLevel}
              onChange={(e) => setAccountLevel(e.target.value)}
              placeholder="e.g. 72"
              className="w-full px-3.5 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-xs font-mono text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">Server / Region *</label>
            <select
              value={serverRegion}
              onChange={(e) => setServerRegion(e.target.value)}
              className="w-full px-3.5 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-white"
            >
              <option value="SG">Singapore (SG)</option>
              <option value="MY">Malaysia (MY)</option>
              <option value="BD">Bangladesh (BD)</option>
              <option value="IND">India (IND)</option>
              <option value="ME">Middle East (ME)</option>
              <option value="OTHER">Other</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">Login Bind Type *</label>
            <select
              value={bindType}
              onChange={(e) => setBindType(e.target.value)}
              className="w-full px-3.5 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-white"
            >
              <option value="Google">Google</option>
              <option value="Facebook">Facebook</option>
              <option value="VK">VK</option>
              <option value="Twitter/X">Twitter / X</option>
              <option value="Apple">Apple ID</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">Recovery Email Status *</label>
            <input
              required
              type="text"
              value={recoveryEmailStatus}
              onChange={(e) => setRecoveryEmailStatus(e.target.value)}
              placeholder="e.g. Clean / Full Access Gmail"
              className="w-full px-3.5 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">Masked UID (Optional)</label>
            <input
              type="text"
              value={maskedUid}
              onChange={(e) => setMaskedUid(e.target.value)}
              placeholder="e.g. 184****291"
              className="w-full px-3.5 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-xs font-mono text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">Evo Guns Count *</label>
            <input
              type="number"
              min={0}
              value={evoGunsCount}
              onChange={(e) => setEvoGunsCount(e.target.value)}
              className="w-full px-3.5 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-xs font-mono text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">Total Gun Skins (Approx)</label>
            <input
              type="number"
              min={0}
              value={gunSkinsCount}
              onChange={(e) => setGunSkinsCount(e.target.value)}
              placeholder="e.g. 180"
              className="w-full px-3.5 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-xs font-mono text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">BR / CS Rank</label>
            <input
              type="text"
              value={rankBr}
              onChange={(e) => setRankBr(e.target.value)}
              placeholder="e.g. Heroic / Master"
              className="w-full px-3.5 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">Prime / VIP Level</label>
            <input
              type="text"
              value={primeLevel}
              onChange={(e) => setPrimeLevel(e.target.value)}
              placeholder="e.g. Prime Lv.5"
              className="w-full px-3.5 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-white"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">Evo Guns List (Levels &amp; Names)</label>
            <textarea
              rows={2}
              value={evoGunsList}
              onChange={(e) => setEvoGunsList(e.target.value)}
              placeholder="e.g. MP40 Predatory Cobra Max, AK Blue Flame Draco Lv.7, M1014 Green Flame Lv.6"
              className="w-full px-3.5 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-white"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">Rare Bundles &amp; Vault Highlights</label>
            <textarea
              rows={2}
              value={bundlesHighlights}
              onChange={(e) => setBundlesHighlights(e.target.value)}
              placeholder="e.g. Red Criminal, Bunny Warrior, Season 4/5 items, 15+ Incubator skins"
              className="w-full px-3.5 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-white"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">Vault Video Link (YouTube / TikTok / Drive — Optional)</label>
            <input
              type="url"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="https://..."
              className="w-full px-3.5 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-xs font-mono text-white"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">Additional Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Any extra info about your account (do NOT share passwords here)"
              className="w-full px-3.5 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-white"
            />
          </div>
        </div>

        {/* Multi-Screenshot Uploader */}
        <div className="space-y-3 pt-2 border-t border-white/[0.06]">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
              <Upload className="w-4 h-4 text-cyan-400" /> Upload Account Screenshots (1–8 Photos) *
            </label>
            <span className="text-[11px] font-mono text-slate-400">{images.length} / 8 uploaded</span>
          </div>

          <label className="flex flex-col items-center justify-center p-6 rounded-xl bg-[#080711] border-2 border-dashed border-purple-900/70 hover:border-purple-500/70 cursor-pointer transition-all">
            {uploading ? (
              <div className="flex items-center gap-2 text-cyan-300 text-xs font-bold">
                <Loader2 className="w-4 h-4 animate-spin" /> Uploading screenshots...
              </div>
            ) : (
              <div className="text-center space-y-1">
                <p className="text-xs font-bold text-slate-200">Click to select Profile, Vault, Evo Guns &amp; Lobby screenshots</p>
                <p className="text-[10px] font-mono text-slate-500">JPEG, PNG or WebP (max 5MB each)</p>
              </div>
            )}
            <input
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              disabled={uploading || images.length >= 8}
              onChange={(e) => handleImageUpload(e.target.files)}
              className="hidden"
            />
          </label>

          {images.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {images.map((url, idx) => (
                <div key={idx} className="relative group rounded-xl overflow-hidden border border-white/10 aspect-video bg-[#080711]">
                  <img src={url} alt={`Upload ${idx + 1}`} className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute top-1.5 right-1.5 p-1.5 rounded-lg bg-rose-600/90 text-white opacity-90 hover:opacity-100"
                    title="Remove photo"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={submitting || uploading || !userId}
          className="w-full py-3.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-purple-900/40 transition-all disabled:opacity-50 min-h-[48px]"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" /> Submitting for Review...
            </>
          ) : (
            <>
              <Send className="w-4 h-4" /> Submit Account for Admin Review
            </>
          )}
        </button>
      </form>

      {/* User's Previous Submissions */}
      {mySubmissions.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
            <Clock className="w-4 h-4 text-cyan-400" /> Your Submitted Accounts ({mySubmissions.length})
          </h2>
          <div className="space-y-3">
            {mySubmissions.map((sub) => (
              <div
                key={sub.id}
                className="p-4 rounded-xl bg-[#110e24] border border-purple-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-bold text-white">{sub.title}</p>
                  <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                    Lv.{sub.account_level} • {sub.server_region} • Expected: LKR {sub.expected_price_lkr.toLocaleString()}
                  </p>
                  {sub.admin_feedback && (
                    <p className="text-xs text-cyan-300 mt-1">Admin Note: {sub.admin_feedback}</p>
                  )}
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-[10px] font-mono font-bold uppercase border self-start sm:self-center ${
                    sub.status === 'converted' || sub.status === 'approved'
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : sub.status === 'rejected'
                      ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                      : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  }`}
                >
                  {sub.status}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
