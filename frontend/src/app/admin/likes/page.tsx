'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  ThumbsUp,
  RefreshCw,
  DollarSign,
  TrendingUp,
  Search,
  Send,
  CalendarClock,
  Sliders,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  Eye,
  RotateCcw,
  ShieldCheck,
  ExternalLink,
  Loader2,
  Save,
  Power,
  BarChart3,
  Trash2,
} from 'lucide-react';
import type { FFLikesConfig, LikeOrderRecord, LikeOrderType, LikePackageConfig } from '@/lib/ffLikesStore';
import type { LikesAccountStatus, LikesCheckIdResult, LikesSubscriptionItem, LikesUidStatsResult } from '@/lib/ffLikesService';

interface LikesMetrics {
  totalOrders: number;
  completedCount: number;
  todayCompletedCount: number;
  pendingCount: number;
  refundedCount: number;
  totalSalesLkr: number;
  todaySalesLkr: number;
  totalLikesDelivered: number;
  totalProviderCostUsd: number;
  totalProviderCostLkr: number;
  netProfitLkr: number;
  marginPercent: number;
}

export default function AdminFFLikesPage() {
  const [activeTab, setActiveTab] = useState<'overview' | 'dispatch' | 'subscriptions' | 'settings'>('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [config, setConfig] = useState<FFLikesConfig | null>(null);
  const [draftConfig, setDraftConfig] = useState<FFLikesConfig | null>(null);
  const [providerStatus, setProviderStatus] = useState<LikesAccountStatus | null>(null);
  const [subscriptions, setSubscriptions] = useState<LikesSubscriptionItem[]>([]);
  const [orders, setOrders] = useState<LikeOrderRecord[]>([]);
  const [metrics, setMetrics] = useState<LikesMetrics>({
    totalOrders: 0,
    completedCount: 0,
    todayCompletedCount: 0,
    pendingCount: 0,
    refundedCount: 0,
    totalSalesLkr: 0,
    todaySalesLkr: 0,
    totalLikesDelivered: 0,
    totalProviderCostUsd: 0,
    totalProviderCostLkr: 0,
    netProfitLkr: 0,
    marginPercent: 0,
  });

  // Order filter & actions
  const [orderSearch, setOrderSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [actingOrderId, setActingOrderId] = useState<string | null>(null);
  const [receiptModalUrl, setReceiptModalUrl] = useState<string | null>(null);

  // Quick Send & UID Checker state
  const [lookupUid, setLookupUid] = useState('');
  const [checkingUid, setCheckingUid] = useState(false);
  const [uidCheckRes, setUidCheckRes] = useState<LikesCheckIdResult['data'] | null>(null);
  const [uidStatsRes, setUidStatsRes] = useState<LikesUidStatsResult['data'] | null>(null);

  const [dispatchUid, setDispatchUid] = useState('');
  const [dispatchMode, setDispatchMode] = useState<LikeOrderType>('like_100');
  const [dispatchDays, setDispatchDays] = useState(7);
  const [dispatchAmountLkr, setDispatchAmountLkr] = useState('35');
  const [dispatchCustomer, setDispatchCustomer] = useState('Admin Direct Sale');
  const [dispatching, setDispatching] = useState(false);

  // Subscription cancel state
  const [cancellingSubKey, setCancellingSubKey] = useState<string | null>(null);

  // Settings save state
  const [savingSettings, setSavingSettings] = useState(false);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);

    try {
      const res = await fetch('/api/admin/likes', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setBanner({ type: 'error', text: data.message || 'Failed to load FF Likes data.' });
      } else {
        setConfig(data.config);
        setDraftConfig(data.config);
        setProviderStatus(data.providerStatus);
        setSubscriptions(Array.isArray(data.subscriptions) ? data.subscriptions : []);
        setOrders(Array.isArray(data.orders) ? data.orders : []);
        if (data.metrics) setMetrics(data.metrics);
      }
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Network error loading FF Likes panel.' });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleToggleStorefront = async () => {
    if (!config) return;
    const nextEnabled = !config.customerEnabled;
    setSavingSettings(true);
    setBanner(null);
    try {
      const res = await fetch('/api/admin/likes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update_config', customerEnabled: nextEnabled }),
      });
      const data = await res.json();
      if (data.success && data.config) {
        setConfig(data.config);
        setDraftConfig(data.config);
        setBanner({
          type: 'success',
          text: nextEnabled
            ? 'Free Fire Likes customer storefront is now LIVE!'
            : 'Free Fire Likes customer storefront set back to COMING SOON.',
        });
      } else {
        setBanner({ type: 'error', text: data.message || 'Failed to update visibility.' });
      }
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Network error' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!draftConfig) return;
    setSavingSettings(true);
    setBanner(null);
    try {
      const res = await fetch('/api/admin/likes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_config',
          customerEnabled: draftConfig.customerEnabled,
          comingSoonTitle: draftConfig.comingSoonTitle,
          comingSoonMessage: draftConfig.comingSoonMessage,
          usdToLkrRate: draftConfig.usdToLkrRate,
          packages: draftConfig.packages,
        }),
      });
      const data = await res.json();
      if (data.success && data.config) {
        setConfig(data.config);
        setDraftConfig(data.config);
        setBanner({ type: 'success', text: 'FF Likes pricing & storefront settings saved!' });
        await loadData(true);
      } else {
        setBanner({ type: 'error', text: data.message || 'Could not save settings.' });
      }
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Network error saving settings.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCheckUid = async () => {
    const clean = lookupUid.trim();
    if (!/^\d{7,15}$/.test(clean)) {
      setBanner({ type: 'error', text: 'Enter a valid Free Fire UID (7–15 digits).' });
      return;
    }
    setCheckingUid(true);
    setBanner(null);
    setUidCheckRes(null);
    setUidStatsRes(null);

    try {
      const [chkRes, statsRes] = await Promise.all([
        fetch('/api/admin/likes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'check_id', uid: clean }),
        }),
        fetch('/api/admin/likes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'uid_stats', uid: clean, days: 30 }),
        }),
      ]);
      const chkJson = await chkRes.json();
      const statsJson = await statsRes.json();
      if (chkJson.success && chkJson.data) {
        setUidCheckRes(chkJson.data);
        setDispatchUid(clean);
      } else {
        setBanner({ type: 'error', text: chkJson.error || chkJson.message || 'UID lookup failed.' });
      }
      if (statsJson.success && statsJson.data) {
        setUidStatsRes(statsJson.data);
      }
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'UID lookup error' });
    } finally {
      setCheckingUid(false);
    }
  };

  const handleManualDispatch = async () => {
    const clean = dispatchUid.trim();
    if (!/^\d{7,15}$/.test(clean)) {
      setBanner({ type: 'error', text: 'Enter a valid Free Fire UID (7–15 digits).' });
      return;
    }
    setDispatching(true);
    setBanner(null);
    try {
      const res = await fetch('/api/admin/likes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'manual_dispatch',
          uid: clean,
          mode: dispatchMode,
          days: dispatchDays,
          amountLkr: Number(dispatchAmountLkr) || 0,
          customerName: dispatchCustomer || 'Admin Direct Dispatch',
        }),
      });
      const data = await res.json();
      if (data.success) {
        setBanner({ type: 'success', text: data.message || 'Likes dispatched successfully!' });
        await loadData(true);
      } else {
        setBanner({ type: 'error', text: data.message || 'Dispatch failed.' });
        await loadData(true);
      }
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Dispatch network error.' });
    } finally {
      setDispatching(false);
    }
  };

  const handleCancelSubscription = async (sub: LikesSubscriptionItem) => {
    const key = sub.id || sub.target_uid;
    if (!window.confirm(`Cancel daily likes subscription for UID ${sub.target_uid}?`)) return;
    setCancellingSubKey(key);
    setBanner(null);
    try {
      const res = await fetch('/api/admin/likes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel_subscription', id: sub.id, uid: sub.target_uid }),
      });
      const data = await res.json();
      if (data.success) {
        setBanner({ type: 'success', text: `Cancelled subscription for UID ${sub.target_uid}.` });
        await loadData(true);
      } else {
        setBanner({ type: 'error', text: data.error || data.message || 'Failed to cancel subscription.' });
      }
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Network error' });
    } finally {
      setCancellingSubKey(null);
    }
  };

  const handleOrderAction = async (orderId: string, action: 'approve_order' | 'reject_order' | 'refund_order') => {
    const confirmMsg =
      action === 'approve_order'
        ? 'Approve payment and dispatch Likes immediately via API?'
        : action === 'refund_order'
        ? 'Refund full LKR amount to this customer\'s Shadow Wallet?'
        : 'Mark this Likes order as rejected?';
    if (!window.confirm(confirmMsg)) return;

    setActingOrderId(orderId);
    setBanner(null);
    try {
      const res = await fetch('/api/admin/likes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, orderId }),
      });
      const data = await res.json();
      if (data.success) {
        setBanner({ type: 'success', text: data.message || `Order ${action.replace('_order', '')} succeeded.` });
      } else {
        setBanner({ type: 'error', text: data.message || 'Action failed.' });
      }
      await loadData(true);
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Network error' });
    } finally {
      setActingOrderId(null);
    }
  };

  const updateDraftPackage = (index: number, patch: Partial<LikePackageConfig>) => {
    if (!draftConfig) return;
    const nextPkgs = draftConfig.packages.map((p, idx) => (idx === index ? { ...p, ...patch } : p));
    setDraftConfig({ ...draftConfig, packages: nextPkgs });
  };

  const filteredOrders = orders.filter((o) => {
    if (statusFilter !== 'all' && o.status !== statusFilter) return false;
    if (!orderSearch.trim()) return true;
    const q = orderSearch.toLowerCase();
    return (
      o.player_uid.toLowerCase().includes(q) ||
      (o.player_nickname || '').toLowerCase().includes(q) ||
      (o.customer_name || '').toLowerCase().includes(q) ||
      (o.customer_email || '').toLowerCase().includes(q) ||
      o.package_name.toLowerCase().includes(q) ||
      o.id.toLowerCase().includes(q)
    );
  });

  const prepaidBalance = Number(providerStatus?.usage?.prepaid_balance ?? 0);
  const ratePer100 = Number(providerStatus?.usage?.rate_per_100 ?? config?.ratePer100Usd ?? 0.032);
  const estRemaining100Packs = ratePer100 > 0 ? Math.floor(prepaidBalance / ratePer100) : 0;
  const lowBalance = providerStatus?.success && prepaidBalance < 1.0;

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-slate-400">
          <Loader2 className="w-8 h-8 animate-spin text-cyan-400" />
          <p className="text-xs font-mono uppercase tracking-wider">Loading Free Fire Likes Engine...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-purple-950/50">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-black text-white tracking-wide uppercase flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center text-cyan-300">
                <ThumbsUp className="w-5 h-5" />
              </span>
              Free Fire Likes Hub
            </h1>
            <span
              className={`px-2.5 py-1 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider border ${
                config?.customerEnabled
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
              }`}
            >
              {config?.customerEnabled ? 'Customer Store: LIVE' : 'Customer Store: COMING SOON'}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1.5">
            Completely isolated from Diamond / Shell orders &amp; revenue. Separate profit tracking, live prepaid USD balance, and instant dispatch.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleToggleStorefront}
            disabled={savingSettings}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider border flex items-center gap-2 transition-all ${
              config?.customerEnabled
                ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-200'
                : 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400/40 text-white shadow-lg shadow-emerald-900/30'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            {config?.customerEnabled ? 'Switch to Coming Soon' : 'Launch Storefront Live'}
          </button>

          <Link
            href="/games/free-fire-likes"
            target="_blank"
            className="px-3.5 py-2.5 rounded-xl bg-[#141229] hover:bg-[#1e1a3a] border border-purple-900/60 text-slate-200 text-xs font-bold flex items-center gap-1.5 transition-all"
          >
            <ExternalLink className="w-3.5 h-3.5 text-cyan-400" /> Preview Page
          </Link>

          <button
            onClick={() => loadData(true)}
            disabled={refreshing}
            className="px-3.5 py-2.5 rounded-xl bg-[#141229] hover:bg-[#1e1a3a] border border-purple-900/60 text-slate-200 text-xs font-bold flex items-center gap-1.5 transition-all"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${refreshing ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          className={`p-4 rounded-xl border flex items-center justify-between gap-3 text-xs font-medium ${
            banner.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/40 text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button onClick={() => setBanner(null)} className="text-slate-400 hover:text-white">
            <XCircle className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Low Balance Warning */}
      {lowBalance && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/40 text-amber-200 text-xs flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
          <div>
            <p className="font-bold">Low Likes API Prepaid Balance (${prepaidBalance.toFixed(3)} USD remaining)</p>
            <p className="text-amber-300/80 mt-0.5">
              Top up your Likes API prepaid balance soon so customer orders are never interrupted.
            </p>
          </div>
        </div>
      )}

      {/* Isolated KPI Strip (Separate from Diamond Sales) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-[#141229] border border-cyan-500/30">
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-cyan-300 flex items-center gap-1.5">
            <DollarSign className="w-3.5 h-3.5" /> Likes Total Sales (Separate)
          </span>
          <h3 className="text-2xl font-black text-white font-mono mt-1.5">
            LKR {metrics.totalSalesLkr.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </h3>
          <p className="text-[11px] text-slate-400 font-mono mt-1">
            Today: <span className="text-cyan-300 font-bold">LKR {metrics.todaySalesLkr.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span> ({metrics.todayCompletedCount} orders)
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-[#141229] border border-emerald-500/30">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-emerald-300 flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5" /> Likes Net Profit
            </span>
            <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-mono font-bold">
              {metrics.marginPercent.toFixed(1)}% margin
            </span>
          </div>
          <h3 className="text-2xl font-black text-emerald-400 font-mono mt-1.5">
            LKR {metrics.netProfitLkr.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </h3>
          <p className="text-[11px] text-slate-400 font-mono mt-1">
            API Cost: ${metrics.totalProviderCostUsd.toFixed(3)} (LKR {metrics.totalProviderCostLkr.toFixed(2)})
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-[#141229] border border-purple-500/30">
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-300 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" /> Live API Prepaid Balance
          </span>
          <h3 className="text-2xl font-black text-white font-mono mt-1.5">
            {providerStatus?.success ? `$${prepaidBalance.toFixed(3)}` : 'Offline'}
          </h3>
          <p className="text-[11px] text-slate-400 font-mono mt-1">
            {providerStatus?.success
              ? `~${estRemaining100Packs.toLocaleString()} × 100-Like packs ($${ratePer100.toFixed(3)}/100)`
              : providerStatus?.error || 'Check FF_LIKES_API_KEY'}
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-[#141229] border border-fuchsia-500/30">
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-fuchsia-300 flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5" /> Likes Delivered &amp; Queue
          </span>
          <h3 className="text-2xl font-black text-white font-mono mt-1.5">
            {metrics.totalLikesDelivered.toLocaleString()}
          </h3>
          <p className="text-[11px] text-slate-400 font-mono mt-1">
            {metrics.completedCount} completed • <span className="text-amber-300">{metrics.pendingCount} pending</span> • {subscriptions.filter((s) => s.is_active).length} active subs
          </p>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-purple-950/50 pb-3">
        {[
          { id: 'overview', label: `Orders & Sales (${orders.length})`, icon: DollarSign },
          { id: 'dispatch', label: 'Quick Send & UID Check', icon: Send },
          { id: 'subscriptions', label: `Subscriptions (${subscriptions.length})`, icon: CalendarClock },
          { id: 'settings', label: 'Pricing & Visibility', icon: Sliders },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-all border ${
                active
                  ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-300 shadow-[0_0_16px_rgba(6,182,212,0.18)]'
                  : 'bg-[#110e24] border-purple-950/50 text-slate-400 hover:text-white hover:border-purple-700/60'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: ORDERS & SEPARATE SALES */}
      {activeTab === 'overview' && (
        <div className="rounded-2xl bg-[#110e24] border border-purple-950/60 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-purple-950/50 flex flex-col sm:flex-row gap-3 justify-between items-stretch sm:items-center">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder="Search by UID, player name, email, or order ID..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500/60"
              />
            </div>

            <div className="flex items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60"
              >
                <option value="all">All Statuses</option>
                <option value="completed">Completed</option>
                <option value="proof_submitted">Bank Proof Submitted</option>
                <option value="pending">Pending</option>
                <option value="failed">Failed</option>
                <option value="refunded">Refunded</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
          </div>

          {filteredOrders.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <ThumbsUp className="w-8 h-8 text-slate-600 mx-auto" />
              <p className="text-sm font-bold text-slate-300">No Free Fire Likes orders yet</p>
              <p className="text-xs text-slate-500">
                Use the &quot;Quick Send &amp; UID Check&quot; tab to send manual orders now, or flip the storefront to Live when ready.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#0b0918] border-b border-purple-950/50 text-[10px] font-mono uppercase text-slate-400">
                    <th className="py-3 px-4">Order</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Player UID</th>
                    <th className="py-3 px-4">Package &amp; Likes</th>
                    <th className="py-3 px-4">Sale / Cost</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-purple-950/40 text-xs">
                  {filteredOrders.map((o) => {
                    const costLkr = Number(o.provider_cost_usd || 0) * (config?.usdToLkrRate || 300);
                    const isActing = actingOrderId === o.id;
                    return (
                      <tr key={o.id} className="hover:bg-[#17132f]/60 transition-colors">
                        <td className="py-3.5 px-4 font-mono">
                          <span className="text-cyan-400 font-bold">#{o.id.slice(0, 6).toUpperCase()}</span>
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            {new Date(o.created_at).toLocaleString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                              timeZone: 'Asia/Colombo',
                            })}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-white">{o.customer_name || 'Customer'}</div>
                          <div className="text-[10px] text-slate-400 font-mono">{o.customer_email || '—'}</div>
                        </td>
                        <td className="py-3.5 px-4 font-mono">
                          <div className="text-cyan-300 font-bold">{o.player_uid}</div>
                          {o.player_nickname && <div className="text-[10px] text-slate-400">{o.player_nickname}</div>}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-white">{o.package_name}</div>
                          <div className="text-[10px] text-slate-400 font-mono">
                            {o.likes_before !== null && o.likes_after !== null
                              ? `${o.likes_before.toLocaleString()} → ${o.likes_after.toLocaleString()} (+${o.likes_given})`
                              : o.likes_given > 0
                              ? `+${o.likes_given} delivered`
                              : `${o.likes_requested.toLocaleString()} target`}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono">
                          <div className="text-emerald-400 font-bold">LKR {Number(o.amount_lkr).toFixed(2)}</div>
                          <div className="text-[10px] text-slate-400 uppercase">
                            {o.payment_method.replace('_', ' ')} • Cost ${Number(o.provider_cost_usd || 0).toFixed(3)} (~LKR {costLkr.toFixed(1)})
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-mono font-bold uppercase border ${
                              o.status === 'completed'
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                : o.status === 'proof_submitted' || o.status === 'pending'
                                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                                : o.status === 'refunded'
                                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                                : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                            }`}
                          >
                            {o.status.replace('_', ' ')}
                          </span>
                          {o.error_message && (
                            <div className="text-[10px] text-rose-300/90 mt-1 max-w-[200px] truncate" title={o.error_message}>
                              {o.error_message}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {o.receipt_url && (
                              <button
                                onClick={() => setReceiptModalUrl(o.receipt_url)}
                                className="px-2.5 py-1.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/40 text-purple-200 text-[10px] font-bold flex items-center gap-1"
                              >
                                <Eye className="w-3 h-3" /> Slip
                              </button>
                            )}

                            {(o.status === 'pending' || o.status === 'proof_submitted' || o.status === 'failed') && (
                              <button
                                disabled={isActing}
                                onClick={() => handleOrderAction(o.id, 'approve_order')}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/50 text-emerald-300 text-[10px] font-bold disabled:opacity-50"
                              >
                                {isActing ? '...' : 'Approve & Send'}
                              </button>
                            )}

                            {(o.status === 'pending' || o.status === 'proof_submitted') && (
                              <button
                                disabled={isActing}
                                onClick={() => handleOrderAction(o.id, 'reject_order')}
                                className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-[10px] font-bold disabled:opacity-50"
                              >
                                Reject
                              </button>
                            )}

                            {o.status !== 'refunded' && o.user_id && Number(o.amount_lkr) > 0 && o.payment_method !== 'admin_manual' && (
                              <button
                                disabled={isActing}
                                onClick={() => handleOrderAction(o.id, 'refund_order')}
                                className="px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-300 text-[10px] font-bold flex items-center gap-1 disabled:opacity-50"
                              >
                                <RotateCcw className="w-3 h-3" /> Refund
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: QUICK SEND & UID CHECKER */}
      {activeTab === 'dispatch' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Free UID Eligibility & 30-Day History Checker */}
          <div className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-5">
            <div>
              <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                <Search className="w-4 h-4 text-cyan-400" /> Free Player UID Checker &amp; 30-Day Stats
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Checks nickname, current likes, 24h cap eligibility, and 30-day delivery history. Uses <span className="text-emerald-400 font-bold">$0.00</span> balance.
              </p>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                value={lookupUid}
                onChange={(e) => setLookupUid(e.target.value.replace(/\D/g, ''))}
                placeholder="Enter Free Fire UID (e.g. 2010539604)"
                className="flex-1 px-4 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-sm font-mono text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500/60"
              />
              <button
                onClick={handleCheckUid}
                disabled={checkingUid}
                className="px-5 py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold uppercase tracking-wider flex items-center gap-2 transition-all disabled:opacity-50"
              >
                {checkingUid ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                Check UID
              </button>
            </div>

            {uidCheckRes && (
              <div className="p-4 rounded-xl bg-[#080711] border border-cyan-500/35 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-mono text-slate-400">UID: {uidCheckRes.uid}</p>
                    <p className="text-base font-black text-white">{uidCheckRes.name || 'Unknown Player'}</p>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-full text-[10px] font-mono font-bold uppercase border ${
                      uidCheckRes.eligible_now
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                    }`}
                  >
                    {uidCheckRes.eligible_now ? 'Eligible Now' : `Cooldown (${uidCheckRes.hours_until_eligible}h)`}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-white/[0.06] text-xs font-mono">
                  <div className="p-2.5 rounded-lg bg-[#110e24]">
                    <span className="text-[10px] text-slate-500 block">Current Likes</span>
                    <span className="text-white font-bold">{uidCheckRes.current_likes.toLocaleString()}</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#110e24]">
                    <span className="text-[10px] text-slate-500 block">Last 24h</span>
                    <span className="text-cyan-300 font-bold">{uidCheckRes.likes_delivered_last_24h}</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#110e24]">
                    <span className="text-[10px] text-slate-500 block">Remaining Cap</span>
                    <span className="text-emerald-400 font-bold">{uidCheckRes.remaining_likes_capacity}</span>
                  </div>
                </div>
              </div>
            )}

            {uidStatsRes && (
              <div className="p-4 rounded-xl bg-[#080711] border border-purple-950/60 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-300">Last {uidStatsRes.days} Days History</span>
                  <span className="font-mono text-cyan-300 font-bold">
                    {uidStatsRes.total_likes.toLocaleString()} Total Likes
                  </span>
                </div>
                {uidStatsRes.daily.length === 0 ? (
                  <p className="text-xs text-slate-500 font-mono">No API likes recorded for this UID in the last 30 days.</p>
                ) : (
                  <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                    {uidStatsRes.daily.map((row) => (
                      <div
                        key={row.date}
                        className="flex items-center justify-between text-[11px] font-mono px-3 py-1.5 rounded-lg bg-[#110e24]"
                      >
                        <span className="text-slate-300">{row.date}</span>
                        <span className="text-emerald-400 font-bold">+{row.likes} likes</span>
                        <span className="text-slate-500">{row.requests} req</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Admin Manual Dispatch */}
          <div className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-5">
            <div>
              <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                <Send className="w-4 h-4 text-emerald-400" /> Admin Direct Likes Dispatch
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Send 100 Likes, 200 Likes, or start a Daily Subscription directly. Logged separately in Likes Sales.
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-[11px] font-mono uppercase text-slate-400 block mb-1.5">Player UID</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={dispatchUid}
                  onChange={(e) => setDispatchUid(e.target.value.replace(/\D/g, ''))}
                  placeholder="7–15 digit Free Fire UID"
                  className="w-full px-4 py-3 rounded-xl bg-[#080711] border border-purple-950/70 text-sm font-mono text-white focus:outline-none focus:border-emerald-500/60"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { id: 'like_100', label: '100 Likes Instant', cost: '$0.032', defLkr: '35' },
                  { id: 'like_200', label: '200 Likes Instant', cost: '$0.064', defLkr: '60' },
                  { id: 'sub_100', label: '100 / Day Sub', cost: '$0.032/d', defLkr: '190' },
                  { id: 'sub_200', label: '200 / Day Sub', cost: '$0.064/d', defLkr: '350' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setDispatchMode(opt.id as LikeOrderType);
                      setDispatchAmountLkr(opt.defLkr);
                    }}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      dispatchMode === opt.id
                        ? 'bg-emerald-500/15 border-emerald-500/50 text-white'
                        : 'bg-[#080711] border-purple-950/60 text-slate-400 hover:border-purple-700'
                    }`}
                  >
                    <div className="text-xs font-bold">{opt.label}</div>
                    <div className="text-[10px] font-mono text-emerald-400 mt-0.5">API Cost: {opt.cost}</div>
                  </button>
                ))}
              </div>

              {(dispatchMode === 'sub_100' || dispatchMode === 'sub_200') && (
                <div>
                  <label className="text-[11px] font-mono uppercase text-slate-400 block mb-1.5">
                    Subscription Duration (Days, 1–90)
                  </label>
                  <div className="flex gap-2">
                    {[7, 15, 30].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDispatchDays(d)}
                        className={`px-3 py-2 rounded-lg text-xs font-mono font-bold border ${
                          dispatchDays === d
                            ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300'
                            : 'bg-[#080711] border-purple-950/60 text-slate-400'
                        }`}
                      >
                        {d}d
                      </button>
                    ))}
                    <input
                      type="number"
                      min={1}
                      max={90}
                      value={dispatchDays}
                      onChange={(e) => setDispatchDays(Math.max(1, Math.min(90, Number(e.target.value) || 1)))}
                      className="w-24 px-3 py-2 rounded-lg bg-[#080711] border border-purple-950/70 text-xs font-mono text-white"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-mono uppercase text-slate-400 block mb-1.5">
                    Sale Amount Collected (LKR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={dispatchAmountLkr}
                    onChange={(e) => setDispatchAmountLkr(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-sm font-mono text-white"
                  />
                  <span className="text-[10px] text-slate-500">Set 0 for free/internal tests</span>
                </div>
                <div>
                  <label className="text-[11px] font-mono uppercase text-slate-400 block mb-1.5">
                    Customer Label
                  </label>
                  <input
                    type="text"
                    value={dispatchCustomer}
                    onChange={(e) => setDispatchCustomer(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-sm text-white"
                  />
                </div>
              </div>

              <button
                onClick={handleManualDispatch}
                disabled={dispatching}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-900/30 transition-all disabled:opacity-50"
              >
                {dispatching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                {dispatching ? 'Dispatching via Likes API...' : 'Send Likes Now'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: ACTIVE SUBSCRIPTIONS */}
      {activeTab === 'subscriptions' && (
        <div className="rounded-2xl bg-[#110e24] border border-purple-950/60 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-purple-950/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-cyan-400" /> Live Daily Likes Subscriptions
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Auto-delivered daily at 03:30 IST (04:00 BD). Extending the same UID adds days automatically.
              </p>
            </div>
          </div>

          {subscriptions.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <Clock className="w-8 h-8 text-slate-600 mx-auto" />
              <p className="text-sm font-bold text-slate-300">No active Likes subscriptions</p>
              <p className="text-xs text-slate-500">Subscriptions created via Admin or Customer storefront will appear here live.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#0b0918] border-b border-purple-950/50 text-[10px] font-mono uppercase text-slate-400">
                    <th className="py-3 px-4">Target UID</th>
                    <th className="py-3 px-4">Daily Tier</th>
                    <th className="py-3 px-4">Progress</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Next Run</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-purple-950/40 text-xs">
                  {subscriptions.map((sub) => {
                    const key = sub.id || sub.target_uid;
                    return (
                      <tr key={key} className="hover:bg-[#17132f]/60">
                        <td className="py-3.5 px-4 font-mono font-bold text-cyan-300">{sub.target_uid}</td>
                        <td className="py-3.5 px-4 font-bold text-white">{sub.likes_per_day} Likes / Day</td>
                        <td className="py-3.5 px-4 font-mono text-slate-300">
                          {sub.days_sent} / {sub.total_days} days ({sub.days_remaining} left)
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-mono font-bold uppercase border ${
                              sub.is_active
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                : 'bg-slate-700/30 border-slate-600/40 text-slate-400'
                            }`}
                          >
                            {sub.status_label || (sub.is_active ? 'Active' : 'Inactive')}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-slate-400 text-[11px]">
                          {sub.next_send_at || sub.schedule || '03:30 IST'}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          {sub.is_active && (
                            <button
                              disabled={cancellingSubKey === key}
                              onClick={() => handleCancelSubscription(sub)}
                              className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-[10px] font-bold inline-flex items-center gap-1 disabled:opacity-50"
                            >
                              <Trash2 className="w-3 h-3" />
                              {cancellingSubKey === key ? 'Cancelling...' : 'Cancel'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: PRICING & VISIBILITY SETTINGS */}
      {activeTab === 'settings' && draftConfig && (
        <div className="space-y-6">
          <div className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-purple-950/50">
              <div>
                <h2 className="text-sm font-black text-white uppercase tracking-wider">Storefront Mode &amp; Currency Rate</h2>
                <p className="text-xs text-slate-400 mt-1">
                  Keep customer storefront in Coming Soon mode until you are ready to launch.
                </p>
              </div>
              <button
                onClick={handleSaveSettings}
                disabled={savingSettings}
                className="px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-lg shadow-cyan-900/30 disabled:opacity-50"
              >
                {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Save Changes
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-[#080711] border border-purple-950/60 flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-white">Customer Storefront</p>
                  <p className="text-[11px] text-slate-400">
                    {draftConfig.customerEnabled ? 'Customers can buy Likes' : 'Shows Coming Soon page'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDraftConfig({ ...draftConfig, customerEnabled: !draftConfig.customerEnabled })}
                  className={`px-3.5 py-2 rounded-lg text-xs font-mono font-bold border transition-all ${
                    draftConfig.customerEnabled
                      ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                      : 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                  }`}
                >
                  {draftConfig.customerEnabled ? 'LIVE' : 'COMING SOON'}
                </button>
              </div>

              <div className="p-4 rounded-xl bg-[#080711] border border-purple-950/60">
                <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1">
                  USD → LKR Exchange Rate (Profit Math)
                </label>
                <input
                  type="number"
                  min={100}
                  step="1"
                  value={draftConfig.usdToLkrRate}
                  onChange={(e) => setDraftConfig({ ...draftConfig, usdToLkrRate: Number(e.target.value) || 300 })}
                  className="w-full px-3 py-2 rounded-lg bg-[#110e24] border border-purple-950/70 text-sm font-mono text-white"
                />
              </div>

              <div className="p-4 rounded-xl bg-[#080711] border border-purple-950/60">
                <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1">
                  Coming Soon Headline
                </label>
                <input
                  type="text"
                  value={draftConfig.comingSoonTitle}
                  onChange={(e) => setDraftConfig({ ...draftConfig, comingSoonTitle: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-[#110e24] border border-purple-950/70 text-xs text-white"
                />
              </div>
            </div>

            <div>
              <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1.5">
                Coming Soon Customer Message
              </label>
              <textarea
                rows={2}
                value={draftConfig.comingSoonMessage}
                onChange={(e) => setDraftConfig({ ...draftConfig, comingSoonMessage: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-white"
              />
            </div>
          </div>

          {/* Package Pricing Table */}
          <div className="rounded-2xl bg-[#110e24] border border-purple-950/60 overflow-hidden">
            <div className="p-5 border-b border-purple-950/50">
              <h3 className="text-sm font-black text-white uppercase tracking-wider">
                Likes Package Pricing (Normal / Silver / Gold LKR)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Provider cost calculated at ${ratePer100.toFixed(3)} / 100 likes × LKR {draftConfig.usdToLkrRate}.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#0b0918] border-b border-purple-950/50 text-[10px] font-mono uppercase text-slate-400">
                    <th className="py-3 px-4">Package</th>
                    <th className="py-3 px-4">API Cost</th>
                    <th className="py-3 px-4">Normal (LKR)</th>
                    <th className="py-3 px-4">Silver (LKR)</th>
                    <th className="py-3 px-4">Gold (LKR)</th>
                    <th className="py-3 px-4">Normal Profit</th>
                    <th className="py-3 px-4 text-right">Active</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-purple-950/40 text-xs">
                  {draftConfig.packages.map((pkg, idx) => {
                    const units = (pkg.likesPerDelivery === 200 ? 2 : 1) * Math.max(1, pkg.days);
                    const costUsd = units * ratePer100;
                    const costLkr = costUsd * draftConfig.usdToLkrRate;
                    const estProfit = pkg.normalPrice - costLkr;
                    return (
                      <tr key={pkg.key} className="hover:bg-[#17132f]/50">
                        <td className="py-3 px-4">
                          <div className="font-bold text-white">{pkg.name}</div>
                          <div className="text-[10px] text-slate-400">{pkg.subtitle}</div>
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-300">
                          <div>${costUsd.toFixed(3)}</div>
                          <div className="text-[10px] text-slate-500">LKR {costLkr.toFixed(1)}</div>
                        </td>
                        <td className="py-3 px-4">
                          <input
                            type="number"
                            min={1}
                            value={pkg.normalPrice}
                            onChange={(e) => updateDraftPackage(idx, { normalPrice: Number(e.target.value) || 1 })}
                            className="w-24 px-2.5 py-1.5 rounded-lg bg-[#080711] border border-purple-950/70 font-mono text-white"
                          />
                        </td>
                        <td className="py-3 px-4">
                          <input
                            type="number"
                            min={1}
                            value={pkg.silverPrice}
                            onChange={(e) => updateDraftPackage(idx, { silverPrice: Number(e.target.value) || 1 })}
                            className="w-24 px-2.5 py-1.5 rounded-lg bg-[#080711] border border-purple-950/70 font-mono text-cyan-300"
                          />
                        </td>
                        <td className="py-3 px-4">
                          <input
                            type="number"
                            min={1}
                            value={pkg.goldPrice}
                            onChange={(e) => updateDraftPackage(idx, { goldPrice: Number(e.target.value) || 1 })}
                            className="w-24 px-2.5 py-1.5 rounded-lg bg-[#080711] border border-purple-950/70 font-mono text-amber-300"
                          />
                        </td>
                        <td className="py-3 px-4 font-mono">
                          <span className={estProfit > 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                            +LKR {estProfit.toFixed(1)}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => updateDraftPackage(idx, { isActive: !pkg.isActive })}
                            className={`px-3 py-1 rounded-lg text-[10px] font-mono font-bold border ${
                              pkg.isActive
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                : 'bg-slate-800 border-slate-700 text-slate-400'
                            }`}
                          >
                            {pkg.isActive ? 'ON' : 'OFF'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Bank Slip Preview Modal */}
      {receiptModalUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setReceiptModalUrl(null)}
        >
          <div
            className="bg-[#110e24] border border-purple-900/60 rounded-2xl max-w-lg w-full p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-white">Bank Transfer Receipt</span>
              <button onClick={() => setReceiptModalUrl(null)} className="text-slate-400 hover:text-white">
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <img
              src={receiptModalUrl}
              alt="Bank transfer receipt"
              className="w-full max-h-[70vh] object-contain rounded-xl bg-black"
            />
          </div>
        </div>
      )}
    </div>
  );
}
