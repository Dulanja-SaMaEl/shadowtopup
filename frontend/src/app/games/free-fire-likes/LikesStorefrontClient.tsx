'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ThumbsUp,
  Home,
  ChevronRight,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Search,
  Loader2,
  Zap,
  CalendarClock,
  ShieldCheck,
  Copy,
  Check,
  Upload,
  CreditCard,
  ArrowRight,
  Sparkles,
  UserCheck,
  History,
} from 'lucide-react';
import {
  VisaLogo,
  MastercardLogo,
  EzCashLogo,
  ShadowWalletLogo,
  BankTransferLogo,
  GenieLogo,
} from '@/components/PaymentLogos';
import type { LikeOrderRecord, LikePackageConfig } from '@/lib/ffLikesStore';
import type { LikesCheckIdResult } from '@/lib/ffLikesService';

interface PublicLikesConfig {
  customerEnabled: boolean;
  comingSoonTitle: string;
  comingSoonMessage: string;
  packages: LikePackageConfig[];
}

const GATEWAY_FEE_PERCENT = 0.0275;

export default function LikesStorefrontClient({ initialConfig }: { initialConfig: PublicLikesConfig }) {
  const searchParams = useSearchParams();
  const [config] = useState<PublicLikesConfig>(initialConfig);

  // Auth & pricing role
  const [userId, setUserId] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<'normal' | 'silver' | 'gold' | 'admin'>('normal');
  const [walletBalance, setWalletBalance] = useState<number | null>(null);

  // Step 1: UID Check
  const [playerUid, setPlayerUid] = useState('');
  const [checkingUid, setCheckingUid] = useState(false);
  const [verifiedPlayer, setVerifiedPlayer] = useState<LikesCheckIdResult['data'] | null>(null);
  const [uidError, setUidError] = useState<string | null>(null);

  // Step 2: Package selection
  const [pkgTab, setPkgTab] = useState<'instant' | 'subscription'>('instant');
  const [selectedPkgKey, setSelectedPkgKey] = useState<string>(initialConfig.packages[0]?.key || 'like_100');

  // Step 3: Payment method (All 4 existing payment methods)
  const [paymentMethod, setPaymentMethod] = useState<'shadow_wallet' | 'dialog_pay' | 'ez_cash' | 'bank_transfer'>('shadow_wallet');
  const [ezCashTrxId, setEzCashTrxId] = useState('');
  const [copiedEz, setCopiedEz] = useState(false);
  const ezCashReceiverNumber = process.env.NEXT_PUBLIC_EZCASH_NUMBER || '0765604635';
  const ezCashReceiverName = process.env.NEXT_PUBLIC_EZCASH_NAME || 'Shadow Store';

  // Bank accounts & receipt upload
  const [bankAccounts, setBankAccounts] = useState<any[]>([]);
  const [selectedBankId, setSelectedBankId] = useState('');
  const [copiedBank, setCopiedBank] = useState<string | null>(null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);

  // Checkout state
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [recentOrders, setRecentOrders] = useState<LikeOrderRecord[]>([]);
  const [completedReceipt, setCompletedReceipt] = useState<LikeOrderRecord | null>(null);

  const getPriceForRole = (pkg: LikePackageConfig): number => {
    if (userRole === 'gold' || userRole === 'admin') return Number(pkg.goldPrice || pkg.silverPrice || pkg.normalPrice);
    if (userRole === 'silver') return Number(pkg.silverPrice || pkg.normalPrice);
    return Number(pkg.normalPrice);
  };

  const loadMyOrders = useCallback(async () => {
    try {
      const res = await fetch('/api/likes/my-orders', { cache: 'no-store' });
      const data = await res.json();
      if (data.success && Array.isArray(data.orders)) {
        setRecentOrders(data.orders);
        const returnedId = searchParams.get('order_id');
        if (returnedId) {
          const match = data.orders.find((o: LikeOrderRecord) => o.id === returnedId);
          if (match) setCompletedReceipt(match);
        }
      }
    } catch {}
  }, [searchParams]);

  useEffect(() => {
    const paymentState = searchParams.get('payment');
    if (paymentState === 'success') {
      setFeedback({
        type: 'success',
        text: 'Card payment confirmed and your Free Fire Profile Likes have been delivered!',
      });
    } else if (paymentState === 'refunded') {
      setFeedback({
        type: 'info',
        text: 'Card payment succeeded, but Likes delivery could not complete. Full amount was automatically credited to your Shadow Wallet.',
      });
    } else if (paymentState === 'cancelled') {
      setFeedback({
        type: 'error',
        text: 'Card payment was cancelled before completion.',
      });
    } else if (paymentState === 'pending') {
      setFeedback({
        type: 'info',
        text: 'Your card payment is still verifying. Refresh in a few seconds to view delivery status.',
      });
    }
  }, [searchParams]);

  useEffect(() => {
    if (!config.customerEnabled) return;

    async function hydrateUserAndBanks() {
      try {
        const [{ createClient }, bankRes] = await Promise.all([
          import('@/lib/supabase/client'),
          fetch('/api/bank-details'),
        ]);

        const bankData = await bankRes.json().catch(() => null);
        if (bankData?.success && Array.isArray(bankData.accounts) && bankData.accounts.length > 0) {
          setBankAccounts(bankData.accounts);
          setSelectedBankId(bankData.accounts[0].id);
        }

        const supabase = createClient();
        const { data: authData } = await supabase.auth.getUser();
        if (authData?.user?.id) {
          setUserId(authData.user.id);
          const [{ data: profile }, walletRes] = await Promise.all([
            supabase.from('profiles').select('role').eq('id', authData.user.id).maybeSingle(),
            fetch(`/api/wallet/balance?user_id=${encodeURIComponent(authData.user.id)}`),
          ]);
          if (profile?.role) {
            setUserRole(profile.role as any);
          }
          const walletData = await walletRes.json().catch(() => null);
          if (walletData?.success) {
            setWalletBalance(Number(walletData.wallet_balance || 0));
          }
          await loadMyOrders();
        }
      } catch (err) {
        console.warn('[FFLikes Client] Hydrate note:', err);
      }
    }

    hydrateUserAndBanks();
  }, [config.customerEnabled, loadMyOrders]);

  const handleCheckUid = async () => {
    const clean = playerUid.trim();
    if (!/^\d{7,15}$/.test(clean)) {
      setUidError('Please enter a valid Free Fire Player UID (7–15 digits).');
      return;
    }
    setCheckingUid(true);
    setUidError(null);
    setVerifiedPlayer(null);
    try {
      const res = await fetch(`/api/likes/check-id?uid=${encodeURIComponent(clean)}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success || !data.data) {
        setUidError(data.message || 'Could not verify Player UID.');
      } else {
        setVerifiedPlayer(data.data);
      }
    } catch (err: any) {
      setUidError(err?.message || 'Network error verifying Player UID.');
    } finally {
      setCheckingUid(false);
    }
  };

  const selectedPkg = config.packages.find((p) => p.key === selectedPkgKey) || config.packages[0] || null;
  const basePrice = selectedPkg ? getPriceForRole(selectedPkg) : 0;
  const gatewayFee = paymentMethod === 'dialog_pay' ? Math.round(basePrice * GATEWAY_FEE_PERCENT * 100) / 100 : 0;
  const payableTotal = Math.round((basePrice + gatewayFee) * 100) / 100;

  const handleCheckout = async () => {
    if (!selectedPkg) return;
    if (!userId) {
      setFeedback({ type: 'error', text: 'Please log in to your Shadow Store account to place an order.' });
      return;
    }
    const cleanUid = (verifiedPlayer?.uid || playerUid).trim();
    if (!/^\d{7,15}$/.test(cleanUid)) {
      setFeedback({ type: 'error', text: 'Please enter and verify a valid 7–15 digit Free Fire Player UID first.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    setCompletedReceipt(null);

    try {
      // 1. Visa / Mastercard (Dialog Pay / Genie Business)
      if (paymentMethod === 'dialog_pay') {
        const res = await fetch('/api/likes/dialogpay/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ packageKey: selectedPkg.key, playerUid: cleanUid }),
        });
        const data = await res.json();
        if (!res.ok || !data.success || !data.paymentUrl) {
          setFeedback({ type: 'error', text: data.message || 'Could not start card checkout.' });
          setSubmitting(false);
          return;
        }
        window.location.href = data.paymentUrl;
        return;
      }

      // 2. Bank Transfer — upload receipt first if attached
      let uploadedReceiptUrl: string | null = null;
      if (paymentMethod === 'bank_transfer') {
        if (!receiptFile) {
          setFeedback({ type: 'error', text: 'Please upload your bank transfer receipt slip before submitting.' });
          setSubmitting(false);
          return;
        }
        const formData = new FormData();
        formData.append('file', receiptFile);
        const upRes = await fetch('/api/upload-receipt', { method: 'POST', body: formData });
        const upData = await upRes.json();
        if (!upRes.ok || !upData.success || !upData.url) {
          setFeedback({ type: 'error', text: upData.message || 'Receipt upload failed.' });
          setSubmitting(false);
          return;
        }
        uploadedReceiptUrl = upData.url;
      }

      // 3. Shadow Wallet / eZ Cash / Bank Transfer
      if (paymentMethod === 'ez_cash' && !ezCashTrxId.trim()) {
        setFeedback({ type: 'error', text: 'Please enter your Dialog eZ Cash Transaction ID (RN).' });
        setSubmitting(false);
        return;
      }

      const res = await fetch('/api/likes/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          packageKey: selectedPkg.key,
          playerUid: cleanUid,
          paymentMethod,
          ezCashTrxId: paymentMethod === 'ez_cash' ? ezCashTrxId.trim() : undefined,
          receiptUrl: uploadedReceiptUrl,
        }),
      });
      const data = await res.json();

      if (typeof data.newWalletBalance === 'number') {
        setWalletBalance(data.newWalletBalance);
      }

      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.message || 'Could not complete your Likes order.' });
      } else {
        setFeedback({ type: 'success', text: data.message || 'Likes order processed successfully!' });
        if (data.order) setCompletedReceipt(data.order);
        setEzCashTrxId('');
        setReceiptFile(null);
        await loadMyOrders();
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error submitting order.' });
    } finally {
      setSubmitting(false);
    }
  };

  const instantPackages = config.packages.filter((p) => p.orderType === 'like_100' || p.orderType === 'like_200');
  const subscriptionPackages = config.packages.filter((p) => p.orderType === 'sub_100' || p.orderType === 'sub_200');
  const displayedPackages = pkgTab === 'instant' ? instantPackages : subscriptionPackages;
  const activeBank = bankAccounts.find((b) => b.id === selectedBankId) || bankAccounts[0] || null;

  // ===========================================================================
  // COMING SOON VIEW (Default customer-facing mode until toggled Live in Admin)
  // ===========================================================================
  if (!config.customerEnabled) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        <nav
          aria-label="Breadcrumb"
          className="flex items-center gap-2 text-xs font-mono text-slate-400 border-b border-purple-950/30 pb-4"
        >
          <Link href="/" className="hover:text-cyan-400 flex items-center gap-1 transition-colors">
            <Home className="w-3.5 h-3.5" /> Home
          </Link>
          <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
          <Link href="/games" className="hover:text-cyan-400 transition-colors">
            Games Catalog
          </Link>
          <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
          <span className="text-amber-300 font-bold">Free Fire Profile Likes</span>
        </nav>

        {/* Hero Coming Soon Card */}
        <section className="relative overflow-hidden rounded-2xl bg-[#110e24] border border-amber-500/35 p-6 sm:p-10 shadow-2xl">
          <div className="absolute inset-0 cyber-grid opacity-25 pointer-events-none [mask-image:radial-gradient(ellipse_at_center,black_40%,transparent_80%)]" />
          <div className="relative z-10 max-w-3xl space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[11px] font-mono font-bold uppercase tracking-wider">
              <Clock className="w-3.5 h-3.5" /> Launching Soon on Shadow Store
            </div>

            <div className="flex items-start gap-4">
              <div className="w-14 h-14 rounded-2xl bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center text-cyan-300 shrink-0">
                <ThumbsUp className="w-7 h-7" />
              </div>
              <div className="space-y-2">
                <h1 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
                  {config.comingSoonTitle}
                </h1>
                <p className="text-sm text-slate-300 leading-relaxed">
                  {config.comingSoonMessage}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href="/games/free-fire"
                className="px-5 py-3 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 shadow-lg shadow-purple-900/40 transition-all"
              >
                Recharge Free Fire Diamonds <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href="/games"
                className="px-5 py-3 rounded-xl bg-[#080711] hover:bg-[#16122e] border border-white/10 text-slate-200 text-xs font-bold uppercase tracking-wider transition-all"
              >
                Back to Games Catalog
              </Link>
            </div>
          </div>
        </section>

        {/* Preview of Upcoming Packages */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-400" /> Upcoming Likes Packages Preview
            </h2>
            <span className="text-[11px] font-mono text-slate-400">Checkout opens soon</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {config.packages.map((pkg) => (
              <div
                key={pkg.key}
                className="p-5 rounded-2xl bg-[#110e24]/80 border border-white/[0.07] flex flex-col justify-between space-y-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-[10px] font-mono font-bold uppercase">
                      {pkg.badge || (pkg.days > 1 ? 'SUBSCRIPTION' : 'INSTANT')}
                    </span>
                    <span className="text-[10px] font-mono uppercase text-amber-300">Coming Soon</span>
                  </div>
                  <h3 className="text-base font-bold text-white">{pkg.name}</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{pkg.subtitle}</p>
                </div>
                <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between">
                  <span className="text-xs font-mono text-slate-400">Starting From</span>
                  <span className="text-sm font-black font-mono text-emerald-400">
                    LKR {Number(pkg.normalPrice).toLocaleString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Supported Payment Methods */}
        <section className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-1">
            <h2 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" /> All Shadow Store Payment Methods Ready
            </h2>
            <p className="text-xs text-slate-400">
              Supports Visa &amp; Mastercard (Dialog Genie), Shadow Wallet, Dialog eZ Cash, and Direct Bank Transfer at launch.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <VisaLogo className="w-10 h-7" />
            <MastercardLogo className="w-10 h-7" />
            <GenieLogo className="w-12 h-7" />
            <ShadowWalletLogo className="w-10 h-7" />
            <EzCashLogo className="w-14 h-7" />
            <BankTransferLogo className="w-10 h-7" />
          </div>
        </section>
      </div>
    );
  }

  // ===========================================================================
  // LIVE STOREFRONT VIEW (Activated when toggled Live in /admin/likes)
  // ===========================================================================
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Breadcrumb */}
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-2 text-xs font-mono text-slate-400 border-b border-purple-950/30 pb-4"
      >
        <Link href="/" className="hover:text-cyan-400 flex items-center gap-1 transition-colors">
          <Home className="w-3.5 h-3.5" /> Home
        </Link>
        <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
        <Link href="/games" className="hover:text-cyan-400 transition-colors">
          Games Catalog
        </Link>
        <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
        <span className="text-cyan-400 font-bold">Free Fire Profile Likes</span>
      </nav>

      {/* Header */}
      <div className="relative overflow-hidden rounded-2xl bg-[#110e24] border border-cyan-500/35 p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
        <div className="absolute inset-0 cyber-grid opacity-25 pointer-events-none" />
        <div className="relative z-10 flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0">
            <ThumbsUp className="w-7 h-7" />
          </div>
          <div>
            <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5" /> Automated Instant Delivery
            </span>
            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">Free Fire Profile Likes</h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1">
              Verify your Free Fire UID for free, pick 100 / 200 Likes or a Daily Subscription, and pay with any Shadow Store payment method.
            </p>
          </div>
        </div>
      </div>

      {/* Feedback & Instant Delivery Receipt */}
      {feedback && (
        <div
          className={`p-4 rounded-xl border flex items-start gap-3 text-xs font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
              : feedback.type === 'info'
              ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-200'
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

      {completedReceipt && (
        <div className="p-5 rounded-2xl bg-emerald-500/10 border border-emerald-500/40 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-emerald-300 uppercase tracking-wider flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" /> Likes Order Receipt #{completedReceipt.id.slice(0, 6).toUpperCase()}
            </h2>
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 text-[10px] font-mono font-bold uppercase">
              {completedReceipt.status.replace('_', ' ')}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
            <div>
              <span className="text-[10px] text-slate-400 block">Player UID</span>
              <span className="text-white font-bold">{completedReceipt.player_uid}</span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">Package</span>
              <span className="text-white font-bold">{completedReceipt.package_name}</span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">Likes Progress</span>
              <span className="text-emerald-300 font-bold">
                {completedReceipt.likes_before !== null && completedReceipt.likes_after !== null
                  ? `${completedReceipt.likes_before.toLocaleString()} → ${completedReceipt.likes_after.toLocaleString()} (+${completedReceipt.likes_given})`
                  : `+${completedReceipt.likes_given || completedReceipt.likes_requested}`}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">Amount Paid</span>
              <span className="text-white font-bold">LKR {Number(completedReceipt.amount_lkr).toFixed(2)}</span>
            </div>
          </div>
        </div>
      )}

      {/* Main 2-Column Checkout Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {/* STEP 1: Verify Player UID */}
          <div className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-4">
            <h2 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-xs font-mono flex items-center justify-center">
                1
              </span>
              Enter &amp; Verify Free Fire Player UID
            </h2>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                inputMode="numeric"
                value={playerUid}
                onChange={(e) => {
                  setPlayerUid(e.target.value.replace(/\D/g, ''));
                  setVerifiedPlayer(null);
                  setUidError(null);
                }}
                placeholder="Enter Free Fire UID (7–15 digits)"
                className="flex-1 px-4 py-3.5 rounded-xl bg-[#080711] border border-purple-950/70 text-sm font-mono text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500/60"
              />
              <button
                type="button"
                onClick={handleCheckUid}
                disabled={checkingUid}
                className="px-6 py-3.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all disabled:opacity-50 min-h-[44px]"
              >
                {checkingUid ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                Verify UID
              </button>
            </div>

            {uidError && <p className="text-xs text-rose-400 font-medium">{uidError}</p>}

            {verifiedPlayer && (
              <div className="p-4 rounded-xl bg-[#080711] border border-emerald-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <UserCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                  <div>
                    <p className="text-sm font-bold text-white">{verifiedPlayer.name}</p>
                    <p className="text-[11px] font-mono text-slate-400">
                      Current Likes: <span className="text-cyan-300 font-bold">{verifiedPlayer.current_likes.toLocaleString()}</span> • 24h Capacity Left:{' '}
                      <span className="text-emerald-400 font-bold">{verifiedPlayer.remaining_likes_capacity}</span>
                    </p>
                  </div>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-[10px] font-mono font-bold uppercase border self-start sm:self-center ${
                    verifiedPlayer.eligible_now
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  }`}
                >
                  {verifiedPlayer.eligible_now ? 'Ready for Instant Likes' : `24h Cap (${verifiedPlayer.hours_until_eligible}h left)`}
                </span>
              </div>
            )}
          </div>

          {/* STEP 2: Select Likes Package */}
          <div className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-xs font-mono flex items-center justify-center">
                  2
                </span>
                Select Likes Package
              </h2>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPkgTab('instant');
                    if (instantPackages[0]) setSelectedPkgKey(instantPackages[0].key);
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-all ${
                    pkgTab === 'instant'
                      ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-300'
                      : 'bg-[#080711] border-white/[0.08] text-slate-400'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5" /> Instant Likes ({instantPackages.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPkgTab('subscription');
                    if (subscriptionPackages[0]) setSelectedPkgKey(subscriptionPackages[0].key);
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-all ${
                    pkgTab === 'subscription'
                      ? 'bg-purple-500/15 border-purple-500/50 text-purple-300'
                      : 'bg-[#080711] border-white/[0.08] text-slate-400'
                  }`}
                >
                  <CalendarClock className="w-3.5 h-3.5" /> Daily Subscriptions ({subscriptionPackages.length})
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {displayedPackages.map((pkg) => {
                const isSelected = selectedPkg?.key === pkg.key;
                const price = getPriceForRole(pkg);
                return (
                  <button
                    key={pkg.key}
                    type="button"
                    onClick={() => setSelectedPkgKey(pkg.key)}
                    className={`p-4 rounded-xl border text-left transition-all flex flex-col justify-between gap-3 ${
                      isSelected
                        ? 'bg-cyan-500/10 border-cyan-400 shadow-[0_0_20px_rgba(6,182,212,0.18)]'
                        : 'bg-[#080711] border-white/[0.07] hover:border-purple-500/50'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono font-bold uppercase text-cyan-300">
                          {pkg.badge || 'LIKES PACK'}
                        </span>
                        {isSelected && <CheckCircle2 className="w-4 h-4 text-cyan-400" />}
                      </div>
                      <h3 className="text-sm font-bold text-white">{pkg.name}</h3>
                      <p className="text-[11px] text-slate-400">{pkg.subtitle}</p>
                    </div>
                    <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between">
                      <span className="text-[10px] font-mono uppercase text-slate-500">{userRole} price</span>
                      <span className="text-base font-black font-mono text-emerald-400">
                        LKR {price.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* STEP 3: Payment Method (All 4 Existing Payment Types) */}
          <div className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-5">
            <h2 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-xs font-mono flex items-center justify-center">
                3
              </span>
              Select Payment Method
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* 1. Shadow Wallet */}
              <button
                type="button"
                onClick={() => setPaymentMethod('shadow_wallet')}
                className={`p-4 rounded-xl border text-left transition-all flex items-center gap-3 min-h-[64px] ${
                  paymentMethod === 'shadow_wallet'
                    ? 'bg-purple-500/15 border-purple-400'
                    : 'bg-[#080711] border-white/[0.07] hover:border-purple-600/50'
                }`}
              >
                <ShadowWalletLogo className="w-10 h-7" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white">Shadow Wallet</p>
                  <p className="text-[11px] font-mono text-slate-400 truncate">
                    {walletBalance !== null ? `Bal: LKR ${walletBalance.toLocaleString()}` : 'Instant • 0% Fee'}
                  </p>
                </div>
              </button>

              {/* 2. Visa / Mastercard (Dialog Pay / Genie) */}
              <button
                type="button"
                onClick={() => setPaymentMethod('dialog_pay')}
                className={`p-4 rounded-xl border text-left transition-all flex items-center gap-3 min-h-[64px] ${
                  paymentMethod === 'dialog_pay'
                    ? 'bg-cyan-500/15 border-cyan-400'
                    : 'bg-[#080711] border-white/[0.07] hover:border-purple-600/50'
                }`}
              >
                <div className="flex items-center gap-1 shrink-0">
                  <VisaLogo className="w-8 h-5" />
                  <MastercardLogo className="w-8 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white">Visa / Mastercard</p>
                  <p className="text-[11px] font-mono text-slate-400">Dialog Genie (+2.75% fee)</p>
                </div>
              </button>

              {/* 3. Dialog eZ Cash */}
              <button
                type="button"
                onClick={() => setPaymentMethod('ez_cash')}
                className={`p-4 rounded-xl border text-left transition-all flex items-center gap-3 min-h-[64px] ${
                  paymentMethod === 'ez_cash'
                    ? 'bg-amber-500/15 border-amber-400'
                    : 'bg-[#080711] border-white/[0.07] hover:border-purple-600/50'
                }`}
              >
                <EzCashLogo className="w-12 h-7" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white">Dialog eZ Cash</p>
                  <p className="text-[11px] font-mono text-slate-400">Auto SMS verify • Instant</p>
                </div>
              </button>

              {/* 4. Direct Bank Transfer */}
              <button
                type="button"
                onClick={() => setPaymentMethod('bank_transfer')}
                className={`p-4 rounded-xl border text-left transition-all flex items-center gap-3 min-h-[64px] ${
                  paymentMethod === 'bank_transfer'
                    ? 'bg-emerald-500/15 border-emerald-400'
                    : 'bg-[#080711] border-white/[0.07] hover:border-purple-600/50'
                }`}
              >
                <BankTransferLogo className="w-10 h-7" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white">Direct Bank Transfer</p>
                  <p className="text-[11px] font-mono text-slate-400">Upload slip • Admin verified</p>
                </div>
              </button>
            </div>

            {/* eZ Cash Instructions */}
            {paymentMethod === 'ez_cash' && (
              <div className="p-4 rounded-xl bg-[#080711] border border-amber-500/35 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-amber-300">Send exact LKR {basePrice.toLocaleString()} via Dialog eZ Cash</p>
                    <p className="text-xs font-mono text-white mt-0.5">
                      {ezCashReceiverNumber} ({ezCashReceiverName})
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(ezCashReceiverNumber);
                      setCopiedEz(true);
                      setTimeout(() => setCopiedEz(false), 2000);
                    }}
                    className="px-3 py-2 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-bold flex items-center gap-1.5"
                  >
                    {copiedEz ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedEz ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <input
                  type="text"
                  value={ezCashTrxId}
                  onChange={(e) => setEzCashTrxId(e.target.value)}
                  placeholder="Enter eZ Cash RN / Transaction ID from SMS"
                  className="w-full px-3.5 py-3 rounded-xl bg-[#110e24] border border-purple-950/70 text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>
            )}

            {/* Bank Transfer Instructions & Receipt Upload */}
            {paymentMethod === 'bank_transfer' && (
              <div className="p-4 rounded-xl bg-[#080711] border border-emerald-500/35 space-y-3">
                {bankAccounts.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-2">
                      {bankAccounts.map((acc) => (
                        <button
                          key={acc.id}
                          type="button"
                          onClick={() => setSelectedBankId(acc.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                            selectedBankId === acc.id
                              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                              : 'bg-[#110e24] border-white/10 text-slate-400'
                          }`}
                        >
                          {acc.bank_name}
                        </button>
                      ))}
                    </div>
                    {activeBank && (
                      <div className="p-3 rounded-lg bg-[#110e24] border border-white/[0.06] flex items-center justify-between gap-2 text-xs font-mono">
                        <div>
                          <div className="text-white font-bold">{activeBank.bank_name} — {activeBank.branch || 'Main'}</div>
                          <div className="text-emerald-400 font-bold">{activeBank.account_number}</div>
                          <div className="text-slate-400 text-[11px]">{activeBank.account_name}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(activeBank.account_number);
                            setCopiedBank(activeBank.id);
                            setTimeout(() => setCopiedBank(null), 2000);
                          }}
                          className="px-3 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center gap-1"
                        >
                          {copiedBank === activeBank.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          Copy
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <label className="flex items-center justify-center gap-2 p-4 rounded-xl border border-dashed border-emerald-500/40 bg-[#110e24]/60 hover:bg-[#110e24] cursor-pointer text-xs text-slate-300 transition-colors">
                  <Upload className="w-4 h-4 text-emerald-400" />
                  <span>{receiptFile ? `Selected: ${receiptFile.name}` : 'Click to upload Bank Transfer Receipt (PNG / JPG / PDF)'}</span>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    className="hidden"
                    onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>
            )}
          </div>
        </div>

        {/* Right Sticky Order Summary */}
        <div className="space-y-6">
          <div className="p-6 rounded-2xl bg-[#110e24] border border-cyan-500/35 space-y-5 sticky top-24">
            <h2 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-cyan-400" /> Order Summary
            </h2>

            <div className="space-y-2.5 text-xs font-mono border-y border-white/[0.07] py-4">
              <div className="flex justify-between">
                <span className="text-slate-400">Player UID</span>
                <span className="text-white font-bold">{verifiedPlayer?.uid || playerUid || 'Not entered'}</span>
              </div>
              {verifiedPlayer?.name && (
                <div className="flex justify-between">
                  <span className="text-slate-400">Nickname</span>
                  <span className="text-cyan-300 font-bold">{verifiedPlayer.name}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-400">Package</span>
                <span className="text-white font-bold text-right">{selectedPkg?.name || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Subtotal</span>
                <span className="text-white">LKR {basePrice.toFixed(2)}</span>
              </div>
              {gatewayFee > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-400">Card Fee (2.75%)</span>
                  <span className="text-amber-300">+LKR {gatewayFee.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-white/[0.06] text-sm">
                <span className="text-slate-300 font-bold">Total</span>
                <span className="text-emerald-400 font-black">LKR {payableTotal.toFixed(2)}</span>
              </div>
            </div>

            {!userId ? (
              <Link
                href="/login?redirect=/games/free-fire-likes"
                className="w-full py-3.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all"
              >
                Login to Complete Order <ArrowRight className="w-4 h-4" />
              </Link>
            ) : (
              <button
                type="button"
                onClick={handleCheckout}
                disabled={submitting}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-cyan-900/30 transition-all disabled:opacity-50 min-h-[46px]"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                {submitting
                  ? 'Processing Order...'
                  : paymentMethod === 'dialog_pay'
                  ? `Pay LKR ${payableTotal.toFixed(2)} by Card`
                  : paymentMethod === 'bank_transfer'
                  ? 'Submit Bank Receipt'
                  : `Confirm & Send Likes`}
              </button>
            )}

            <p className="text-[11px] text-slate-400 leading-relaxed">
              Protected by automated failure guard: if instant Likes cannot be delivered, your payment is automatically refunded to your Shadow Wallet.
            </p>
          </div>

          {/* Recent Likes Orders */}
          {recentOrders.length > 0 && (
            <div className="p-5 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-3">
              <h3 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-2">
                <History className="w-4 h-4 text-purple-400" /> Your Recent Likes Orders
              </h3>
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {recentOrders.slice(0, 8).map((ord) => (
                  <div
                    key={ord.id}
                    className="p-3 rounded-xl bg-[#080711] border border-white/[0.05] text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">{ord.package_name}</span>
                      <span
                        className={`text-[10px] font-mono font-bold uppercase ${
                          ord.status === 'completed'
                            ? 'text-emerald-400'
                            : ord.status === 'refunded'
                            ? 'text-cyan-300'
                            : 'text-amber-300'
                        }`}
                      >
                        {ord.status.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                      <span>UID {ord.player_uid}</span>
                      <span>LKR {Number(ord.amount_lkr).toFixed(2)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
