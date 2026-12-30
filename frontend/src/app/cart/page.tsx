'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useCart } from '@/context/CartContext';
import { ShoppingCart, Trash2, Plus, Minus, ArrowLeft, ShieldCheck, Check, Wallet, Landmark, Loader2, Zap, AlertCircle, Smartphone, Copy, Sparkles, Upload, RefreshCw, CreditCard, Clock } from 'lucide-react';
import { formatCurrency, calculatePackagePrice } from '@/lib/pricing';
import { Package, UserRole } from '@/types/database';
import { OFFICIAL_GARENA_PACKAGES } from '@/lib/garenaPackages';
import TransactionReceiptModal from '@/components/TransactionReceiptModal';
import OrderProcessingModal from '@/components/OrderProcessingModal';
import ShadowPayBankRefBox, { ActiveBankPayIntent } from '@/components/ShadowPayBankRefBox';
import { VisaLogo, MastercardLogo, EzCashLogo, ShadowWalletLogo, BankTransferLogo, GenieLogo } from '@/components/PaymentLogos';

export default function CartPage() {
  const { cartItems, removeFromCart, updateQuantity, updatePlayerUid, clearCart, cartTotal, totalCount } = useCart();
  const [paymentMethod, setPaymentMethod] = useState<'shadow_wallet' | 'ez_cash' | 'dialog_pay' | 'bank_transfer'>('shadow_wallet');
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [isRestocking, setIsRestocking] = useState(false);
  const [isProcessingOrder, setIsProcessingOrder] = useState(false);
  const [userStoreName, setUserStoreName] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [generatedReceipt, setGeneratedReceipt] = useState<any | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Dialog eZ Cash & Bank Transfer State
  const [ezCashTrxId, setEzCashTrxId] = useState('');
  const [copiedEzNumber, setCopiedEzNumber] = useState(false);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [packagesList, setPackagesList] = useState<Package[]>(OFFICIAL_GARENA_PACKAGES);
  const [bankAccounts, setBankAccounts] = useState<any[]>([]);
  const [selectedBankId, setSelectedBankId] = useState<string>('');
  const [copiedBankAcc, setCopiedBankAcc] = useState<string | null>(null);
  const [bankIntent, setBankIntent] = useState<ActiveBankPayIntent | null>(null);

  const ezCashReceiverNumber = process.env.NEXT_PUBLIC_EZCASH_NUMBER || '0765604635';
  const ezCashReceiverName = process.env.NEXT_PUBLIC_EZCASH_NAME || 'Shadow Store';

  const handleCopyEzNumber = () => {
    navigator.clipboard.writeText(ezCashReceiverNumber);
    setCopiedEzNumber(true);
    setTimeout(() => setCopiedEzNumber(false), 2000);
  };

  useEffect(() => {
    async function loadUserData() {
      try {
        if (typeof window !== 'undefined') {
          const savedRole = localStorage.getItem('active_session_role');
          if (savedRole) setUserRole(savedRole);
        }
        const { createClient } = await import('@/lib/supabase/client');
        const supabase = createClient();
        const { data: authData } = await supabase.auth.getUser();

        if (authData?.user?.id) {
          const res = await fetch(`/api/wallet/balance?user_id=${encodeURIComponent(authData.user.id)}`);
          const data = await res.json();
          if (data.success) {
            setWalletBalance(data.wallet_balance || 0);
          }

          const profileRes = await supabase.from('profiles').select('*').eq('id', authData.user.id).single();
          if (profileRes.data) {
            setUserRole(profileRes.data.role);
            if (typeof window !== 'undefined') {
              localStorage.setItem('active_session_role', profileRes.data.role);
            }
            setUserStoreName(profileRes.data.store_name);
          }
        }
      } catch (err) {
        console.error('Error loading cart page user data:', err);
      }

      // Check if Free Fire restock alert is active
      try {
        const rRes = await fetch('/api/restock-alert');
        const rData = await rRes.json();
        const rAlert = rData.restockAlert || rData.alert;
        if (rData.success && rAlert?.enabled) {
          setIsRestocking(true);
        }
      } catch (rErr) {
        console.warn('Restock alert check note:', rErr);
      }
    }
    loadUserData();
  }, []);

  useEffect(() => {
    async function fetchDbPackages() {
      try {
        const res = await fetch('/api/packages');
        const data = await res.json();
        if (data.success && data.packages && data.packages.length > 0) {
          setPackagesList(data.packages as Package[]);
        }
      } catch (e) {
        // Fallback to official catalog
      }
    }
    fetchDbPackages();
  }, []);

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

  const getItemPrice = (item: { packageId: string; packageName: string; price: number }) => {
    const normalizedRole = (userRole || '').toLowerCase();
    const pkg = packagesList.find(
      (p) => p.id === item.packageId || p.package_name.toLowerCase() === item.packageName.toLowerCase()
    );
    if (pkg) {
      return calculatePackagePrice(pkg, normalizedRole as UserRole);
    }
    return item.price;
  };

  const effectiveCartTotal = cartItems.reduce((acc, item) => acc + getItemPrice(item) * item.quantity, 0);
  const gatewayFee = paymentMethod === 'dialog_pay' ? Math.round(effectiveCartTotal * 0.0275 * 100) / 100 : 0;
  const finalPayableTotal = Math.round((effectiveCartTotal + gatewayFee) * 100) / 100;

  const handleBatchCheckout = async () => {
    if (isRestocking) {
      setErrorMsg('Checkout paused during restock — please check back shortly.');
      return;
    }
    if (cartItems.length === 0) return;

    // Verify all items have valid Player UIDs (min 5 characters)
    const missingUidIndex = cartItems.findIndex((item) => !item.playerUid || item.playerUid.trim().length < 5);
    if (missingUidIndex > -1) {
      setErrorMsg(`Item #${missingUidIndex + 1} (${cartItems[missingUidIndex].packageName}) requires a valid Free Fire Player UID (min 5 digits).`);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const { createClient } = await import('@/lib/supabase/client');
      const supabase = createClient();
      const { data: authData } = await supabase.auth.getUser();

      if (!authData?.user) {
        setErrorMsg('You must be logged in to complete your checkout.');
        setLoading(false);
        return;
      }

      const normalizedCartRole = (userRole || '').toLowerCase();
      const effectiveCartTier = normalizedCartRole === 'gold' || normalizedCartRole === 'admin' ? 'gold' : (normalizedCartRole === 'silver' ? 'silver' : 'normal');

      // 1. SHADOW WALLET CHECKOUT
      if (paymentMethod === 'shadow_wallet') {
        if (walletBalance !== null && walletBalance < effectiveCartTotal) {
          setErrorMsg(`Insufficient Shadow Wallet balance. Required: LKR ${effectiveCartTotal.toLocaleString()}, Available: LKR ${walletBalance.toLocaleString()}`);
          setLoading(false);
          return;
        }

        setIsProcessingOrder(true);

        const res = await fetch('/api/orders/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: cartItems.map((item) => ({
              packageId: item.packageId,
              packageName: item.packageName,
              playerUid: item.playerUid,
              quantity: item.quantity,
              price: getItemPrice(item),
              shellCost: item.shellCost || 0,
            })),
            paymentMethod: 'shadow_wallet',
            priceTier: effectiveCartTier,
          }),
        });

        const data = await res.json();
        if (!data.success) {
          throw new Error(data.message || 'Failed to complete Shadow Wallet batch order.');
        }

        const isPartial = data.status === 'partial';
        const netCharged = typeof data.totalAmount === 'number'
          ? data.totalAmount
          : effectiveCartTotal - (Number(data.refundedAmount) || 0);

        // Deduct only net charged amount from local wallet state
        if (walletBalance !== null) {
          setWalletBalance(Math.max(0, walletBalance - netCharged));
        }

        // Fresh balance sync from server
        fetch(`/api/wallet/balance?user_id=${encodeURIComponent(authData.user.id)}`)
          .then((r) => r.json())
          .then((b) => {
            if (b.success && typeof b.wallet_balance === 'number') setWalletBalance(b.wallet_balance);
          })
          .catch(() => {});

        if (isPartial) {
          setSuccessMsg(data.message || 'Partial delivery completed. Failed items were automatically refunded to your Shadow Wallet.');
        } else {
          setSuccessMsg(`⚡ Successfully placed and delivered ${data.itemsCount || totalCount} item(s) using Shadow Wallet balance!`);
        }

        const deliveredSummary = Array.isArray(data.deliveredItems) && data.deliveredItems.length > 0
          ? data.deliveredItems.join(', ')
          : cartItems.map((i) => `${i.quantity}x ${i.packageName}`).join(', ');

        const refundedSummary = Array.isArray(data.refundedItems) && data.refundedItems.length > 0
          ? ` (Refunded: ${data.refundedItems.join(', ')})`
          : '';

        setGeneratedReceipt({
          orderId: data.orders?.[0]?.id ? String(data.orders[0].id).slice(0, 8).toUpperCase() : (data.transactionId ? String(data.transactionId).slice(-8) : Math.random().toString(36).slice(2, 10).toUpperCase()),
          packageName: isPartial
            ? `Partial Delivery (${data.deliveredItems?.length || 1} Delivered${refundedSummary})`
            : (cartItems.length === 1 ? cartItems[0].packageName : `Batch Top-Up (${totalCount} Items)`),
          playerUid: cartItems[0].playerUid,
          playerNickname: data.playerNickname,
          transactionId: data.transactionId,
          itemsDelivered: deliveredSummary,
          amount: netCharged,
          paymentMethod: 'Shadow Wallet',
          status: isPartial ? 'PARTIAL COMPLETED' : 'COMPLETED & DELIVERED',
          date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
          time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
          customerName: authData.user?.user_metadata?.name || authData.user?.email?.split('@')[0].toUpperCase(),
          customerEmail: authData.user.email,
          storeName: userStoreName,
          resellerRole: userRole,
        });

        clearCart();
      } else if (paymentMethod === 'ez_cash') {
        // 2. DIALOG EZ CASH CHECKOUT
        const cleanTrx = ezCashTrxId.trim();
        if (!cleanTrx) {
          setErrorMsg('Please enter the Dialog eZ Cash RN Number from your SMS receipt.');
          setLoading(false);
          return;
        }

        setIsProcessingOrder(true);

        const res = await fetch('/api/orders/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: cartItems.map((item) => ({
              packageId: item.packageId,
              packageName: item.packageName,
              playerUid: item.playerUid,
              quantity: item.quantity,
              price: getItemPrice(item),
              shellCost: item.shellCost || 0,
            })),
            paymentMethod: 'ez_cash',
            ezCashTrxId: cleanTrx,
            priceTier: effectiveCartTier,
          }),
        });

        const data = await res.json();
        if (!data.success) {
          throw new Error(data.message || 'Dialog eZ Cash verification failed.');
        }

        const isEzPartial = data.status === 'partial';
        const netEzCharged = typeof data.totalAmount === 'number'
          ? data.totalAmount
          : effectiveCartTotal - (Number(data.refundedAmount) || 0);

        if (Number(data.refundedAmount) > 0) {
          fetch(`/api/wallet/balance?user_id=${encodeURIComponent(authData.user.id)}`)
            .then((r) => r.json())
            .then((b) => {
              if (b.success && typeof b.wallet_balance === 'number') setWalletBalance(b.wallet_balance);
            })
            .catch(() => {});
        }

        if (isEzPartial) {
          setSuccessMsg(data.message || 'Partial delivery completed. Failed items credited to your Shadow Wallet balance.');
        } else {
          setSuccessMsg(`⚡ Dialog eZ Cash verified! Delivered ${data.itemsCount || totalCount} item(s) to Garena Free Fire!`);
        }

        const ezDeliveredSummary = Array.isArray(data.deliveredItems) && data.deliveredItems.length > 0
          ? data.deliveredItems.join(', ')
          : cartItems.map((i) => `${i.quantity}x ${i.packageName}`).join(', ');

        const ezRefundedSummary = Array.isArray(data.refundedItems) && data.refundedItems.length > 0
          ? ` (Credited to Wallet: ${data.refundedItems.join(', ')})`
          : '';

        setGeneratedReceipt({
          orderId: data.orders?.[0]?.id ? String(data.orders[0].id).slice(0, 8).toUpperCase() : cleanTrx,
          packageName: isEzPartial
            ? `Partial Delivery (${data.deliveredItems?.length || 1} Delivered${ezRefundedSummary})`
            : (cartItems.length === 1 ? cartItems[0].packageName : `Batch Top-Up (${totalCount} Items)`),
          playerUid: cartItems[0].playerUid,
          playerNickname: data.playerNickname,
          transactionId: data.transactionId || cleanTrx,
          itemsDelivered: ezDeliveredSummary,
          amount: netEzCharged,
          paymentMethod: 'Dialog eZ Cash',
          status: isEzPartial ? 'PARTIAL COMPLETED' : 'COMPLETED & DELIVERED',
          date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
          time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
          customerName: authData.user?.user_metadata?.name || authData.user?.email?.split('@')[0].toUpperCase(),
          customerEmail: authData.user.email,
          storeName: userStoreName,
          resellerRole: userRole,
        });

        clearCart();
      } else if (paymentMethod === 'dialog_pay') {
        // 3. DIALOG PAY BUSINESS CHECKOUT (Cards & Mobile Wallets via Genie)
        setIsProcessingOrder(true);

        const res = await fetch('/api/dialogpay/create-payment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: cartItems.map((item) => ({
              packageId: item.packageId,
              packageName: item.packageName,
              playerUid: item.playerUid,
              quantity: item.quantity,
              price: getItemPrice(item),
              shellCost: item.shellCost || 0,
            })),
          }),
        });

        const data = await res.json();
        if (!data.success || !data.paymentUrl) {
          throw new Error(data.message || 'Failed to initiate Dialog Pay checkout session.');
        }

        // Redirect customer to Dialog Pay hosted checkout portal
        window.location.href = data.paymentUrl;
        return;
      } else if (paymentMethod === 'bank_transfer') {
        // 4. BANK TRANSFER CHECKOUT (ShadowPay LK Auto-Verify — No Slip Required!)
        if (!bankIntent?.reference_code) {
          setErrorMsg('Please wait for your Bank Transfer Reference Code to generate before verifying.');
          setLoading(false);
          return;
        }

        setIsProcessingOrder(true);

        const res = await fetch('/api/orders/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: cartItems.map((item) => ({
              packageId: item.packageId,
              packageName: item.packageName,
              playerUid: item.playerUid,
              quantity: item.quantity,
              price: getItemPrice(item),
              shellCost: item.shellCost || 0,
            })),
            paymentMethod: 'bank_transfer',
            bankReferenceCode: bankIntent.reference_code,
            bankExpectedAmount: bankIntent.expected_amount_lkr,
            priceTier: effectiveCartTier,
          }),
        });

        const data = await res.json();
        if (!data.success) {
          throw new Error(data.message || 'Bank transfer not detected yet. Wait 20–40s and retry.');
        }

        setSuccessMsg(data.message || `⚡ Bank Transfer Verified (${bankIntent.reference_code}) & Delivered Instantly!`);

        setGeneratedReceipt({
          orderId: data.orders?.[0]?.id ? String(data.orders[0].id).slice(0, 8).toUpperCase() : bankIntent.reference_code,
          transactionId: data.transactionId || bankIntent.reference_code,
          packageName: cartItems.length === 1 ? cartItems[0].packageName : `Batch Top-Up (${totalCount} Items)`,
          itemsDelivered: Array.isArray(data.deliveredItems) ? data.deliveredItems.join(', ') : undefined,
          playerUid: cartItems[0].playerUid,
          playerNickname: data.playerNickname,
          amount: typeof data.totalAmount === 'number' ? data.totalAmount : effectiveCartTotal,
          paymentMethod: `Bank Transfer (${bankIntent.reference_code})`,
          status: data.status === 'completed' ? 'COMPLETED & DELIVERED' : data.status === 'partial' ? 'PARTIAL COMPLETED' : 'PENDING VERIFICATION',
          date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
          time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
          customerName: authData.user?.user_metadata?.name || authData.user?.email?.split('@')[0].toUpperCase(),
          customerEmail: authData.user.email,
          storeName: userStoreName,
          resellerRole: userRole,
        });

        clearCart();
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'An error occurred during checkout. Please try again.');
    } finally {
      setIsProcessingOrder(false);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#080711] pb-24 text-white">
      {/* Top Header */}
      <div className="py-8 bg-[#0c0a1a] border-b border-white/[0.08]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-2">
          <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
            <Link href="/" className="hover:text-purple-400 transition-colors">Home</Link>
            <span>/</span>
            <span className="text-purple-300 font-semibold">Shopping Cart ({totalCount} items)</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight flex items-center gap-3">
            <ShoppingCart className="w-6 h-6 text-purple-400" /> Shopping Cart
          </h1>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 mt-6 space-y-6">
        <Link href="/games" className="inline-flex items-center gap-2 text-xs font-medium text-slate-400 hover:text-purple-300 transition-colors">
          <ArrowLeft className="w-4 h-4" /> Continue Shopping
        </Link>

        {cartItems.length === 0 ? (
          <div className="p-10 rounded-xl bg-[#110e24] border border-white/[0.08] text-center space-y-4 max-w-md mx-auto my-12">
            <div className="w-14 h-14 rounded-full bg-white/[0.04] border border-white/[0.08] flex items-center justify-center mx-auto text-purple-400">
              <ShoppingCart className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-white">Your Cart is Empty</h2>
              <p className="text-xs sm:text-sm text-slate-400">Add Free Fire diamond packages to your cart to proceed with checkout.</p>
            </div>
            <Link
              href="/games"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-semibold text-xs transition-colors shadow-sm"
            >
              Browse Packages
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Cart Items List */}
            <div className="lg:col-span-2 space-y-3">
              <div className="flex justify-between items-center pb-2 border-b border-white/[0.08]">
                <h2 className="text-sm font-semibold text-slate-300">Selected Items ({cartItems.length})</h2>
                <button
                  onClick={clearCart}
                  className="text-xs text-red-400 hover:text-red-300 font-medium flex items-center gap-1 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Clear Cart
                </button>
              </div>

              {cartItems.map((item) => {
                const unitPrice = getItemPrice(item);
                const hasDiscount = unitPrice < item.price;
                const isUidMissing = !item.playerUid || item.playerUid.trim().length < 5;

                return (
                  <div key={item.cartId} className="p-4 sm:p-5 rounded-xl bg-[#110e24] border border-white/[0.08] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 transition-colors hover:border-white/20">
                    <div className="flex items-center gap-3.5">
                      <div className="w-12 h-12 rounded-lg bg-[#080711] border border-white/10 flex items-center justify-center p-2 shrink-0">
                        {item.image ? (
                          <img src={item.image} alt={item.packageName} className="max-w-full max-h-full object-contain" />
                        ) : (
                          <Zap className="w-5 h-5 text-purple-400" />
                        )}
                      </div>
                      <div className="space-y-1">
                        <h3 className="font-bold text-white text-sm">{item.packageName}</h3>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs text-purple-300 font-mono">
                            {item.diamonds} Diamonds
                          </span>
                          <span className="text-xs text-slate-500 font-mono">•</span>
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-xs font-bold text-emerald-400 font-mono">
                              LKR {unitPrice.toFixed(2)} each
                            </span>
                            {hasDiscount && (
                              <span className="text-[10px] text-slate-500 line-through font-mono">
                                LKR {item.price.toFixed(2)}
                              </span>
                            )}
                          </div>
                          {hasDiscount && (
                            <span className="text-[9px] font-mono font-bold px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                              Wholesale Tier
                            </span>
                          )}
                        </div>
                        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 pt-1">
                          <span className="text-[11px] text-slate-400 font-mono shrink-0">UID:</span>
                          <input
                            type="text"
                            value={item.playerUid}
                            onChange={(e) => updatePlayerUid(item.cartId, e.target.value)}
                            placeholder="Player UID (min 5 digits)"
                            className={`px-2.5 py-1 bg-[#080711] border rounded-md text-xs font-mono font-medium text-white w-full sm:w-48 focus:outline-none ${
                              isUidMissing
                                ? 'border-amber-500/60 focus:border-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.2)]'
                                : 'border-white/10 focus:border-purple-500'
                            }`}
                          />
                          {isUidMissing && (
                            <span className="text-[10px] text-amber-400 font-mono">Player UID required</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between w-full sm:w-auto gap-4 border-t sm:border-t-0 border-white/[0.08] pt-3 sm:pt-0">
                      <div className="flex items-center gap-1.5 bg-[#080711] p-1 rounded-lg border border-white/10">
                        <button
                          onClick={() => updateQuantity(item.cartId, item.quantity - 1)}
                          className="w-6 h-6 rounded bg-white/[0.04] text-slate-300 hover:text-white flex items-center justify-center transition-colors"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-7 text-center font-mono font-semibold text-xs text-white">{item.quantity}</span>
                        <button
                          onClick={() => updateQuantity(item.cartId, item.quantity + 1)}
                          className="w-6 h-6 rounded bg-white/[0.04] text-slate-300 hover:text-white flex items-center justify-center transition-colors"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="text-right min-w-[90px]">
                        <span className="text-sm font-bold text-emerald-400 font-mono block">
                          LKR {(unitPrice * item.quantity).toFixed(2)}
                        </span>
                      </div>

                      <button
                        onClick={() => removeFromCart(item.cartId)}
                        className="p-1.5 text-slate-400 hover:text-red-400 transition-colors"
                        title="Remove item"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Order Summary & Checkout Sidebar */}
            <div className="space-y-4">
              <div className="p-6 rounded-xl bg-[#110e24] border border-white/[0.08] space-y-5">
                <h3 className="text-sm font-bold text-white uppercase tracking-wider border-b border-white/[0.08] pb-3">Order Summary</h3>

                {/* Wallet Balance Display */}
                {walletBalance !== null && (
                  <div className="p-3 rounded-lg bg-purple-500/10 border border-purple-500/20 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-purple-400" />
                      <span className="text-xs font-medium text-purple-300">Shadow Wallet</span>
                    </div>
                    <span className="text-xs font-mono font-bold text-emerald-400">
                      LKR {walletBalance.toFixed(2)}
                    </span>
                  </div>
                )}

                <div className="space-y-2 text-xs">
                  <div className="flex justify-between text-slate-400">
                    <span>Total Packages</span>
                    <span className="text-white font-medium">{totalCount} Item(s)</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Subtotal</span>
                    <span className="text-white font-mono font-medium">LKR {effectiveCartTotal.toFixed(2)}</span>
                  </div>
                  {userRole && userRole !== 'normal' && (
                    <div className="flex justify-between text-purple-300">
                      <span>Reseller Tier</span>
                      <span className="font-semibold uppercase text-amber-400 font-mono flex items-center gap-1">
                        <Sparkles className="w-3 h-3 text-amber-400 animate-pulse" />
                        {userRole === 'admin'
                          ? 'Elite Reseller (Admin)'
                          : userRole === 'gold'
                          ? 'Elite Reseller Tier Applied'
                          : userRole === 'silver'
                          ? 'Standard Reseller Tier Applied'
                          : `${userRole} Tier Applied`}
                      </span>
                    </div>
                  )}
                  {paymentMethod === 'dialog_pay' && (
                    <div className="flex justify-between text-cyan-400 font-mono">
                      <span>Gateway Processing Fee (2.75%)</span>
                      <span>+ LKR {gatewayFee.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-white/[0.08] pt-3 text-sm font-bold text-white">
                    <span>{paymentMethod === 'dialog_pay' ? 'Total to Pay' : 'Grand Total'}</span>
                    <span className="text-emerald-400 font-mono font-bold text-base">LKR {finalPayableTotal.toFixed(2)}</span>
                  </div>
                </div>

                {/* Payment Method Selection */}
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider block">Select Payment Method</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5">
                    {/* 1. Visa / Mastercard (Dialog Pay) */}
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('dialog_pay')}
                      className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 transition-all text-left ${
                        paymentMethod === 'dialog_pay'
                          ? 'bg-[#181335] border-cyan-500/80 shadow-[0_0_18px_rgba(6,182,212,0.25)] text-white ring-1 ring-cyan-400/50'
                          : 'bg-[#080711] border-white/10 text-slate-400 hover:border-cyan-500/40 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex items-center gap-1 shrink-0">
                          <VisaLogo className="w-8 h-5" />
                          <MastercardLogo className="w-8 h-5" />
                        </div>
                        <div className="min-w-0">
                          <span className="font-bold text-white block text-xs truncate">Visa / MasterCard</span>
                          <span className="text-[10px] text-cyan-400 font-mono block truncate">Dialog Pay • Genie</span>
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
                          : 'bg-[#080711] border-white/10 text-slate-400 hover:border-amber-500/40 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <EzCashLogo className="w-10 h-5 shrink-0" />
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
                          : 'bg-[#080711] border-white/10 text-slate-400 hover:border-purple-500/40 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ShadowWalletLogo className="w-8 h-5 shrink-0" />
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
                          : 'bg-[#080711] border-white/10 text-slate-400 hover:border-purple-500/40 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <BankTransferLogo className="w-8 h-5 shrink-0" />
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
                </div>

                {/* Dialog Pay Details */}
                {paymentMethod === 'dialog_pay' && (
                  <div className="space-y-3 bg-[#080711] p-4 rounded-xl border border-cyan-950/60">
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
                        <Zap className="w-3 h-3 text-emerald-400" /> Automated Instant Fulfillment
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      Pay instantly with any <strong>Visa</strong> or <strong>Mastercard</strong> credit/debit card, or <strong>Genie Mobile Wallet</strong> through Dialog Axiata PLC&apos;s secure gateway. Your Free Fire packages are auto-delivered immediately upon payment confirmation.
                    </p>

                    <div className="pt-2 border-t border-purple-950/50 space-y-1.5 text-xs font-mono">
                      <div className="flex justify-between text-slate-400">
                        <span>Cart Subtotal:</span>
                        <span className="text-slate-200">LKR {effectiveCartTotal.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-cyan-400">
                        <span>Gateway Processing Fee (2.75%):</span>
                        <span>+ LKR {gatewayFee.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-white font-bold text-sm pt-1 border-t border-purple-950/40">
                        <span>Total to Pay:</span>
                        <span className="text-emerald-400 drop-shadow-[0_0_8px_rgba(52,211,153,0.35)]">
                          LKR {finalPayableTotal.toFixed(2)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Dialog eZ Cash Payment Details */}
                {paymentMethod === 'ez_cash' && (
                  <div className="space-y-3 bg-[#080711] p-4 rounded-xl border border-purple-950/80">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 pb-3 border-b border-purple-950/60">
                      <div className="space-y-0.5">
                        <span className="text-[10px] font-mono uppercase text-purple-400 font-semibold block">
                          Dialog eZ Cash Receiver
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-mono font-bold text-white tracking-wider">
                            {ezCashReceiverNumber}
                          </span>
                          <button
                            type="button"
                            onClick={handleCopyEzNumber}
                            className="px-2 py-0.5 rounded bg-[#181335] hover:bg-[#201b44] text-purple-300 text-xs font-mono flex items-center gap-1 border border-purple-700/60 transition-all"
                          >
                            {copiedEzNumber ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                            <span>{copiedEzNumber ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                        <span className="text-[11px] text-slate-400 block">Account Name: {ezCashReceiverName}</span>
                      </div>

                      <div className="bg-[#110e24] border border-purple-950/80 px-3 py-1.5 rounded-lg text-left sm:text-right">
                        <span className="text-[10px] uppercase font-semibold text-slate-400 block">Exact Total</span>
                        <span className="text-sm font-bold text-emerald-400 font-mono">
                          LKR {effectiveCartTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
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

                {/* Bank Transfer Details & Receipt Upload */}
                {paymentMethod === 'bank_transfer' && (
                  <div className="space-y-3 bg-[#080711] p-4 rounded-xl border border-purple-950/80">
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
                      return (
                        <div className="p-3 rounded-lg bg-[#110e24] border border-purple-950/60 text-xs space-y-1 text-slate-300">
                          <span className="text-[10px] font-mono uppercase text-purple-400 font-semibold block">Bank Account Details</span>
                          <p className="font-semibold text-white">Commercial Bank of Ceylon</p>
                          <p className="font-mono text-slate-400">Account: <span className="text-white font-bold">8009123456</span></p>
                          <p className="font-mono text-slate-400">Name: <span className="text-white font-bold">Shadow Store</span></p>
                        </div>
                      );
                    })()}

                    <ShadowPayBankRefBox
                      amount={effectiveCartTotal}
                      bankHint={(bankAccounts.find((b) => b.id === selectedBankId) || bankAccounts[0])?.bank_name}
                      context="cart_checkout"
                      intent={bankIntent}
                      onIntentChange={setBankIntent}
                    />
                  </div>
                )}

                {/* Shadow Wallet Low Balance Alert */}
                {paymentMethod === 'shadow_wallet' && walletBalance !== null && walletBalance < effectiveCartTotal && (
                  <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
                      <span>Insufficient wallet balance.</span>
                    </div>
                    <Link
                      href="/dashboard"
                      className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-xs font-semibold transition-colors shrink-0"
                    >
                      Top Up Wallet
                    </Link>
                  </div>
                )}

                {errorMsg && (
                  <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {successMsg && (
                  <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs flex items-center gap-2">
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{successMsg}</span>
                  </div>
                )}

                {isRestocking && (
                  <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-500/50 text-amber-200 text-xs font-semibold flex items-center gap-2.5 shadow-lg shadow-amber-950/20">
                    <RefreshCw className="w-4 h-4 text-amber-400 animate-spin shrink-0" />
                    <span>Checkout paused during restock — please check back shortly.</span>
                  </div>
                )}

                <button
                  onClick={handleBatchCheckout}
                  disabled={loading || isRestocking}
                  className={`w-full py-3.5 font-semibold rounded-lg shadow-sm flex items-center justify-center gap-2 transition-all text-sm uppercase tracking-wider font-gaming ${
                    isRestocking
                      ? 'bg-slate-800/80 border border-slate-700/60 text-slate-400 cursor-not-allowed opacity-75'
                      : 'bg-purple-600 hover:bg-purple-500 text-white disabled:opacity-50'
                  }`}
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-white" />
                  ) : isRestocking ? (
                    <>
                      <RefreshCw className="w-4 h-4 text-amber-400 animate-spin" />
                      <span>Checkout Paused (Restocking)</span>
                    </>
                  ) : paymentMethod === 'dialog_pay' ? (
                    <>
                      <CreditCard className="w-4 h-4 text-cyan-300" />
                      <span>Pay LKR {finalPayableTotal.toFixed(2)} & Recharge Now</span>
                    </>
                  ) : paymentMethod === 'ez_cash' ? (
                    <>
                      <ShieldCheck className="w-4 h-4 text-purple-200" />
                      <span>Verify & Checkout ({totalCount} Items)</span>
                    </>
                  ) : paymentMethod === 'bank_transfer' ? (
                    <>
                      <Upload className="w-4 h-4 text-purple-200" />
                      <span>Submit Slip & Order ({totalCount} Items)</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4 text-purple-200" />
                      <span>Wallet Checkout ({totalCount} Items)</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Order Processing Preloader Modal */}
      <OrderProcessingModal
        isOpen={isProcessingOrder}
        packageName={cartItems.length === 1 ? cartItems[0].packageName : `Batch Top-Up (${totalCount} Items)`}
        playerUid={cartItems[0]?.playerUid}
        amount={paymentMethod === 'dialog_pay' ? finalPayableTotal : effectiveCartTotal}
        paymentMethod={paymentMethod}
      />

      {/* Transaction Receipt Modal */}
      <TransactionReceiptModal
        receipt={generatedReceipt}
        onClose={() => setGeneratedReceipt(null)}
      />
    </div>
  );
}
