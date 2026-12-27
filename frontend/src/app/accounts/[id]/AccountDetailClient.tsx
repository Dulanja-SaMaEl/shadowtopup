'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Home,
  ChevronRight,
  ShieldCheck,
  MessageCircle,
  CheckCircle2,
  Clock,
  Lock,
  PlayCircle,
  ExternalLink,
  Copy,
  Check,
  Upload,
  Loader2,
  AlertTriangle,
  Sparkles,
  Image as ImageIcon,
  ArrowLeft,
} from 'lucide-react';
import {
  VisaLogo,
  MastercardLogo,
  EzCashLogo,
  ShadowWalletLogo,
  BankTransferLogo,
} from '@/components/PaymentLogos';
import type { AccountsMarketplaceConfig, PublicAccountListing, AccountOrder } from '@/lib/accountsStore';

interface Props {
  initialConfig: AccountsMarketplaceConfig;
  initialListing: PublicAccountListing;
}

const GATEWAY_FEE_PERCENT = 0.0275;

export default function AccountDetailClient({ initialConfig, initialListing }: Props) {
  const searchParams = useSearchParams();
  const [listing, setListing] = useState<PublicAccountListing>(initialListing);
  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  // Auth & wallet
  const [userId, setUserId] = useState<string | null>(null);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);

  // Determine first enabled payment method
  const enabledMethods = (['shadow_wallet', 'ez_cash', 'bank_transfer', 'dialog_pay'] as const).filter(
    (m) => initialConfig.paymentMethods[m]
  );
  const [paymentMethod, setPaymentMethod] = useState<'shadow_wallet' | 'ez_cash' | 'bank_transfer' | 'dialog_pay'>(
    enabledMethods[0] || 'bank_transfer'
  );

  // Checkout inputs
  const [customerWhatsapp, setCustomerWhatsapp] = useState('');
  const [ezCashTrxId, setEzCashTrxId] = useState('');
  const [copiedEz, setCopiedEz] = useState(false);
  const [bankAccounts, setBankAccounts] = useState<any[]>([]);
  const [selectedBankId, setSelectedBankId] = useState('');
  const [copiedBank, setCopiedBank] = useState(false);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [disclaimerAccepted, setDisclaimerAccepted] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [placedOrder, setPlacedOrder] = useState<AccountOrder | null>(null);

  const ezCashReceiverNumber = process.env.NEXT_PUBLIC_EZCASH_NUMBER || '0765604635';
  const ezCashReceiverName = process.env.NEXT_PUBLIC_EZCASH_NAME || 'Shadow Store';

  useEffect(() => {
    const paymentState = searchParams.get('payment');
    const code = searchParams.get('order_code');
    if (paymentState === 'success') {
      setFeedback({
        type: 'success',
        text: `Card payment confirmed${code ? ` (Order ${code})` : ''}! Your account is reserved — click the WhatsApp button below to start live handover with Admin.`,
      });
    } else if (paymentState === 'refunded') {
      setFeedback({
        type: 'info',
        text: 'This account was reserved by another buyer just before payment settled. Your full amount was safely refunded to your Shadow Wallet.',
      });
    } else if (paymentState === 'cancelled') {
      setFeedback({ type: 'error', text: 'Card payment was cancelled.' });
    }
  }, [searchParams]);

  useEffect(() => {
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
          const walletRes = await fetch(`/api/wallet/balance?user_id=${encodeURIComponent(authData.user.id)}`);
          const walletData = await walletRes.json().catch(() => null);
          if (walletData?.success) {
            setWalletBalance(Number(walletData.wallet_balance || 0));
          }
        }
      } catch {}
    }
    hydrate();
  }, []);

  const showOnlineCheckout =
    initialConfig.checkoutMode !== 'whatsapp_only' &&
    enabledMethods.length > 0 &&
    listing.status === 'available';
  const showWhatsappButton = initialConfig.checkoutMode !== 'online_only';

  const basePrice = Number(listing.price_lkr);
  const gatewayFee = paymentMethod === 'dialog_pay' ? Math.round(basePrice * GATEWAY_FEE_PERCENT * 100) / 100 : 0;
  const totalPayable = Math.round((basePrice + gatewayFee) * 100) / 100;

  const waMessage = placedOrder
    ? `Hi Shadow Store Admin! I just reserved Free Fire Account ${listing.listing_code} (${listing.title}). Order Code: ${placedOrder.order_code}. Ready for handover!`
    : `Hi Shadow Store Admin! I want to buy Free Fire Account ${listing.listing_code} — ${listing.title} (LKR ${basePrice.toLocaleString()}). Is it available?`;
  const waHref = `https://wa.me/${initialConfig.whatsappNumber}?text=${encodeURIComponent(waMessage)}`;

  const handleCheckout = async () => {
    if (!userId) {
      setFeedback({ type: 'error', text: 'Please log in to your Shadow Store account to reserve this listing.' });
      return;
    }
    if (!disclaimerAccepted) {
      setFeedback({ type: 'error', text: 'Please tick the marketplace disclaimer checkbox first.' });
      return;
    }
    if (!customerWhatsapp || customerWhatsapp.replace(/\D/g, '').length < 9) {
      setFeedback({ type: 'error', text: 'Please enter your WhatsApp number for live Admin handover.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);

    try {
      if (paymentMethod === 'dialog_pay') {
        const res = await fetch('/api/accounts/orders/dialogpay/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            listingId: listing.id,
            customerWhatsapp: customerWhatsapp.trim(),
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
          setFeedback({ type: 'error', text: 'Please upload your bank transfer slip before submitting.' });
          setSubmitting(false);
          return;
        }
        const formData = new FormData();
        formData.append('file', receiptFile);
        const upRes = await fetch('/api/accounts/upload-image', { method: 'POST', body: formData });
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

      const res = await fetch('/api/accounts/orders/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          listingId: listing.id,
          paymentMethod,
          customerWhatsapp: customerWhatsapp.trim(),
          ezCashTrxId: paymentMethod === 'ez_cash' ? ezCashTrxId.trim() : undefined,
          receiptUrl: uploadedReceiptUrl,
          disclaimerAccepted: true,
        }),
      });
      const data = await res.json();

      if (typeof data.newWalletBalance === 'number') {
        setWalletBalance(data.newWalletBalance);
      }

      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.message || 'Could not reserve account.' });
      } else {
        setFeedback({ type: 'success', text: data.message });
        if (data.order) setPlacedOrder(data.order);
        setListing((prev) => ({ ...prev, status: 'reserved' }));
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error submitting order.' });
    } finally {
      setSubmitting(false);
    }
  };

  const activeBank = bankAccounts.find((b) => b.id === selectedBankId) || bankAccounts[0] || null;
  const activeImg = listing.images[activeImgIdx] || null;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Breadcrumb */}
      <nav className="flex items-center justify-between gap-2 text-xs font-mono text-slate-400 border-b border-purple-950/30 pb-4">
        <div className="flex items-center gap-2 overflow-hidden">
          <Link href="/" className="hover:text-cyan-400 flex items-center gap-1 shrink-0">
            <Home className="w-3.5 h-3.5" /> Home
          </Link>
          <ChevronRight className="w-3.5 h-3.5 text-slate-600 shrink-0" />
          <Link href="/accounts" className="hover:text-cyan-400 shrink-0">
            Accounts
          </Link>
          <ChevronRight className="w-3.5 h-3.5 text-slate-600 shrink-0" />
          <span className="text-purple-300 font-bold truncate">{listing.listing_code}</span>
        </div>
        <Link href="/accounts" className="text-cyan-400 hover:underline flex items-center gap-1 shrink-0">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Store
        </Link>
      </nav>

      {/* Feedback Banner */}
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
          <div className="space-y-2">
            <p>{feedback.text}</p>
            {placedOrder && (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
              >
                <MessageCircle className="w-3.5 h-3.5" /> Open WhatsApp Handover ({placedOrder.order_code})
              </a>
            )}
          </div>
        </div>
      )}

      {/* Main 2-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* LEFT: Gallery + Structured Account Specs */}
        <div className="lg:col-span-7 space-y-6">
          {/* Main Photo Viewer */}
          <div className="rounded-2xl bg-[#110e24] border border-purple-950/60 overflow-hidden">
            <div
              onClick={() => activeImg && setLightboxOpen(true)}
              className="relative aspect-[16/10] bg-[#080711] flex items-center justify-center cursor-zoom-in overflow-hidden"
            >
              {activeImg ? (
                <img
                  src={activeImg}
                  alt={`${listing.title} screenshot ${activeImgIdx + 1}`}
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="text-slate-600 flex flex-col items-center gap-2">
                  <ImageIcon className="w-12 h-12" />
                  <span className="text-xs font-mono">No screenshots uploaded</span>
                </div>
              )}

              <span className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-black/75 border border-white/15 text-[11px] font-mono font-bold text-cyan-300">
                {listing.listing_code}
              </span>
              {listing.images.length > 0 && (
                <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-md bg-black/75 text-[11px] font-mono text-slate-200">
                  {activeImgIdx + 1} / {listing.images.length} (Click to zoom)
                </span>
              )}
            </div>

            {/* Thumbnail Strip */}
            {listing.images.length > 1 && (
              <div className="p-3 bg-[#0b0918] border-t border-purple-950/50 flex gap-2 overflow-x-auto">
                {listing.images.map((img, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActiveImgIdx(idx)}
                    className={`relative w-20 h-14 rounded-lg overflow-hidden shrink-0 border-2 transition-all ${
                      idx === activeImgIdx
                        ? 'border-purple-400 shadow-[0_0_12px_rgba(168,85,247,0.5)]'
                        : 'border-transparent opacity-60 hover:opacity-100'
                    }`}
                  >
                    <img src={img} alt={`Thumb ${idx + 1}`} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Optional Vault Video Link */}
          {listing.video_url && (
            <a
              href={listing.video_url}
              target="_blank"
              rel="noopener noreferrer"
              className="p-4 rounded-2xl bg-purple-600/15 hover:bg-purple-600/25 border border-purple-500/40 flex items-center justify-between gap-3 transition-all"
            >
              <div className="flex items-center gap-3">
                <PlayCircle className="w-7 h-7 text-purple-300 shrink-0" />
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-white">
                    Watch Full Vault Showcase Video
                  </p>
                  <p className="text-[11px] text-slate-300 truncate max-w-md">{listing.video_url}</p>
                </div>
              </div>
              <ExternalLink className="w-4 h-4 text-purple-300 shrink-0" />
            </a>
          )}

          {/* Structured Account Specs Table */}
          <div className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-5">
            <h2 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-purple-400" /> Account Specifications
            </h2>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs font-mono">
              <div className="p-3 rounded-xl bg-[#080711] border border-white/[0.06]">
                <span className="text-[10px] text-slate-500 block">Account Level</span>
                <span className="text-cyan-300 font-bold text-sm">Level {listing.account_level}</span>
              </div>
              <div className="p-3 rounded-xl bg-[#080711] border border-white/[0.06]">
                <span className="text-[10px] text-slate-500 block">Server / Region</span>
                <span className="text-white font-bold text-sm">{listing.server_region}</span>
              </div>
              <div className="p-3 rounded-xl bg-[#080711] border border-white/[0.06]">
                <span className="text-[10px] text-slate-500 block">Login Bind</span>
                <span className="text-purple-300 font-bold text-sm">{listing.bind_type}</span>
              </div>
              <div className="p-3 rounded-xl bg-[#080711] border border-white/[0.06]">
                <span className="text-[10px] text-slate-500 block">Recovery Status</span>
                <span className="text-emerald-300 font-bold">{listing.recovery_email_status}</span>
              </div>
              <div className="p-3 rounded-xl bg-[#080711] border border-white/[0.06]">
                <span className="text-[10px] text-slate-500 block">Evo Guns</span>
                <span className="text-amber-300 font-bold text-sm">{listing.evo_guns_count}</span>
              </div>
              <div className="p-3 rounded-xl bg-[#080711] border border-white/[0.06]">
                <span className="text-[10px] text-slate-500 block">Gun Skins</span>
                <span className="text-white font-bold text-sm">{listing.gun_skins_count || '—'}</span>
              </div>
              {listing.masked_uid && (
                <div className="p-3 rounded-xl bg-[#080711] border border-white/[0.06]">
                  <span className="text-[10px] text-slate-500 block">Masked UID</span>
                  <span className="text-slate-200 font-bold">{listing.masked_uid}</span>
                </div>
              )}
              {listing.rank_br && (
                <div className="p-3 rounded-xl bg-[#080711] border border-white/[0.06]">
                  <span className="text-[10px] text-slate-500 block">BR Rank</span>
                  <span className="text-white font-bold">{listing.rank_br}</span>
                </div>
              )}
              {listing.prime_level && (
                <div className="p-3 rounded-xl bg-[#080711] border border-white/[0.06]">
                  <span className="text-[10px] text-slate-500 block">Prime / VIP</span>
                  <span className="text-amber-300 font-bold">{listing.prime_level}</span>
                </div>
              )}
            </div>

            {listing.evo_guns_list && (
              <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">Evo Guns &amp; Weapons</h3>
                <p className="text-xs text-slate-300 whitespace-pre-line leading-relaxed">{listing.evo_guns_list}</p>
              </div>
            )}

            {listing.bundles_highlights && (
              <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                <h3 className="text-xs font-bold uppercase tracking-wider text-purple-300">Rare Bundles &amp; Vault Highlights</h3>
                <p className="text-xs text-slate-300 whitespace-pre-line leading-relaxed">{listing.bundles_highlights}</p>
              </div>
            )}

            {listing.description && (
              <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">Seller Description</h3>
                <p className="text-xs text-slate-300 whitespace-pre-line leading-relaxed">{listing.description}</p>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: Price, Reserve & Buy Checkout + WhatsApp Escrow */}
        <div className="lg:col-span-5 space-y-5">
          <div className="p-6 rounded-2xl bg-[#110e24] border border-purple-500/35 space-y-5 sticky top-20 shadow-2xl">
            <div className="space-y-2 border-b border-white/[0.06] pb-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono font-bold text-cyan-400">{listing.listing_code}</span>
                {listing.status === 'available' ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono font-bold uppercase flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" /> Available Now
                  </span>
                ) : listing.status === 'reserved' ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-mono font-bold uppercase flex items-center gap-1">
                    <Clock className="w-3 h-3" /> Reserved
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/40 text-rose-300 text-[10px] font-mono font-bold uppercase flex items-center gap-1">
                    <Lock className="w-3 h-3" /> Sold
                  </span>
                )}
              </div>
              <h1 className="text-xl sm:text-2xl font-black text-white leading-tight">{listing.title}</h1>
              {listing.subtitle && <p className="text-xs text-slate-400">{listing.subtitle}</p>}

              <div className="pt-2 flex items-baseline gap-3">
                <span className="text-3xl font-black font-mono text-emerald-400">
                  LKR {basePrice.toLocaleString()}
                </span>
                {listing.original_price_lkr && listing.original_price_lkr > basePrice && (
                  <span className="text-sm font-mono text-slate-500 line-through">
                    LKR {listing.original_price_lkr.toLocaleString()}
                  </span>
                )}
              </div>
            </div>

            {/* Safe Handover Promise */}
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-emerald-300">Live Admin Escrow Handover</p>
                <p className="text-[11px] text-emerald-200/80 mt-0.5">
                  Reserving immediately locks this listing so nobody else can buy it. Admin guides you through login &amp; recovery email change live on WhatsApp.
                </p>
              </div>
            </div>

            {/* Online Checkout Form (When enabled by Admin & Listing is Available) */}
            {showOnlineCheckout && (
              <div className="space-y-4">
                <div>
                  <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">
                    Your WhatsApp Number (For Live Handover) *
                  </label>
                  <input
                    type="tel"
                    value={customerWhatsapp}
                    onChange={(e) => setCustomerWhatsapp(e.target.value)}
                    placeholder="e.g. 077 123 4567"
                    className="w-full px-3.5 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                  />
                </div>

                {/* Enabled Payment Methods */}
                <div className="space-y-2">
                  <span className="block text-[11px] font-mono uppercase text-slate-400">
                    Select Payment Method
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {initialConfig.paymentMethods.shadow_wallet && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('shadow_wallet')}
                        className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition-all ${
                          paymentMethod === 'shadow_wallet'
                            ? 'bg-purple-500/15 border-purple-400'
                            : 'bg-[#080711] border-white/[0.07] hover:border-purple-600/50'
                        }`}
                      >
                        <ShadowWalletLogo className="w-9 h-6 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white">Shadow Wallet</p>
                          <p className="text-[10px] font-mono text-slate-400 truncate">
                            {walletBalance !== null ? `LKR ${walletBalance.toLocaleString()}` : 'Instant Lock'}
                          </p>
                        </div>
                      </button>
                    )}

                    {initialConfig.paymentMethods.bank_transfer && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('bank_transfer')}
                        className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition-all ${
                          paymentMethod === 'bank_transfer'
                            ? 'bg-emerald-500/15 border-emerald-400'
                            : 'bg-[#080711] border-white/[0.07] hover:border-purple-600/50'
                        }`}
                      >
                        <BankTransferLogo className="w-9 h-6 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white">Bank Transfer</p>
                          <p className="text-[10px] font-mono text-slate-400">Upload Slip</p>
                        </div>
                      </button>
                    )}

                    {initialConfig.paymentMethods.ez_cash && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('ez_cash')}
                        className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition-all ${
                          paymentMethod === 'ez_cash'
                            ? 'bg-amber-500/15 border-amber-400'
                            : 'bg-[#080711] border-white/[0.07] hover:border-purple-600/50'
                        }`}
                      >
                        <EzCashLogo className="w-11 h-6 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white">Dialog eZ Cash</p>
                          <p className="text-[10px] font-mono text-slate-400">SMS Verify</p>
                        </div>
                      </button>
                    )}

                    {initialConfig.paymentMethods.dialog_pay && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('dialog_pay')}
                        className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition-all ${
                          paymentMethod === 'dialog_pay'
                            ? 'bg-cyan-500/15 border-cyan-400'
                            : 'bg-[#080711] border-white/[0.07] hover:border-purple-600/50'
                        }`}
                      >
                        <div className="flex items-center gap-1 shrink-0">
                          <VisaLogo className="w-7 h-5" />
                          <MastercardLogo className="w-7 h-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white">Visa / MC</p>
                          <p className="text-[10px] font-mono text-slate-400">+2.75% Fee</p>
                        </div>
                      </button>
                    )}
                  </div>
                </div>

                {/* eZ Cash Box */}
                {paymentMethod === 'ez_cash' && (
                  <div className="p-3.5 rounded-xl bg-[#080711] border border-amber-500/35 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="font-bold text-amber-300">Send LKR {basePrice.toLocaleString()} via eZ Cash</p>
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
                        className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[11px] font-bold flex items-center gap-1"
                      >
                        {copiedEz ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />} Copy
                      </button>
                    </div>
                    <input
                      type="text"
                      value={ezCashTrxId}
                      onChange={(e) => setEzCashTrxId(e.target.value)}
                      placeholder="Enter eZ Cash RN / Transaction ID"
                      className="w-full px-3 py-2.5 rounded-lg bg-[#110e24] border border-purple-950/70 text-xs font-mono text-white"
                    />
                  </div>
                )}

                {/* Bank Transfer Box */}
                {paymentMethod === 'bank_transfer' && (
                  <div className="p-3.5 rounded-xl bg-[#080711] border border-emerald-500/35 space-y-3">
                    {bankAccounts.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          {bankAccounts.map((acc) => (
                            <button
                              key={acc.id}
                              type="button"
                              onClick={() => setSelectedBankId(acc.id)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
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
                          <div className="p-2.5 rounded-lg bg-[#110e24] flex items-center justify-between gap-2 text-xs font-mono">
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
                      </div>
                    )}

                    <label className="block">
                      <span className="text-[11px] font-mono text-slate-300 flex items-center gap-1.5 mb-1.5">
                        <Upload className="w-3.5 h-3.5 text-emerald-400" /> Upload Bank Transfer Receipt Slip *
                      </span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                        className="w-full text-xs text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-purple-600/30 file:text-purple-200 file:text-xs file:font-bold hover:file:bg-purple-600/50"
                      />
                    </label>
                  </div>
                )}

                {/* Mandatory Disclaimer Checkbox */}
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#080711] border border-white/[0.08] cursor-pointer text-[11px] text-slate-300 leading-relaxed">
                  <input
                    type="checkbox"
                    checked={disclaimerAccepted}
                    onChange={(e) => setDisclaimerAccepted(e.target.checked)}
                    className="mt-0.5 rounded border-purple-500 bg-[#110e24] text-purple-600 focus:ring-purple-500"
                  />
                  <span>{initialConfig.disclaimerText}</span>
                </label>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleCheckout}
                  className="w-full py-3.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-purple-900/40 transition-all disabled:opacity-50 min-h-[48px]"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Processing...
                    </>
                  ) : (
                    <>
                      Reserve &amp; Buy Now — LKR {totalPayable.toLocaleString()}
                    </>
                  )}
                </button>
              </div>
            )}

            {/* WhatsApp Direct Inquiry / Escrow Button */}
            {showWhatsappButton && (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-3.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/50 text-emerald-300 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all min-h-[48px]"
              >
                <MessageCircle className="w-4 h-4" />
                {listing.status === 'available'
                  ? 'Buy / Inquire on WhatsApp (+94 76 560 4635)'
                  : 'Contact Admin on WhatsApp'}
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Lightbox Modal */}
      {lightboxOpen && activeImg && (
        <div
          onClick={() => setLightboxOpen(false)}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
        >
          <img
            src={activeImg}
            alt="Full screen account preview"
            className="max-w-full max-h-[90vh] object-contain rounded-xl border border-white/15"
          />
        </div>
      )}
    </div>
  );
}
