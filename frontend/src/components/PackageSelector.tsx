'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Package, UserRole } from '@/types/database';
import { calculatePackagePrice, formatCurrency, getMembershipPeakSale } from '@/lib/pricing';
import { Diamond, Check, ShieldAlert, CreditCard, Landmark, Upload, Loader2, Crown, Calendar, Sparkles, Wallet, ShoppingCart, CheckCircle2, XCircle, AlertTriangle, Zap, Smartphone, Copy, X, RefreshCw, Clock } from 'lucide-react';
import TransactionReceiptModal from './TransactionReceiptModal';
import OrderProcessingModal from './OrderProcessingModal';
import ShadowPayBankRefBox, { ActiveBankPayIntent } from './ShadowPayBankRefBox';
import { useCart } from '@/context/CartContext';
import { VisaLogo, MastercardLogo, EzCashLogo, ShadowWalletLogo, BankTransferLogo, GenieLogo } from './PaymentLogos';

interface Props {
  packages: Package[];
  userRole?: UserRole;
  verifiedPlayerUid?: string | null;
  verifiedPlayerNickname?: string | null;
  isRestocking?: boolean;
  onCheckoutComplete?: () => void;
}

export default function PackageSelector({ packages, userRole, verifiedPlayerUid, verifiedPlayerNickname, isRestocking = false, onCheckoutComplete }: Props) {
  const { addToCart, totalCount } = useCart();
  const [cartToast, setCartToast] = useState<{ show: boolean; packageName: string; quantity: number } | null>(null);
  const [effectiveRole, setEffectiveRole] = useState<UserRole | undefined>(userRole);
  const [selectedPkg, setSelectedPkg] = useState<Package | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'bank_transfer' | 'shadow_wallet' | 'ez_cash' | 'dialog_pay'>('shadow_wallet');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [userStoreName, setUserStoreName] = useState<string | null>(null);
  const [generatedReceipt, setGeneratedReceipt] = useState<any | null>(null);
  const [isProcessingOrder, setIsProcessingOrder] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<'membership' | 'levelup' | 'diamond'>('membership');

  // eZ Cash State
  const [ezCashTrxId, setEzCashTrxId] = useState('');
  const [copiedEzNumber, setCopiedEzNumber] = useState(false);
  const ezCashReceiverNumber = process.env.NEXT_PUBLIC_EZCASH_NUMBER || '0765604635';
  const ezCashReceiverName = process.env.NEXT_PUBLIC_EZCASH_NAME || 'Shadow Store';

  // Bank details state
  const [bankAccounts, setBankAccounts] = useState<any[]>([]);
  const [selectedBankId, setSelectedBankId] = useState<string>('');
  const [copiedBankAcc, setCopiedBankAcc] = useState<string | null>(null);
  const [bankIntent, setBankIntent] = useState<ActiveBankPayIntent | null>(null);

  useEffect(() => {
    async function loadBankAccounts() {
      try {
        const res = await fetch('/api/bank-details');
        const data = await res.json();
        if (data.success && Array.isArray(data.accounts) && data.accounts.length > 0) {
          setBankAccounts(data.accounts);
          setSelectedBankId(data.accounts[0].id);
        }
      } catch (e) {
        console.warn('Bank accounts fetch note:', e);
      }
    }
    loadBankAccounts();
  }, []);

  // Category counts for clean tab badges
  const membershipPkgs = packages.filter((pkg) => pkg.package_type === 'weekly_pass' || pkg.package_type === 'monthly_pass' || pkg.package_type === 'evo_access');
  const levelUpPkgs = packages.filter((pkg) => pkg.package_type === 'levelup_pass');
  const diamondPkgs = packages.filter((pkg) => pkg.package_type === 'diamond' || (!pkg.package_type && pkg.diamond_amount > 0));

  useEffect(() => {
    if (userRole) {
      setEffectiveRole(userRole);
      return;
    }
    if (typeof window !== 'undefined') {
      const savedRole = localStorage.getItem('active_session_role') as UserRole | null;
      if (savedRole) {
        setEffectiveRole(savedRole);
      }
    }
  }, [userRole]);

  const handleCopyEzNumber = () => {
    navigator.clipboard.writeText(ezCashReceiverNumber);
    setCopiedEzNumber(true);
    setTimeout(() => setCopiedEzNumber(false), 2000);
  };

  const handleAddToCart = (pkg: Package, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (pkg.under_maintenance) {
      setMessage({
        type: 'error',
        text: pkg.maintenance_message || 'Weekly Lite Pack is temporarily under maintenance. Please check back shortly.',
      });
      return;
    }
    if (isRestocking) {
      setMessage({
        type: 'error',
        text: 'Checkout paused during restock — please check back shortly.',
      });
      return;
    }
    const targetUid = (verifiedPlayerUid || '').trim();
    const price = calculatePackagePrice(pkg, effectiveRole);
    addToCart({
      packageId: pkg.id,
      packageName: pkg.package_name,
      diamonds: pkg.diamond_amount,
      price: price,
      shellCost: pkg.shell_cost,
      playerUid: targetUid,
      quantity: 1,
      image: pkg.image_url,
    });
    setCartToast({
      show: true,
      packageName: pkg.package_name,
      quantity: 1,
    });
    setMessage({
      type: 'success',
      text: targetUid
        ? `Added 1x ${pkg.package_name} (UID: ${targetUid}) to your Shopping Cart!`
        : `Added 1x ${pkg.package_name} to your Shopping Cart! You can enter or modify Player UID in your Cart.`,
    });
  };

  useEffect(() => {
    if (!cartToast?.show) return;
    const timer = setTimeout(() => {
      setCartToast(null);
    }, 4000);
    return () => clearTimeout(timer);
  }, [cartToast]);

  useEffect(() => {
    async function checkWallet() {
      try {
        const { createClient } = await import('@/lib/supabase/client');
        const supabase = createClient();
        const { data: authData } = await supabase.auth.getUser();
        if (authData?.user?.id) {
          const res = await fetch(`/api/wallet/balance?user_id=${encodeURIComponent(authData.user.id)}`);
          const data = await res.json();
          if (data.success) {
            setWalletBalance(data.wallet_balance || 0);
          }

          const { data: profile } = await supabase
            .from('profiles')
            .select('role, store_name')
            .eq('id', authData.user.id)
            .single();

          if (profile?.role) {
            setEffectiveRole(profile.role as UserRole);
            if (typeof window !== 'undefined') {
              localStorage.setItem('active_session_role', profile.role);
            }
          }
          if (profile?.store_name) {
            setUserStoreName(profile.store_name);
          }
        }
      } catch (e) {
        console.warn('Wallet check note:', e);
      }
    }
    checkWallet();
  }, []);

  const handleCheckout = async () => {
    if (isRestocking) {
      setMessage({ type: 'error', text: 'Checkout paused during restock — please check back shortly.' });
      return;
    }
    if (!selectedPkg) {
      setMessage({ type: 'error', text: 'Please select a top-up package' });
      return;
    }
    if (selectedPkg.under_maintenance) {
      setMessage({
        type: 'error',
        text: selectedPkg.maintenance_message || 'This package is temporarily under maintenance. Please check back shortly.',
      });
      return;
    }
    if (!verifiedPlayerUid) {
      setMessage({ type: 'error', text: 'Please verify your Player UID above first' });
      return;
    }

    setLoading(true);
    setMessage(null);

    const price = calculatePackagePrice(selectedPkg, effectiveRole);
    const { createClient } = await import('@/lib/supabase/client');
    const supabase = createClient();
    const { data: authData } = await supabase.auth.getUser();

    if (!authData.user) {
      setMessage({ type: 'error', text: 'You must be logged in to place an order.' });
      setLoading(false);
      return;
    }
    const userId = authData.user.id;
    const normalizedRole = (effectiveRole || '').toLowerCase();
    const tier = normalizedRole === 'gold' || normalizedRole === 'admin' ? 'gold' : (normalizedRole === 'silver' ? 'silver' : 'normal');

    if (paymentMethod === 'shadow_wallet') {
      setIsProcessingOrder(true);
      try {
        const res = await fetch('/api/orders/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            packageId: selectedPkg.id,
            packageName: selectedPkg.package_name,
            playerUid: verifiedPlayerUid,
            totalAmount: price,
            paymentMethod: 'shadow_wallet',
            priceTier: tier,
            shellCost: selectedPkg.shell_cost,
          }),
        });

        const data = await res.json();
        setIsProcessingOrder(false);
        if (data.success) {
          const deliveredNickname = data.playerNickname || verifiedPlayerUid;
          const txId = data.transactionId || (data.order?.id ? String(data.order.id).slice(0, 8).toUpperCase() : '');

          setMessage({
            type: 'success',
            text: `⚡ Recharge Successful! ${data.items || selectedPkg.package_name} delivered instantly to ${deliveredNickname} (UID: ${verifiedPlayerUid}). Garena Trx: ${txId || 'Confirmed'}`,
          });

          if (walletBalance !== null) {
            setWalletBalance(walletBalance - price);
          }

          setGeneratedReceipt({
            orderId: data.order?.id ? String(data.order.id).slice(0, 8).toUpperCase() : (txId ? txId.slice(-8) : Math.random().toString(36).slice(2, 10).toUpperCase()),
            packageName: selectedPkg.package_name,
            playerUid: verifiedPlayerUid,
            playerNickname: verifiedPlayerNickname || data.playerNickname || `UID: ${verifiedPlayerUid}`,
            transactionId: data.transactionId,
            itemsDelivered: data.items || `${selectedPkg.diamond_amount} Diamonds`,
            amount: price,
            paymentMethod: 'Shadow Wallet',
            status: 'COMPLETED & DELIVERED',
            date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
            time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
            customerName: authData.user?.user_metadata?.name || authData.user?.email?.split('@')[0].toUpperCase(),
            customerEmail: authData.user.email,
            storeName: userStoreName,
            resellerRole: effectiveRole,
          });

          if (onCheckoutComplete) onCheckoutComplete();
        } else {
          // FAILURE: Clear any receipt, do not deduct balance, and display prominent error!
          setGeneratedReceipt(null);
          setMessage({
            type: 'error',
            text: data.message || data.error || 'Topup delivery failed on Garena. Your Shadow Wallet balance was NOT charged.',
          });
        }
      } catch (err: any) {
        setIsProcessingOrder(false);
        setGeneratedReceipt(null);
        setMessage({ type: 'error', text: err.message || 'Failed to complete wallet checkout.' });
      }
      setLoading(false);
      return;
    }

    if (paymentMethod === 'ez_cash') {
      const cleanTrx = ezCashTrxId.trim();
      if (!cleanTrx) {
        setMessage({ type: 'error', text: 'Please enter the Dialog eZ Cash RN Number from your SMS receipt.' });
        setLoading(false);
        return;
      }

      setIsProcessingOrder(true);
      try {
        const res = await fetch('/api/orders/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            packageId: selectedPkg.id,
            packageName: selectedPkg.package_name,
            playerUid: verifiedPlayerUid,
            paymentMethod: 'ez_cash',
            ezCashTrxId: cleanTrx,
          }),
        });

        const data = await res.json();
        setIsProcessingOrder(false);
        if (data.success && data.status === 'completed') {
          setMessage({
            type: 'success',
            text: data.message || `Payment verified! Diamonds delivered instantly to UID: ${verifiedPlayerUid}`,
          });

          // Generate professional customer receipt
          setGeneratedReceipt({
            orderId: data.order?.id || `EZ_${Date.now()}`,
            transactionId: data.transactionId || cleanTrx,
            playerUid: verifiedPlayerUid,
            playerNickname: data.playerNickname || `UID: ${verifiedPlayerUid}`,
            packageName: selectedPkg.package_name,
            itemsDelivered: data.items || `${selectedPkg.diamond_amount} Diamonds`,
            amount: price,
            paymentMethod: 'Dialog eZ Cash',
            status: 'COMPLETED & DELIVERED',
            date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
            time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
            customerName: authData.user?.user_metadata?.name || authData.user?.email?.split('@')[0].toUpperCase(),
            customerEmail: authData.user.email,
            storeName: userStoreName,
            resellerRole: effectiveRole,
          });

          setEzCashTrxId('');
          if (onCheckoutComplete) onCheckoutComplete();
        } else {
          setGeneratedReceipt(null);
          setMessage({
            type: 'error',
            text: data.message || 'eZ Cash verification or top-up delivery failed.',
          });
        }
      } catch (err: any) {
        setIsProcessingOrder(false);
        setGeneratedReceipt(null);
        setMessage({ type: 'error', text: err.message || 'Failed to complete eZ Cash checkout.' });
      }
      setLoading(false);
      return;
    }

    if (paymentMethod === 'dialog_pay') {
      setIsProcessingOrder(true);
      try {
        const res = await fetch('/api/dialogpay/create-payment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            packageId: selectedPkg.id,
            packageName: selectedPkg.package_name,
            playerUid: verifiedPlayerUid,
            playerNickname: verifiedPlayerNickname,
          }),
        });

        const data = await res.json();

        if (data.success && data.paymentUrl) {
          window.location.href = data.paymentUrl;
          return;
        } else {
          setIsProcessingOrder(false);
          setMessage({
            type: 'error',
            text: data.message || 'Failed to initiate Dialog Pay session. Please try another payment method.',
          });
        }
      } catch (err: any) {
        setIsProcessingOrder(false);
        setMessage({ type: 'error', text: err?.message || 'Failed to initiate Dialog Pay checkout.' });
      }
      setLoading(false);
      return;
    }

    if (paymentMethod === 'bank_transfer') {
      if (!bankIntent?.reference_code) {
        setMessage({
          type: 'error',
          text: 'Please wait for your Bank Reference Code to generate before verifying payment.',
        });
        setLoading(false);
        return;
      }

      setIsProcessingOrder(true);
      try {
        const res = await fetch('/api/orders/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            packageId: selectedPkg.id,
            packageName: selectedPkg.package_name,
            playerUid: verifiedPlayerUid,
            totalAmount: price,
            paymentMethod: 'bank_transfer',
            bankReferenceCode: bankIntent.reference_code,
            bankExpectedAmount: bankIntent.expected_amount_lkr,
            priceTier: tier,
            shellCost: selectedPkg.shell_cost,
          }),
        });

        const data = await res.json();
        setIsProcessingOrder(false);
        if (data.success) {
          setMessage({
            type: 'success',
            text: data.message || '⚡ Bank Transfer Verified & Delivered Instantly!',
          });

          setGeneratedReceipt({
            orderId: data.order?.id ? String(data.order.id).slice(0, 8).toUpperCase() : bankIntent.reference_code,
            transactionId: data.transactionId || bankIntent.reference_code,
            packageName: selectedPkg.package_name,
            itemsDelivered: data.items || selectedPkg.package_name,
            playerUid: verifiedPlayerUid,
            playerNickname: data.playerNickname,
            amount: price,
            paymentMethod: `Bank Transfer (${bankIntent.reference_code})`,
            status: data.status === 'completed' ? 'COMPLETED & DELIVERED' : 'PENDING VERIFICATION',
            date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
            time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
            customerName: authData.user?.user_metadata?.name || authData.user?.email?.split('@')[0].toUpperCase(),
            customerEmail: authData.user.email,
            storeName: userStoreName,
            resellerRole: effectiveRole,
          });
          setBankIntent(null);
          if (onCheckoutComplete) onCheckoutComplete();
        } else {
          setMessage({ type: 'error', text: data.message || 'Bank transfer not verified yet.' });
        }
      } catch (err) {
        setIsProcessingOrder(false);
        setMessage({ type: 'error', text: 'Failed to verify bank transfer order' });
      }
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-2 pb-4 border-b border-slate-800">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
            <Diamond className="w-4 h-4 text-purple-400" /> Step 2: Select Recharge Package
          </h2>
          <p className="text-xs text-slate-400">Select Free Fire diamonds, Weekly Membership, or Monthly Membership</p>
        </div>
        {effectiveRole && effectiveRole !== 'normal' && (
          <span className="px-3 py-1 rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-mono font-bold uppercase shrink-0 shadow-[0_0_12px_rgba(245,158,11,0.25)] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
            <span>
              {effectiveRole === 'admin'
                ? 'Elite Reseller (Admin)'
                : effectiveRole === 'gold'
                ? 'Elite Reseller Tier Active'
                : effectiveRole === 'silver'
                ? 'Standard Reseller Tier Active'
                : `${effectiveRole} Reseller Tier Active`}
            </span>
          </span>
        )}
      </div>

      {/* Category Tabs: Memberships -> Level Up Packages -> Diamonds */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none font-gaming">
        {[
          { id: 'membership', label: `Memberships (${membershipPkgs.length})` },
          { id: 'levelup', label: `Level Up Rewards (${levelUpPkgs.length})` },
          { id: 'diamond', label: `Diamonds (${diamondPkgs.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSelectedCategory(tab.id as 'membership' | 'levelup' | 'diamond')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
              selectedCategory === tab.id
                ? 'bg-purple-600 text-white shadow-[0_0_15px_rgba(168,85,247,0.4)]'
                : 'bg-[#110e24] border border-purple-950/60 text-slate-400 hover:text-white hover:border-purple-500/40'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {packages
          .filter((pkg) => {
            if (selectedCategory === 'membership') {
              return pkg.package_type === 'weekly_pass' || pkg.package_type === 'monthly_pass' || pkg.package_type === 'evo_access';
            }
            if (selectedCategory === 'levelup') {
              return pkg.package_type === 'levelup_pass';
            }
            if (selectedCategory === 'diamond') {
              return pkg.package_type === 'diamond' || (!pkg.package_type && pkg.diamond_amount > 0);
            }
            return true;
          })
          .sort((a, b) => {
            if (selectedCategory === 'levelup' || selectedCategory === 'diamond') {
              return (a.diamond_amount || 0) - (b.diamond_amount || 0);
            }
            const aIsEvo = a.package_type === 'evo_access' ? 1 : 0;
            const bIsEvo = b.package_type === 'evo_access' ? 1 : 0;
            if (aIsEvo !== bIsEvo) return aIsEvo - bIsEvo;
            return (a.shell_cost || 0) - (b.shell_cost || 0);
          })
          .map((pkg) => {
            const finalPrice = calculatePackagePrice(pkg, effectiveRole);
            const isSelected = selectedPkg?.id === pkg.id;
            const isMembership = pkg.package_type === 'weekly_pass' || pkg.package_type === 'monthly_pass';
            const isEvo = pkg.package_type === 'evo_access';
            const isLevelUp = pkg.package_type === 'levelup_pass';
            const hasDiscount = Boolean(effectiveRole && effectiveRole !== 'normal' && pkg.normal_price && finalPrice < Number(pkg.normal_price));
            const peakSale = isMembership ? getMembershipPeakSale(pkg, finalPrice) : null;

            const subTitle = isMembership
              ? (pkg.diamond_amount > 0 ? `Membership (${pkg.diamond_amount} Diamonds)` : 'Subscription Membership')
              : isEvo
              ? 'EVO Gun Access'
              : isLevelUp
              ? `Level Up (${pkg.diamond_amount} Diamonds)`
              : `${pkg.diamond_amount} Diamonds`;

            const isUnderMaintenance = Boolean(pkg.under_maintenance);

            return (
              <div
                key={pkg.id}
                onClick={() => {
                  if (isUnderMaintenance) {
                    setMessage({
                      type: 'error',
                      text: pkg.maintenance_message || 'Weekly Lite Pack is temporarily under maintenance. Please check back shortly.',
                    });
                    return;
                  }
                  setSelectedPkg(pkg);
                }}
                className={`relative rounded-xl border p-4 transition-all flex flex-col justify-between space-y-3.5 ${
                  isUnderMaintenance
                    ? 'cursor-not-allowed opacity-65 bg-[#0e0b1f] border-amber-500/40'
                    : isSelected
                    ? 'cursor-pointer bg-[#181335] border-purple-500 shadow-[0_0_20px_rgba(168,85,247,0.28)] ring-1 ring-purple-400/50'
                    : 'cursor-pointer bg-[#110e24] border-purple-950/60 hover:border-purple-500/40 hover:bg-[#14102c] hover:shadow-[0_0_15px_rgba(168,85,247,0.15)]'
                }`}
              >
                {isUnderMaintenance ? (
                  <span className="absolute -top-2 right-3 px-2 py-0.5 rounded text-[9px] font-mono font-bold tracking-wider uppercase bg-amber-500/20 text-amber-300 border border-amber-500/60 shadow-[0_0_10px_rgba(245,158,11,0.3)] flex items-center gap-1">
                    <Clock className="w-2.5 h-2.5" /> UNDER MAINTENANCE
                  </span>
                ) : pkg.badge ? (
                  <span className="absolute -top-2 right-3 px-2 py-0.5 rounded text-[9px] font-mono font-bold tracking-wider uppercase bg-purple-950/95 text-purple-300 border border-purple-600/60 shadow-[0_0_10px_rgba(168,85,247,0.3)]">
                    {pkg.badge}
                  </span>
                ) : null}

                <div className="flex items-start gap-3">
                  <div className="w-12 h-12 rounded-lg bg-[#090714] border border-purple-950/80 flex items-center justify-center p-1.5 shrink-0">
                    <img
                      src={pkg.image_url}
                      alt={pkg.package_name || 'Free Fire Recharge Package'}
                      loading="lazy"
                      decoding="async"
                      width={48}
                      height={48}
                      className="max-w-full max-h-full object-contain"
                    />
                  </div>
                  <div>
                    <h3 className="font-bold text-white text-xs">{pkg.package_name}</h3>
                    <span className="text-[11px] text-purple-300/80 font-mono block mt-0.5">
                      {subTitle}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2.5 border-t border-purple-950/60">
                  <div>
                    <span className="text-[10px] text-slate-500 font-mono uppercase block">Price</span>
                    <div className="flex items-baseline gap-1.5 flex-wrap">
                      <span className="text-sm font-bold text-emerald-400 font-mono drop-shadow-[0_0_8px_rgba(52,211,153,0.35)]">
                        {formatCurrency(finalPrice)}
                      </span>
                      {hasDiscount ? (
                        <span className="text-[10px] text-slate-500 line-through font-mono">
                          {formatCurrency(Number(pkg.normal_price))}
                        </span>
                      ) : peakSale ? (
                        <span className="text-[10px] text-slate-500 line-through font-mono">
                          {formatCurrency(peakSale.peakPrice)}
                        </span>
                      ) : null}
                    </div>
                    {hasDiscount ? (
                      <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                        <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-400/35 text-rose-300 text-[10px] font-mono font-extrabold tracking-wide">
                          {(((Number(pkg.normal_price) - finalPrice) / Number(pkg.normal_price)) * 100).toFixed(1)}% OFF
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-300 text-[10px] font-mono font-bold">
                          -LKR {(Number(pkg.normal_price) - finalPrice).toLocaleString('en-US')}
                        </span>
                      </div>
                    ) : peakSale ? (
                      <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                        <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-400/35 text-rose-300 text-[10px] font-mono font-extrabold tracking-wide">
                          {peakSale.percentOff}% OFF
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-300 text-[10px] font-mono font-bold">
                          -LKR {peakSale.savedAmount.toLocaleString('en-US')}
                        </span>
                      </div>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {isUnderMaintenance ? (
                      <span className="px-2 py-1 rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[9px] font-mono font-bold uppercase">
                        Maintenance
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={isRestocking}
                        onClick={(e) => handleAddToCart(pkg, e)}
                        className={`p-1.5 rounded-lg border transition-all ${
                          isRestocking
                            ? 'opacity-40 cursor-not-allowed bg-[#090714] border-purple-950/60 text-slate-600'
                            : 'bg-[#090714] border-purple-950/80 text-slate-300 hover:text-white hover:border-purple-500/80 hover:shadow-[0_0_10px_rgba(168,85,247,0.25)]'
                        }`}
                        title={isRestocking ? 'Checkout paused during restock' : 'Add to Cart'}
                      >
                        <ShoppingCart className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <div
                      className={`w-5 h-5 rounded-md border flex items-center justify-center transition-all ${
                        isSelected ? 'bg-purple-600 border-purple-400 text-white shadow-[0_0_8px_rgba(168,85,247,0.5)]' : 'border-purple-950/80'
                      }`}
                    >
                      {isSelected && <Check className="w-3 h-3" />}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
      </div>

      {selectedPkg && (
        <div className="bg-[#110e24] border border-purple-950/60 rounded-xl p-6 space-y-5 shadow-xl">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <span>Step 3: Select Payment Method</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {/* 1. Visa / Mastercard (Dialog Pay) */}
            <button
              type="button"
              onClick={() => setPaymentMethod('dialog_pay')}
              className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 transition-all text-left ${
                paymentMethod === 'dialog_pay'
                  ? 'bg-[#181335] border-cyan-500/80 shadow-[0_0_18px_rgba(6,182,212,0.25)] text-white ring-1 ring-cyan-400/50'
                  : 'bg-[#090714] border-purple-950/70 text-slate-400 hover:border-cyan-500/40 hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex items-center gap-1 shrink-0">
                  <VisaLogo className="w-8 h-5" />
                  <MastercardLogo className="w-8 h-5" />
                </div>
                <div className="min-w-0">
                  <span className="font-bold text-white block text-xs truncate">Visa / MasterCard</span>
                  <span className="text-[10px] text-cyan-400 font-mono block truncate">Dialog Pay • Cards/Genie</span>
                </div>
              </div>
              <span className="shrink-0 text-[9px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/40 font-bold flex items-center gap-0.5">
                <Zap className="w-2.5 h-2.5" /> Instant
              </span>
            </button>

            {/* 2. Dialog eZ Cash */}
            <button
              type="button"
              onClick={() => setPaymentMethod('ez_cash')}
              className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 transition-all text-left ${
                paymentMethod === 'ez_cash'
                  ? 'bg-[#181335] border-amber-500/80 shadow-[0_0_18px_rgba(245,158,11,0.25)] text-white ring-1 ring-amber-400/50'
                  : 'bg-[#090714] border-purple-950/70 text-slate-400 hover:border-amber-500/40 hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <EzCashLogo className="w-10 h-5" />
                <div className="min-w-0">
                  <span className="font-bold text-white block text-xs truncate">Dialog eZ Cash</span>
                  <span className="text-[10px] text-amber-300/90 font-mono block truncate">Direct SMS Verify</span>
                </div>
              </div>
              <span className="shrink-0 text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 font-bold flex items-center gap-0.5">
                <Zap className="w-2.5 h-2.5" /> Instant
              </span>
            </button>

            {/* 3. Shadow Wallet */}
            <button
              type="button"
              onClick={() => setPaymentMethod('shadow_wallet')}
              className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 transition-all text-left ${
                paymentMethod === 'shadow_wallet'
                  ? 'bg-[#181335] border-purple-500 shadow-[0_0_18px_rgba(168,85,247,0.3)] text-white ring-1 ring-purple-400/50'
                  : 'bg-[#090714] border-purple-950/70 text-slate-400 hover:border-purple-500/40 hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <ShadowWalletLogo className="w-8 h-5" />
                <div className="min-w-0">
                  <span className="font-bold text-white block text-xs truncate">Shadow Wallet</span>
                  <span className="text-[10px] text-purple-300 font-mono block truncate">
                    {walletBalance !== null ? `Bal: LKR ${walletBalance.toLocaleString()}` : 'Prepaid Balance'}
                  </span>
                </div>
              </div>
              <span className="shrink-0 text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 font-bold flex items-center gap-0.5">
                <Zap className="w-2.5 h-2.5" /> Instant
              </span>
            </button>

            {/* 4. Bank Transfer */}
            <button
              type="button"
              onClick={() => setPaymentMethod('bank_transfer')}
              className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 transition-all text-left ${
                paymentMethod === 'bank_transfer'
                  ? 'bg-[#181335] border-purple-500 shadow-[0_0_15px_rgba(168,85,247,0.25)] text-white ring-1 ring-purple-400/40'
                  : 'bg-[#090714] border-purple-950/70 text-slate-400 hover:border-purple-500/40 hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <BankTransferLogo className="w-8 h-5" />
                <div className="min-w-0">
                  <span className="font-bold text-white block text-xs truncate">Bank Transfer</span>
                  <span className="text-[10px] text-slate-400 font-mono block truncate">Slip Upload</span>
                </div>
              </div>
              <span className="shrink-0 text-[9px] font-mono px-2 py-0.5 rounded bg-yellow-500/15 text-yellow-300 border border-yellow-500/40 font-bold flex items-center gap-1">
                <Clock className="w-2.5 h-2.5 text-yellow-400" />
                <span>Manual ( 5m-3h Delay )</span>
              </span>
            </button>
          </div>

          {paymentMethod === 'dialog_pay' && (
            <div className="bg-[#090714] p-4 rounded-xl border border-cyan-950/60 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-purple-950/60">
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <VisaLogo className="w-9 h-6" />
                    <MastercardLogo className="w-9 h-6" />
                    <GenieLogo className="w-10 h-6" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-white block">Visa &amp; Mastercard Online Payment</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 text-[10px] text-emerald-400 font-mono bg-emerald-500/10 px-2.5 py-1 rounded-md border border-emerald-500/30">
                  <Zap className="w-3 h-3 text-emerald-400" /> Automated Instant Delivery
                </div>
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Pay securely using any Sri Lankan or International <strong>Visa</strong> or <strong>Mastercard</strong> credit/debit card, or <strong>Genie Mobile Wallet</strong> through Dialog Axiata PLC. In-game diamonds are credited automatically upon 3DS confirmation.
              </p>

              {selectedPkg && (() => {
                const basePrice = calculatePackagePrice(selectedPkg, effectiveRole);
                const gatewayFee = Math.round(basePrice * 0.0275 * 100) / 100;
                const totalPayable = Math.round((basePrice + gatewayFee) * 100) / 100;
                return (
                  <div className="pt-2 border-t border-purple-950/50 space-y-1.5 text-xs font-mono">
                    <div className="flex justify-between text-slate-400">
                      <span>Package Price:</span>
                      <span className="text-slate-200">{formatCurrency(basePrice)}</span>
                    </div>
                    <div className="flex justify-between text-cyan-400">
                      <span>Gateway Processing Fee (2.75%):</span>
                      <span>+{formatCurrency(gatewayFee)}</span>
                    </div>
                    <div className="flex justify-between text-white font-bold text-sm pt-1 border-t border-purple-950/40">
                      <span>Total to Pay:</span>
                      <span className="text-emerald-400 drop-shadow-[0_0_8px_rgba(52,211,153,0.35)]">
                        {formatCurrency(totalPayable)}
                      </span>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {paymentMethod === 'ez_cash' && (
            <div className="space-y-3 bg-[#090714] p-4 rounded-lg border border-purple-950/80">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-purple-950/60">
                <div className="space-y-0.5">
                  <span className="text-[10px] font-mono uppercase text-purple-400 font-semibold block">
                    Dialog eZ Cash Merchant Number
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-mono font-bold text-white tracking-wider">
                      {ezCashReceiverNumber}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyEzNumber}
                      className="px-2 py-0.5 rounded bg-[#181335] hover:bg-[#201b44] text-purple-300 text-xs font-mono flex items-center gap-1 border border-purple-700/60 hover:shadow-[0_0_10px_rgba(168,85,247,0.3)] transition-all"
                    >
                      {copiedEzNumber ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedEzNumber ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <span className="text-[11px] text-slate-400 block">Account: {ezCashReceiverName}</span>
                </div>

                <div className="bg-[#110e24] border border-purple-950/80 px-3.5 py-1.5 rounded-lg text-left sm:text-right">
                  <span className="text-[10px] uppercase font-semibold text-slate-400 block">Exact Amount</span>
                  <span className="text-sm font-bold text-emerald-400 font-mono drop-shadow-[0_0_8px_rgba(52,211,153,0.35)]">
                    LKR {calculatePackagePrice(selectedPkg, effectiveRole).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-300">
                  Enter Dialog eZ Cash RN Number
                </label>
                <input
                  type="text"
                  required
                  placeholder="Enter RN number from Dialog SMS (e.g. 260315...)"
                  value={ezCashTrxId}
                  onChange={(e) => setEzCashTrxId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#110e24] border border-purple-950/80 rounded-lg text-white font-mono uppercase placeholder-slate-500 text-xs focus:outline-none focus:border-cyan-400 focus:shadow-[0_0_12px_rgba(6,182,212,0.3)]"
                />
              </div>
            </div>
          )}

          {paymentMethod === 'bank_transfer' && (
            <div className="space-y-3 bg-[#090714] p-4 rounded-lg border border-purple-950/80">
              {/* Bank Selection if multiple accounts exist */}
              {bankAccounts.length > 1 && (
                <div className="space-y-1.5">
                  <label className="block text-[10px] font-mono uppercase text-purple-400 font-semibold">
                    Select Deposit Bank
                  </label>
                  <select
                    value={selectedBankId}
                    onChange={(e) => setSelectedBankId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#110e24] border border-purple-950/80 rounded-lg text-white font-semibold text-xs focus:outline-none focus:border-purple-500"
                  >
                    {bankAccounts.map((b) => (
                      <option key={b.id} value={b.id} className="bg-[#110e24] text-white">
                        {b.bank_name} - {b.account_number}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {(() => {
                const activeAcc = bankAccounts.find((b) => b.id === selectedBankId) || bankAccounts[0];
                if (activeAcc) {
                  return (
                    <div className="p-3.5 rounded-xl bg-[#110e24] border border-purple-900/50 text-xs space-y-2 text-slate-300">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono uppercase text-purple-400 font-semibold flex items-center gap-1.5">
                          <Landmark className="w-3.5 h-3.5" />
                          <span>Verified Bank Account</span>
                        </span>
                        {activeAcc.branch_name && (
                          <span className="text-[10px] font-mono text-purple-300/80 bg-purple-950/60 px-2 py-0.5 rounded-full border border-purple-800/40">
                            {activeAcc.branch_name}
                          </span>
                        )}
                      </div>

                      <p className="font-extrabold text-sm text-white">{activeAcc.bank_name}</p>

                      <div className="flex items-center justify-between pt-1 border-t border-purple-950/60">
                        <span className="text-slate-400 text-xs">Account No:</span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-emerald-400 tracking-wider text-sm">
                            {activeAcc.account_number}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(activeAcc.account_number);
                              setCopiedBankAcc(activeAcc.id);
                              setTimeout(() => setCopiedBankAcc(null), 2500);
                            }}
                            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
                            title="Copy Account Number"
                          >
                            {copiedBankAcc === activeAcc.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs pt-1 border-t border-purple-950/60">
                        <span className="text-slate-400">Account Name:</span>
                        <span className="font-bold text-white tracking-wide">{activeAcc.account_name}</span>
                      </div>

                      {activeAcc.instructions && (
                        <p className="text-[11px] text-slate-400 pt-1 border-t border-purple-950/60 leading-relaxed italic">
                          {activeAcc.instructions}
                        </p>
                      )}
                    </div>
                  );
                }
                return null;
              })()}

              <ShadowPayBankRefBox
                amount={calculatePackagePrice(selectedPkg, effectiveRole)}
                bankHint={(bankAccounts.find((b) => b.id === selectedBankId) || bankAccounts[0])?.bank_name}
                context="diamond_topup"
                intent={bankIntent}
                onIntentChange={setBankIntent}
              />
            </div>
          )}

          {message && (
            <div
              className={`p-3.5 rounded-lg border text-xs leading-relaxed ${
                message.type === 'success'
                  ? 'bg-emerald-950/20 border-emerald-500/40 text-emerald-300'
                  : 'bg-rose-950/20 border-rose-500/40 text-rose-300'
              }`}
            >
              <p>{message.text}</p>
            </div>
          )}

          {isRestocking && (
            <div className="p-4 rounded-xl bg-gradient-to-r from-amber-950/60 via-[#19142e] to-amber-950/40 border border-amber-500/60 text-amber-200 text-xs font-semibold flex items-center gap-3 shadow-[0_0_20px_rgba(245,158,11,0.2)]">
              <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center shrink-0 text-amber-400">
                <RefreshCw className="w-4 h-4 animate-spin" />
              </div>
              <div className="space-y-0.5">
                <span className="text-[10px] uppercase font-mono font-bold text-amber-400 tracking-wider block">
                  Restock Notice
                </span>
                <p className="text-xs text-white">
                  Checkout paused during restock — please check back shortly.
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-gaming">
            <button
              type="button"
              disabled={isRestocking}
              onClick={(e) => selectedPkg && !isRestocking && handleAddToCart(selectedPkg, e)}
              className={`py-3 rounded-lg flex items-center justify-center gap-2 transition-all text-xs uppercase tracking-wider font-semibold border ${
                isRestocking
                  ? 'bg-[#090714] border-purple-950/40 text-slate-600 cursor-not-allowed opacity-50'
                  : 'bg-[#090714] border-purple-950/80 text-slate-300 hover:text-white hover:border-purple-500/60 hover:shadow-[0_0_12px_rgba(168,85,247,0.2)]'
              }`}
            >
              <ShoppingCart className="w-4 h-4 text-purple-400" />
              <span>Add to Cart</span>
            </button>

            <button
              type="button"
              onClick={handleCheckout}
              disabled={loading || isRestocking}
              className={`py-3 rounded-lg font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all shadow-sm ${
                isRestocking
                  ? 'bg-slate-800/80 border border-slate-700/60 text-slate-400 cursor-not-allowed opacity-75'
                  : 'bg-purple-600 hover:bg-purple-500 text-white neon-glow-btn'
              }`}
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin text-white" />
              ) : isRestocking ? (
                <>
                  <RefreshCw className="w-4 h-4 text-amber-400 animate-spin" />
                  <span>Checkout Paused (Restocking)</span>
                </>
              ) : paymentMethod === 'ez_cash' ? (
                <>Verify eZ Cash ({formatCurrency(calculatePackagePrice(selectedPkg, effectiveRole))}) & Top-Up</>
              ) : paymentMethod === 'dialog_pay' ? (
                <>
                  Pay {formatCurrency(Math.round((calculatePackagePrice(selectedPkg, effectiveRole) + Math.round(calculatePackagePrice(selectedPkg, effectiveRole) * 0.0275 * 100) / 100) * 100) / 100)} & Recharge Now
                </>
              ) : (
                <>Pay {formatCurrency(calculatePackagePrice(selectedPkg, effectiveRole))} & Recharge Now</>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Order Processing Preloader Modal */}
      <OrderProcessingModal
        isOpen={isProcessingOrder}
        packageName={selectedPkg?.package_name}
        playerUid={verifiedPlayerUid || undefined}
        playerNickname={verifiedPlayerNickname || undefined}
        amount={
          selectedPkg
            ? paymentMethod === 'dialog_pay'
              ? Math.round((calculatePackagePrice(selectedPkg, effectiveRole) + Math.round(calculatePackagePrice(selectedPkg, effectiveRole) * 0.0275 * 100) / 100) * 100) / 100
              : calculatePackagePrice(selectedPkg, effectiveRole)
            : undefined
        }
        paymentMethod={paymentMethod}
      />

      {/* Transaction Receipt Modal */}
      <TransactionReceiptModal
        receipt={generatedReceipt}
        onClose={() => setGeneratedReceipt(null)}
      />

      {/* Floating Cart Toast Notification */}
      {cartToast?.show && (
        <aside
          aria-label="Cart Notification"
          className="fixed bottom-5 right-5 sm:bottom-8 sm:right-8 z-50 max-w-sm w-[calc(100%-2.5rem)] bg-[#110e24]/95 backdrop-blur-md border border-purple-500/50 rounded-xl p-4 shadow-[0_0_30px_rgba(168,85,247,0.35)] text-white animate-in fade-in slide-in-from-bottom-5 duration-300"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <ShoppingCart className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5 font-gaming">
                  <Check className="w-3.5 h-3.5 text-emerald-400" /> Added to Cart!
                </h4>
                <button
                  type="button"
                  onClick={() => setCartToast(null)}
                  className="text-slate-400 hover:text-white p-0.5 rounded transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-200 truncate mt-1 font-medium">
                {cartToast.packageName}
              </p>
              <div className="flex items-center gap-2 mt-3 font-gaming">
                <Link
                  href="/cart"
                  className="px-3.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold transition-all shadow-[0_0_12px_rgba(168,85,247,0.4)] flex items-center gap-1.5"
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  <span>View Cart ({totalCount})</span>
                </Link>
                <button
                  type="button"
                  onClick={() => setCartToast(null)}
                  className="px-3 py-1.5 rounded-lg bg-[#181335] hover:bg-[#201b44] text-slate-300 hover:text-white text-xs transition-colors border border-purple-900/50"
                >
                  Continue
                </button>
              </div>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
