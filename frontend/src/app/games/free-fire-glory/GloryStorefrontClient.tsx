'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Trophy,
  Home,
  ChevronRight,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Zap,
  ShieldCheck,
  Copy,
  Check,
  Upload,
  ArrowRight,
  Sparkles,
  Activity,
  RefreshCw,
} from 'lucide-react';
import {
  VisaLogo,
  MastercardLogo,
  EzCashLogo,
  ShadowWalletLogo,
  BankTransferLogo,
  GenieLogo,
} from '@/components/PaymentLogos';
import type { GloryOrderRecord, GloryPackageConfig, PublicFFGloryConfig } from '@/lib/ffGloryStore';

const GATEWAY_FEE_PERCENT = 0.0275;

export default function GloryStorefrontClient({ initialConfig }: { initialConfig: PublicFFGloryConfig }) {
  const searchParams = useSearchParams();
  const [config] = useState<PublicFFGloryConfig>(initialConfig);

  const [userId, setUserId] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<'normal' | 'silver' | 'gold' | 'admin'>('normal');
  const [walletBalance, setWalletBalance] = useState<number | null>(null);

  // Inputs
  const [clanId, setClanId] = useState('');
  const [region, setRegion] = useState<string>(initialConfig.regions[0]?.code || 'sg');
  const [selectedPkgKey, setSelectedPkgKey] = useState<string>(initialConfig.packages[0]?.key || 'glory_10k');
  const [disclaimerAccepted, setDisclaimerAccepted] = useState(false);

  const enabledMethods = (['shadow_wallet', 'ez_cash', 'bank_transfer', 'dialog_pay'] as const).filter(
    (m) => initialConfig.paymentMethods[m]
  );
  const [paymentMethod, setPaymentMethod] = useState<'shadow_wallet' | 'ez_cash' | 'bank_transfer' | 'dialog_pay'>(
    enabledMethods[0] || 'shadow_wallet'
  );
  const [ezCashTrxId, setEzCashTrxId] = useState('');
  const [copiedEz, setCopiedEz] = useState(false);
  const [bankAccounts, setBankAccounts] = useState<any[]>([]);
  const [selectedBankId, setSelectedBankId] = useState('');
  const [copiedBank, setCopiedBank] = useState(false);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [myOrders, setMyOrders] = useState<GloryOrderRecord[]>([]);
  const [refreshingOrders, setRefreshingOrders] = useState(false);

  const ezCashReceiverNumber = process.env.NEXT_PUBLIC_EZCASH_NUMBER || '0765604635';
  const ezCashReceiverName = process.env.NEXT_PUBLIC_EZCASH_NAME || 'Shadow Store';

  const getPriceForRole = (pkg: GloryPackageConfig): number => {
    if (userRole === 'gold' || userRole === 'admin') return Number(pkg.goldPrice || pkg.silverPrice || pkg.normalPrice);
    if (userRole === 'silver') return Number(pkg.silverPrice || pkg.normalPrice);
    return Number(pkg.normalPrice);
  };

  const loadMyOrders = useCallback(async (silent = false) => {
    if (!silent) setRefreshingOrders(true);
    try {
      const res = await fetch('/api/glory/my-orders', { cache: 'no-store' });
      const data = await res.json();
      if (data.success && Array.isArray(data.orders)) {
        setMyOrders(data.orders);
      }
    } catch {}
    setRefreshingOrders(false);
  }, []);

  useEffect(() => {
    const paymentState = searchParams.get('payment');
    if (paymentState === 'success') {
      setFeedback({
        type: 'success',
        text: 'Payment confirmed and your Guild Glory bot group has launched! Track live progress below.',
      });
    } else if (paymentState === 'refunded') {
      setFeedback({
        type: 'info',
        text: 'Payment confirmed, but Glory bot launch could not start. Full amount was refunded to your Shadow Wallet.',
      });
    } else if (paymentState === 'cancelled') {
      setFeedback({ type: 'error', text: 'Card payment was cancelled.' });
    }
  }, [searchParams]);

  useEffect(() => {
    if (!config.customerEnabled) return;
    async function hydrate() {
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
          if (profile?.role) setUserRole(profile.role as any);
          const walletData = await walletRes.json().catch(() => null);
          if (walletData?.success) setWalletBalance(Number(walletData.wallet_balance || 0));
          await loadMyOrders(true);
        }
      } catch {}
    }
    hydrate();
  }, [config.customerEnabled, loadMyOrders]);

  const selectedPkg = config.packages.find((p) => p.key === selectedPkgKey) || config.packages[0] || null;
  const basePrice = selectedPkg ? getPriceForRole(selectedPkg) : 0;
  const gatewayFee = paymentMethod === 'dialog_pay' ? Math.round(basePrice * GATEWAY_FEE_PERCENT * 100) / 100 : 0;
  const payableTotal = Math.round((basePrice + gatewayFee) * 100) / 100;

  const handleCheckout = async () => {
    if (!selectedPkg) return;
    if (!userId) {
      setFeedback({ type: 'error', text: 'Please log in to place a Guild Glory boost order.' });
      return;
    }
    if (!/^\d{5,15}$/.test(clanId.trim())) {
      setFeedback({ type: 'error', text: 'Please enter a valid Free Fire Guild / Clan ID (5–15 digits).' });
      return;
    }
    if (!disclaimerAccepted) {
      setFeedback({ type: 'error', text: 'Please tick the third-party service disclaimer first.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);

    try {
      if (paymentMethod === 'dialog_pay') {
        const res = await fetch('/api/glory/dialogpay/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            packageKey: selectedPkg.key,
            clanId: clanId.trim(),
            region,
            disclaimerAccepted: true,
          }),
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

      let uploadedReceiptUrl: string | null = null;
      if (paymentMethod === 'bank_transfer') {
        if (!receiptFile) {
          setFeedback({ type: 'error', text: 'Please upload your bank transfer slip first.' });
          setSubmitting(false);
          return;
        }
        const fd = new FormData();
        fd.append('file', receiptFile);
        const upRes = await fetch('/api/accounts/upload-image', { method: 'POST', body: fd });
        const upData = await upRes.json();
        if (!upRes.ok || !upData.success || !upData.url) {
          setFeedback({ type: 'error', text: upData.message || 'Receipt upload failed.' });
          setSubmitting(false);
          return;
        }
        uploadedReceiptUrl = upData.url;
      }

      if (paymentMethod === 'ez_cash' && !ezCashTrxId.trim()) {
        setFeedback({ type: 'error', text: 'Please enter your Dialog eZ Cash RN / Transaction ID.' });
        setSubmitting(false);
        return;
      }

      const res = await fetch('/api/glory/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          packageKey: selectedPkg.key,
          clanId: clanId.trim(),
          region,
          paymentMethod,
          ezCashTrxId: paymentMethod === 'ez_cash' ? ezCashTrxId.trim() : undefined,
          receiptUrl: uploadedReceiptUrl,
          disclaimerAccepted: true,
        }),
      });
      const data = await res.json();
      if (typeof data.newWalletBalance === 'number') setWalletBalance(data.newWalletBalance);

      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.message || 'Could not launch Guild Glory boost.' });
      } else {
        setFeedback({ type: 'success', text: data.message || 'Guild Glory bot group launched!' });
        setEzCashTrxId('');
        setReceiptFile(null);
        await loadMyOrders(true);
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error submitting order.' });
    } finally {
      setSubmitting(false);
    }
  };

  const activeBank = bankAccounts.find((b) => b.id === selectedBankId) || bankAccounts[0] || null;

  // ===========================================================================
  // COMING SOON VIEW (Default customer mode until toggled Live in /admin/glory)
  // ===========================================================================
  if (!config.customerEnabled) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        <nav className="flex items-center gap-2 text-xs font-mono text-slate-400 border-b border-purple-950/30 pb-4">
          <Link href="/" className="hover:text-cyan-400 flex items-center gap-1">
            <Home className="w-3.5 h-3.5" /> Home
          </Link>
          <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
          <Link href="/games" className="hover:text-cyan-400">
            Games Catalog
          </Link>
          <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
          <span className="text-amber-300 font-bold">Free Fire Guild Glory Boost</span>
        </nav>

        <section className="relative overflow-hidden rounded-2xl bg-[#110e24] border border-amber-500/35 p-6 sm:p-10 shadow-2xl">
          <div className="absolute inset-0 cyber-grid opacity-25 pointer-events-none" />
          <div className="relative z-10 max-w-3xl space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[11px] font-mono font-bold uppercase tracking-wider">
              <Clock className="w-3.5 h-3.5" /> Launching Soon on Shadow Store
            </div>

            <div className="flex items-start gap-4">
              <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300 shrink-0">
                <Trophy className="w-7 h-7" />
              </div>
              <div className="space-y-2">
                <h1 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
                  {config.comingSoonTitle}
                </h1>
                <p className="text-sm text-slate-300 leading-relaxed">{config.comingSoonMessage}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href="/games/free-fire"
                className="px-5 py-3 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 shadow-lg shadow-purple-900/40"
              >
                Recharge Free Fire Diamonds <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href="/accounts"
                className="px-5 py-3 rounded-xl bg-[#080711] hover:bg-[#16122e] border border-white/10 text-slate-200 text-xs font-bold uppercase tracking-wider"
              >
                Browse Free Fire Accounts
              </Link>
            </div>
          </div>
        </section>

        {/* Upcoming Packages Preview */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" /> Upcoming Guild Glory Packages Preview
            </h2>
            <span className="text-[11px] font-mono text-slate-400">Auto-stop &amp; live progress ready</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {config.packages.map((pkg) => (
              <div
                key={pkg.key}
                className="p-5 rounded-2xl bg-[#110e24]/80 border border-white/[0.07] flex flex-col justify-between space-y-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[10px] font-mono font-bold uppercase">
                      {pkg.badge || 'GLORY PACK'}
                    </span>
                    <span className="text-[10px] font-mono uppercase text-slate-400">Coming Soon</span>
                  </div>
                  <h3 className="text-base font-bold text-white">{pkg.name}</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{pkg.subtitle}</p>
                </div>
                <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between">
                  <span className="text-xs font-mono text-slate-400">Est. Price</span>
                  <span className="text-sm font-black font-mono text-emerald-400">
                    LKR {Number(pkg.normalPrice).toLocaleString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-1">
            <h2 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" /> Live Telemetry &amp; Auto-Stop Engine
            </h2>
            <p className="text-xs text-slate-400">
              Supports SG, BD, IND &amp; ME servers with automated 5-minute progress monitoring and automatic Shadow Wallet refund if launch fails.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ShadowWalletLogo className="w-10 h-7" />
            <EzCashLogo className="w-14 h-7" />
            <BankTransferLogo className="w-10 h-7" />
            <VisaLogo className="w-10 h-7" />
            <MastercardLogo className="w-10 h-7" />
            <GenieLogo className="w-12 h-7" />
          </div>
        </section>
      </div>
    );
  }

  // ===========================================================================
  // LIVE GUILD GLORY STOREFRONT
  // ===========================================================================
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <nav className="flex items-center gap-2 text-xs font-mono text-slate-400 border-b border-purple-950/30 pb-4">
        <Link href="/" className="hover:text-cyan-400 flex items-center gap-1">
          <Home className="w-3.5 h-3.5" /> Home
        </Link>
        <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
        <Link href="/games" className="hover:text-cyan-400">
          Games Catalog
        </Link>
        <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
        <span className="text-amber-300 font-bold">Free Fire Guild Glory</span>
      </nav>

      {/* Header */}
      <div className="relative overflow-hidden rounded-2xl bg-[#110e24] border border-amber-500/35 p-6 sm:p-8 shadow-xl">
        <div className="absolute inset-0 cyber-grid opacity-25 pointer-events-none" />
        <div className="relative z-10 flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
            <Trophy className="w-7 h-7" />
          </div>
          <div>
            <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5" /> Automated Multi-Region Glory Bot Groups
            </span>
            <h1 className="text-2xl sm:text-3xl font-black text-white">Free Fire Guild Glory Boost</h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1">
              Enter your Guild ID, select server &amp; target glory pack, and track live farming progress until auto-stop completes.
            </p>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl border flex items-start gap-2.5 text-xs font-medium ${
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

      {/* Main Checkout Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {/* Step 1: Guild ID & Server */}
          <div className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-4">
            <h2 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 text-xs font-mono flex items-center justify-center">
                1
              </span>
              Guild / Clan ID &amp; Server Region
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">
                  Free Fire Guild ID *
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={clanId}
                  onChange={(e) => setClanId(e.target.value.replace(/\D/g, ''))}
                  placeholder="e.g. 3012456789"
                  className="w-full px-4 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-sm font-mono text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">
                  Target Region *
                </label>
                <select
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-sm text-white focus:outline-none focus:border-amber-400"
                >
                  {config.regions.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.label} ({r.tier === 'premium' ? 'Premium' : 'Basic'})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Step 2: Glory Package */}
          <div className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-4">
            <h2 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 text-xs font-mono flex items-center justify-center">
                2
              </span>
              Select Glory Target Package
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {config.packages.map((pkg) => {
                const isSelected = selectedPkg?.key === pkg.key;
                const price = getPriceForRole(pkg);
                return (
                  <button
                    key={pkg.key}
                    type="button"
                    onClick={() => setSelectedPkgKey(pkg.key)}
                    className={`p-4 rounded-xl border text-left transition-all flex flex-col justify-between gap-3 ${
                      isSelected
                        ? 'bg-amber-500/10 border-amber-400 shadow-[0_0_20px_rgba(245,158,11,0.18)]'
                        : 'bg-[#080711] border-white/[0.07] hover:border-purple-500/50'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono font-bold uppercase text-amber-300">
                          {pkg.badge || 'GLORY BOOST'}
                        </span>
                        {isSelected && <CheckCircle2 className="w-4 h-4 text-amber-400" />}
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

          {/* Step 3: Payment Method */}
          <div className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-4">
            <h2 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 text-xs font-mono flex items-center justify-center">
                3
              </span>
              Payment Method
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {config.paymentMethods.shadow_wallet && (
                <button
                  type="button"
                  onClick={() => setPaymentMethod('shadow_wallet')}
                  className={`p-3.5 rounded-xl border text-left flex items-center gap-3 ${
                    paymentMethod === 'shadow_wallet'
                      ? 'bg-purple-500/15 border-purple-400'
                      : 'bg-[#080711] border-white/[0.07]'
                  }`}
                >
                  <ShadowWalletLogo className="w-10 h-7 shrink-0" />
                  <div>
                    <p className="text-xs font-bold text-white">Shadow Wallet</p>
                    <p className="text-[11px] font-mono text-slate-400">
                      {walletBalance !== null ? `Bal: LKR ${walletBalance.toLocaleString()}` : 'Instant Launch'}
                    </p>
                  </div>
                </button>
              )}

              {config.paymentMethods.ez_cash && (
                <button
                  type="button"
                  onClick={() => setPaymentMethod('ez_cash')}
                  className={`p-3.5 rounded-xl border text-left flex items-center gap-3 ${
                    paymentMethod === 'ez_cash'
                      ? 'bg-amber-500/15 border-amber-400'
                      : 'bg-[#080711] border-white/[0.07]'
                  }`}
                >
                  <EzCashLogo className="w-12 h-7 shrink-0" />
                  <div>
                    <p className="text-xs font-bold text-white">Dialog eZ Cash</p>
                    <p className="text-[11px] font-mono text-slate-400">Auto SMS verify</p>
                  </div>
                </button>
              )}

              {config.paymentMethods.bank_transfer && (
                <button
                  type="button"
                  onClick={() => setPaymentMethod('bank_transfer')}
                  className={`p-3.5 rounded-xl border text-left flex items-center gap-3 ${
                    paymentMethod === 'bank_transfer'
                      ? 'bg-emerald-500/15 border-emerald-400'
                      : 'bg-[#080711] border-white/[0.07]'
                  }`}
                >
                  <BankTransferLogo className="w-10 h-7 shrink-0" />
                  <div>
                    <p className="text-xs font-bold text-white">Bank Transfer</p>
                    <p className="text-[11px] font-mono text-slate-400">Upload slip</p>
                  </div>
                </button>
              )}

              {config.paymentMethods.dialog_pay && (
                <button
                  type="button"
                  onClick={() => setPaymentMethod('dialog_pay')}
                  className={`p-3.5 rounded-xl border text-left flex items-center gap-3 ${
                    paymentMethod === 'dialog_pay'
                      ? 'bg-cyan-500/15 border-cyan-400'
                      : 'bg-[#080711] border-white/[0.07]'
                  }`}
                >
                  <div className="flex items-center gap-1 shrink-0">
                    <VisaLogo className="w-8 h-5" />
                    <MastercardLogo className="w-8 h-5" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-white">Visa / Mastercard</p>
                    <p className="text-[11px] font-mono text-slate-400">+2.75% fee</p>
                  </div>
                </button>
              )}
            </div>

            {paymentMethod === 'ez_cash' && (
              <div className="p-4 rounded-xl bg-[#080711] border border-amber-500/35 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <div>
                    <p className="font-bold text-amber-300">Send LKR {basePrice.toLocaleString()} via Dialog eZ Cash</p>
                    <p className="font-mono text-white">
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
                    className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-bold flex items-center gap-1"
                  >
                    {copiedEz ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} Copy
                  </button>
                </div>
                <input
                  type="text"
                  value={ezCashTrxId}
                  onChange={(e) => setEzCashTrxId(e.target.value)}
                  placeholder="Enter eZ Cash RN / Transaction ID"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#110e24] border border-purple-950/70 text-xs font-mono text-white"
                />
              </div>
            )}

            {paymentMethod === 'bank_transfer' && (
              <div className="p-4 rounded-xl bg-[#080711] border border-emerald-500/35 space-y-3">
                {activeBank && (
                  <div className="p-3 rounded-lg bg-[#110e24] flex items-center justify-between gap-2 text-xs font-mono">
                    <div>
                      <div className="text-white font-bold">{activeBank.bank_name}</div>
                      <div className="text-emerald-400 font-bold">{activeBank.account_number}</div>
                      <div className="text-[10px] text-slate-400">{activeBank.account_name}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(activeBank.account_number);
                        setCopiedBank(true);
                        setTimeout(() => setCopiedBank(false), 2000);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold"
                    >
                      {copiedBank ? 'Copied' : 'Copy No.'}
                    </button>
                  </div>
                )}
                <label className="block">
                  <span className="text-xs font-mono text-slate-300 flex items-center gap-1.5 mb-1.5">
                    <Upload className="w-3.5 h-3.5 text-emerald-400" /> Upload Bank Transfer Slip *
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                    className="w-full text-xs text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-purple-600/30 file:text-purple-200 file:text-xs file:font-bold"
                  />
                </label>
              </div>
            )}
          </div>
        </div>

        {/* Right Summary Card */}
        <div className="space-y-5">
          <div className="p-6 rounded-2xl bg-[#110e24] border border-amber-500/35 space-y-4 sticky top-20">
            <h2 className="text-sm font-black uppercase tracking-wider text-white">Order Summary</h2>
            <div className="space-y-2 text-xs font-mono border-y border-white/[0.06] py-3">
              <div className="flex justify-between">
                <span className="text-slate-400">Guild ID</span>
                <span className="text-white font-bold">{clanId || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Region</span>
                <span className="text-amber-300 font-bold uppercase">{region}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Package</span>
                <span className="text-white font-bold">{selectedPkg?.name || '—'}</span>
              </div>
              {gatewayFee > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-400">Card Fee (2.75%)</span>
                  <span className="text-slate-300">LKR {gatewayFee.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-white/[0.06] text-sm">
                <span className="text-slate-300 font-bold">Total</span>
                <span className="text-emerald-400 font-black">LKR {payableTotal.toLocaleString()}</span>
              </div>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#080711] border border-white/[0.08] cursor-pointer text-[11px] text-slate-300 leading-relaxed">
              <input
                type="checkbox"
                checked={disclaimerAccepted}
                onChange={(e) => setDisclaimerAccepted(e.target.checked)}
                className="mt-0.5 rounded border-amber-500 bg-[#110e24] text-amber-500"
              />
              <span>{config.disclaimerText}</span>
            </label>

            <button
              type="button"
              disabled={submitting}
              onClick={handleCheckout}
              className="w-full py-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all disabled:opacity-50 min-h-[48px]"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Launching Bot Group...
                </>
              ) : (
                <>
                  <Zap className="w-4 h-4" /> Launch Glory Boost
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Live Glory Progress Tracker for User Orders */}
      {myOrders.length > 0 && (
        <section className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" /> Your Guild Glory Orders &amp; Live Progress
            </h2>
            <button
              type="button"
              onClick={() => loadMyOrders()}
              disabled={refreshingOrders}
              className="px-3 py-1.5 rounded-lg bg-[#080711] border border-white/10 text-xs text-cyan-300 font-bold flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingOrders ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>

          <div className="space-y-3">
            {myOrders.map((o) => {
              const pct =
                o.target_glory > 0
                  ? Math.min(100, Math.round((Number(o.current_glory || 0) / o.target_glory) * 100))
                  : o.status === 'completed'
                  ? 100
                  : 0;
              return (
                <div
                  key={o.id}
                  className="p-4 rounded-xl bg-[#080711] border border-white/[0.06] space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="font-mono">
                      <span className="text-amber-300 font-bold">#{o.id.slice(0, 6).toUpperCase()}</span>
                      <span className="text-slate-500 mx-2">•</span>
                      <span className="text-white font-bold">Guild {o.clan_id}</span>
                      <span className="text-slate-400 ml-1 uppercase">({o.region})</span>
                      <span className="text-slate-500 mx-2">•</span>
                      <span className="text-slate-300">{o.package_name}</span>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border ${
                        o.status === 'completed'
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : o.status === 'running'
                          ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                          : o.status === 'refunded'
                          ? 'bg-purple-500/15 border-purple-500/40 text-purple-300'
                          : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      }`}
                    >
                      {o.status.replace('_', ' ')}
                    </span>
                  </div>

                  {o.target_glory > 0 && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] font-mono">
                        <span className="text-slate-400">
                          Glory Progress: <strong className="text-emerald-400">{Number(o.current_glory || 0).toLocaleString()}</strong> / {o.target_glory.toLocaleString()}
                        </span>
                        <span className="text-cyan-300 font-bold">{pct}%</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-900 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-amber-500 to-emerald-400 transition-all duration-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
