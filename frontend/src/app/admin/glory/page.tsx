'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Trophy,
  RefreshCw,
  DollarSign,
  TrendingUp,
  Power,
  ExternalLink,
  Loader2,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Play,
  Square,
  RotateCw,
  Trash2,
  Activity,
  Sliders,
  Save,
  Bell,
  Eye,
  RotateCcw,
  KeyRound,
} from 'lucide-react';
import type {
  FFGloryConfig,
  GloryOrderRecord,
  GloryPackageConfig,
  GloryRegionConfig,
} from '@/lib/ffGloryStore';
import type { GloryAccountMe, GloryGroupItem } from '@/lib/ffGloryService';

interface AdminSafeGloryConfig extends FFGloryConfig {
  hasApiKey?: boolean;
  hasMasterKey?: boolean;
  apiKeyPreview?: string;
  masterKeyPreview?: string;
}

interface GloryMetrics {
  totalOrders: number;
  runningCount: number;
  completedCount: number;
  pendingCount: number;
  totalGloryFarmed: number;
  totalSalesLkr: number;
  totalCostUsd: number;
  totalCostLkr: number;
  netProfitLkr: number;
  marginPercent: number;
}

export default function AdminFFGloryPage() {
  const [activeTab, setActiveTab] = useState<'orders' | 'live' | 'telemetry' | 'settings'>('orders');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [polling, setPolling] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [config, setConfig] = useState<AdminSafeGloryConfig | null>(null);
  const [draftConfig, setDraftConfig] = useState<AdminSafeGloryConfig | null>(null);
  const [accountMe, setAccountMe] = useState<GloryAccountMe | null>(null);
  const [liveGroups, setLiveGroups] = useState<GloryGroupItem[]>([]);
  const [liveGroupsError, setLiveGroupsError] = useState<string | null>(null);
  const [orders, setOrders] = useState<GloryOrderRecord[]>([]);
  const [metrics, setMetrics] = useState<GloryMetrics>({
    totalOrders: 0,
    runningCount: 0,
    completedCount: 0,
    pendingCount: 0,
    totalGloryFarmed: 0,
    totalSalesLkr: 0,
    totalCostUsd: 0,
    totalCostLkr: 0,
    netProfitLkr: 0,
    marginPercent: 0,
  });

  // Manual Launch Form
  const [launchClanId, setLaunchClanId] = useState('');
  const [launchRegion, setLaunchRegion] = useState('sg');
  const [launchTargetGlory, setLaunchTargetGlory] = useState('25000');
  const [launchAmountLkr, setLaunchAmountLkr] = useState('1450');
  const [launchCustomer, setLaunchCustomer] = useState('Admin Direct Sale');
  const [launching, setLaunching] = useState(false);

  // Telemetry state
  const [notifications, setNotifications] = useState<any[]>([]);
  const [pricingJson, setPricingJson] = useState<any>(null);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [loadingTelemetry, setLoadingTelemetry] = useState(false);

  // Settings / Action state
  const [actingId, setActingId] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [slipModalUrl, setSlipModalUrl] = useState<string | null>(null);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const res = await fetch('/api/admin/glory', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setBanner({ type: 'error', text: data.message || 'Failed to load FF Glory hub.' });
      } else {
        setConfig(data.config);
        setDraftConfig(data.config);
        setAccountMe(data.accountMe);
        setLiveGroups(Array.isArray(data.liveGroups) ? data.liveGroups : []);
        setLiveGroupsError(data.liveGroupsError || null);
        setOrders(Array.isArray(data.orders) ? data.orders : []);
        if (data.metrics) setMetrics(data.metrics);
      }
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Network error' });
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
    try {
      const res = await fetch('/api/admin/glory', {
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
            ? 'Free Fire Guild Glory storefront is now LIVE!'
            : 'Free Fire Guild Glory storefront switched back to COMING SOON.',
        });
      } else {
        setBanner({ type: 'error', text: data.message || 'Could not update visibility.' });
      }
    } finally {
      setSavingSettings(false);
    }
  };

  const handlePollAll = async () => {
    setPolling(true);
    setBanner(null);
    try {
      const res = await fetch('/api/admin/glory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'poll_all' }),
      });
      const data = await res.json();
      setBanner({ type: data.success ? 'success' : 'error', text: data.message || 'Poll finished.' });
      await loadData(true);
    } finally {
      setPolling(false);
    }
  };

  const handleManualLaunch = async (e: React.FormEvent) => {
    e.preventDefault();
    setLaunching(true);
    setBanner(null);
    try {
      const res = await fetch('/api/admin/glory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'manual_launch',
          clanId: launchClanId.trim(),
          region: launchRegion,
          targetGlory: Number(launchTargetGlory) || 0,
          amountLkr: Number(launchAmountLkr) || 0,
          customerName: launchCustomer,
        }),
      });
      const data = await res.json();
      setBanner({ type: data.success ? 'success' : 'error', text: data.message || 'Launch completed' });
      if (data.success) setLaunchClanId('');
      await loadData(true);
    } finally {
      setLaunching(false);
    }
  };

  const handleGroupAction = async (
    groupId: string,
    groupAction: 'get-glory' | 'stop' | 'restart' | 'delete',
    orderId?: string
  ) => {
    if (groupAction === 'delete' && !window.confirm(`Permanently delete group ${groupId}? Stop it first if you only want to pause.`)) {
      return;
    }
    setActingId(orderId || groupId);
    setBanner(null);
    try {
      const res = await fetch('/api/admin/glory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'group_action', groupId, groupAction, orderId }),
      });
      const data = await res.json();
      setBanner({ type: data.success ? 'success' : 'error', text: data.message || 'Action done' });
      await loadData(true);
    } finally {
      setActingId(null);
    }
  };

  const handleOrderAction = async (orderId: string, action: 'approve_order' | 'reject_order' | 'refund_order') => {
    const prompts: Record<string, string> = {
      approve_order: 'Approve bank payment and launch FFGlory bot group now?',
      reject_order: 'Reject this Glory order?',
      refund_order: 'Stop bot group (if running) and refund full LKR amount to customer Shadow Wallet?',
    };
    if (!window.confirm(prompts[action])) return;
    setActingId(orderId);
    try {
      const res = await fetch('/api/admin/glory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, orderId }),
      });
      const data = await res.json();
      setBanner({ type: data.success ? 'success' : 'error', text: data.message || 'Updated' });
      await loadData(true);
    } finally {
      setActingId(null);
    }
  };

  const handleFetchTelemetry = async (kind: 'fetch_notifications' | 'fetch_pricing' | 'fetch_transactions') => {
    setLoadingTelemetry(true);
    setBanner(null);
    try {
      const res = await fetch('/api/admin/glory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: kind }),
      });
      const data = await res.json();
      if (!data.success) {
        setBanner({ type: 'error', text: data.error || data.message || 'Failed to fetch from FFGlory.' });
      } else {
        if (kind === 'fetch_notifications') setNotifications(data.notifications || []);
        if (kind === 'fetch_pricing') setPricingJson(data.data);
        if (kind === 'fetch_transactions') setTransactions(data.transactions || []);
        setBanner({ type: 'success', text: 'Synced live data from FFGlory API.' });
      }
    } finally {
      setLoadingTelemetry(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!draftConfig) return;
    setSavingSettings(true);
    setBanner(null);
    try {
      const res = await fetch('/api/admin/glory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_config',
          customerEnabled: draftConfig.customerEnabled,
          comingSoonTitle: draftConfig.comingSoonTitle,
          comingSoonMessage: draftConfig.comingSoonMessage,
          apiBaseUrl: draftConfig.apiBaseUrl,
          apiKey: draftConfig.apiKey || undefined,
          masterKey: draftConfig.masterKey || undefined,
          usdToLkrRate: draftConfig.usdToLkrRate,
          basicCreditCostUsd: draftConfig.basicCreditCostUsd,
          premiumCreditCostUsd: draftConfig.premiumCreditCostUsd,
          paymentMethods: draftConfig.paymentMethods,
          disclaimerText: draftConfig.disclaimerText,
          regions: draftConfig.regions,
          packages: draftConfig.packages,
        }),
      });
      const data = await res.json();
      if (data.success && data.config) {
        setConfig(data.config);
        setDraftConfig(data.config);
        setBanner({ type: 'success', text: 'FFGlory API credentials, regions & pricing saved!' });
        await loadData(true);
      } else {
        setBanner({ type: 'error', text: data.message || 'Save failed.' });
      }
    } finally {
      setSavingSettings(false);
    }
  };

  const updateRegion = (idx: number, patch: Partial<GloryRegionConfig>) => {
    if (!draftConfig) return;
    setDraftConfig({
      ...draftConfig,
      regions: draftConfig.regions.map((r, i) => (i === idx ? { ...r, ...patch } : r)),
    });
  };

  const updatePackage = (idx: number, patch: Partial<GloryPackageConfig>) => {
    if (!draftConfig) return;
    setDraftConfig({
      ...draftConfig,
      packages: draftConfig.packages.map((p, i) => (i === idx ? { ...p, ...patch } : p)),
    });
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-amber-400" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-purple-950/50">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-black text-white uppercase tracking-wide flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-300">
                <Trophy className="w-5 h-5" />
              </span>
              FFGlory Pro Hub
            </h1>
            <span
              className={`px-2.5 py-1 rounded-full text-[10px] font-mono font-bold uppercase border ${
                config?.customerEnabled
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
              }`}
            >
              {config?.customerEnabled ? 'Customer Store: LIVE' : 'Customer Store: COMING SOON'}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1.5">
            Automated Free Fire Guild Glory bot groups via ffglory.pro — 5-minute Vercel Cron auto-monitor &amp; auto-stop. Isolated from Diamonds &amp; Likes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleToggleStorefront}
            disabled={savingSettings}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider border flex items-center gap-2 ${
              config?.customerEnabled
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                : 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400/40 text-white'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            {config?.customerEnabled ? 'Switch to Coming Soon' : 'Launch Storefront Live'}
          </button>

          <button
            onClick={handlePollAll}
            disabled={polling}
            className="px-3.5 py-2.5 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/45 text-cyan-200 text-xs font-bold flex items-center gap-1.5"
          >
            <Activity className={`w-3.5 h-3.5 ${polling ? 'animate-spin' : ''}`} />
            {polling ? 'Polling...' : 'Poll Live Glory Now'}
          </button>

          <Link
            href="/games/free-fire-glory"
            target="_blank"
            className="px-3.5 py-2.5 rounded-xl bg-[#141229] border border-purple-900/60 text-slate-200 text-xs font-bold flex items-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5 text-amber-400" /> Preview Page
          </Link>

          <button
            onClick={() => loadData(true)}
            disabled={refreshing}
            className="px-3.5 py-2.5 rounded-xl bg-[#141229] border border-purple-900/60 text-slate-200 text-xs font-bold flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${refreshing ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`p-4 rounded-xl border flex items-center justify-between gap-3 text-xs font-medium ${
            banner.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/40 text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
            <span>{banner.text}</span>
          </div>
          <button onClick={() => setBanner(null)} className="text-slate-400 hover:text-white">
            <XCircle className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Cloudflare or Missing Key Alert */}
      {accountMe && !accountMe.success && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/40 text-amber-200 text-xs flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">FFGlory API Connection Notice</p>
            <p className="text-amber-200/85 mt-0.5">{accountMe.error}</p>
          </div>
        </div>
      )}

      {/* Isolated KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-[#141229] border border-amber-500/30">
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-amber-300 flex items-center gap-1.5">
            <DollarSign className="w-3.5 h-3.5" /> Glory Total Sales
          </span>
          <h3 className="text-2xl font-black text-white font-mono mt-1.5">
            LKR {metrics.totalSalesLkr.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </h3>
          <p className="text-[11px] text-slate-400 font-mono mt-1">
            {metrics.runningCount} running • {metrics.completedCount} completed • {metrics.pendingCount} pending
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-[#141229] border border-emerald-500/30">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-emerald-300 flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5" /> Glory Net Profit
            </span>
            <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-mono font-bold">
              {metrics.marginPercent.toFixed(1)}%
            </span>
          </div>
          <h3 className="text-2xl font-black text-emerald-400 font-mono mt-1.5">
            LKR {metrics.netProfitLkr.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </h3>
          <p className="text-[11px] text-slate-400 font-mono mt-1">
            Credits Cost: ${metrics.totalCostUsd.toFixed(2)} (LKR {metrics.totalCostLkr.toFixed(0)})
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-[#141229] border border-cyan-500/30">
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-cyan-300 flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5" /> Live FFGlory Credits
          </span>
          <h3 className="text-2xl font-black text-white font-mono mt-1.5">
            {accountMe?.success ? `${accountMe.basic_credits} Basic / ${accountMe.premium_credits} Prem` : 'Not Connected'}
          </h3>
          <p className="text-[11px] text-slate-400 font-mono mt-1">
            {accountMe?.success ? `User: ${accountMe.username}` : 'Enter API keys in Settings tab'}
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-[#141229] border border-purple-500/30">
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-300 flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5" /> Live Containers &amp; Glory
          </span>
          <h3 className="text-2xl font-black text-white font-mono mt-1.5">
            {liveGroups.length} Group{liveGroups.length === 1 ? '' : 's'}
          </h3>
          <p className="text-[11px] text-slate-400 font-mono mt-1">
            {metrics.totalGloryFarmed.toLocaleString()} total glory tracked
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-purple-950/50 pb-3">
        {[
          { id: 'orders', label: `Orders (${orders.length})`, icon: DollarSign },
          { id: 'live', label: `Live Groups & Quick Launch (${liveGroups.length})`, icon: Play },
          { id: 'telemetry', label: 'Notifications & Pricing Sync', icon: Bell },
          { id: 'settings', label: 'API Keys, Regions & Pricing', icon: Sliders },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 border transition-all ${
                active
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                  : 'bg-[#110e24] border-purple-950/50 text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: ORDERS */}
      {activeTab === 'orders' && (
        <div className="rounded-2xl bg-[#110e24] border border-purple-950/60 overflow-hidden">
          {orders.length === 0 ? (
            <div className="p-12 text-center text-xs text-slate-400">
              No Guild Glory orders yet. Use &quot;Live Groups &amp; Quick Launch&quot; to test a Guild ID first.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#0b0918] border-b border-purple-950/50 text-[10px] font-mono uppercase text-slate-400">
                    <th className="py-3 px-4">Order</th>
                    <th className="py-3 px-4">Guild / Region</th>
                    <th className="py-3 px-4">Progress</th>
                    <th className="py-3 px-4">Sale / Payment</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-purple-950/40">
                  {orders.map((o) => {
                    const pct =
                      o.target_glory > 0
                        ? Math.min(100, Math.round((Number(o.current_glory || 0) / o.target_glory) * 100))
                        : 0;
                    return (
                      <tr key={o.id} className="hover:bg-[#17132f]/60">
                        <td className="py-3.5 px-4 font-mono">
                          <div className="text-amber-300 font-bold">#{o.id.slice(0, 6).toUpperCase()}</div>
                          <div className="text-[10px] text-slate-400">{o.customer_name}</div>
                        </td>
                        <td className="py-3.5 px-4 font-mono">
                          <div className="text-white font-bold">
                            {o.clan_id} <span className="text-amber-300 uppercase">({o.region})</span>
                          </div>
                          {o.ffglory_group_id && (
                            <div className="text-[10px] text-cyan-400">Group: {o.ffglory_group_id}</div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 min-w-[180px]">
                          <div className="text-[11px] font-mono text-white">
                            {Number(o.current_glory || 0).toLocaleString()} / {o.target_glory > 0 ? o.target_glory.toLocaleString() : 'Unlimited'}
                          </div>
                          {o.target_glory > 0 && (
                            <div className="w-full h-1.5 rounded-full bg-slate-900 overflow-hidden mt-1">
                              <div className="h-full bg-emerald-400" style={{ width: `${pct}%` }} />
                            </div>
                          )}
                          {o.uptime && <div className="text-[10px] text-slate-500 mt-0.5">Uptime: {o.uptime}</div>}
                        </td>
                        <td className="py-3.5 px-4 font-mono">
                          <div className="text-emerald-400 font-bold">LKR {o.amount_lkr.toLocaleString()}</div>
                          <div className="text-[10px] text-slate-400 uppercase">{o.payment_method.replace('_', ' ')}</div>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-mono font-bold uppercase bg-purple-500/15 border border-purple-500/40 text-purple-200">
                            {o.status.replace('_', ' ')}
                          </span>
                          {o.error_message && (
                            <div className="text-[10px] text-rose-300 mt-1 max-w-[200px] truncate" title={o.error_message}>
                              {o.error_message}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {o.receipt_url && (
                              <button
                                onClick={() => setSlipModalUrl(o.receipt_url)}
                                className="px-2 py-1.5 rounded-lg bg-purple-500/15 border border-purple-500/40 text-purple-200 text-[10px] font-bold flex items-center gap-1"
                              >
                                <Eye className="w-3 h-3" /> Slip
                              </button>
                            )}
                            {(o.status === 'pending' || o.status === 'proof_submitted' || o.status === 'failed') && (
                              <button
                                disabled={actingId === o.id}
                                onClick={() => handleOrderAction(o.id, 'approve_order')}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-600/25 border border-emerald-500/50 text-emerald-300 text-[10px] font-bold"
                              >
                                Approve &amp; Launch
                              </button>
                            )}
                            {o.status === 'running' && o.ffglory_group_id && (
                              <>
                                <button
                                  disabled={actingId === o.id}
                                  onClick={() => handleGroupAction(o.ffglory_group_id!, 'get-glory', o.id)}
                                  className="px-2 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-[10px] font-bold"
                                >
                                  Get Glory
                                </button>
                                <button
                                  disabled={actingId === o.id}
                                  onClick={() => handleGroupAction(o.ffglory_group_id!, 'stop', o.id)}
                                  className="px-2 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-300 text-[10px] font-bold"
                                >
                                  Stop
                                </button>
                              </>
                            )}
                            {o.status !== 'refunded' && o.user_id && o.amount_lkr > 0 && o.payment_method !== 'admin_manual' && (
                              <button
                                disabled={actingId === o.id}
                                onClick={() => handleOrderAction(o.id, 'refund_order')}
                                className="px-2 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-bold flex items-center gap-1"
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

      {/* TAB 2: LIVE GROUPS & QUICK LAUNCH */}
      {activeTab === 'live' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Quick Launch Form */}
          <form
            onSubmit={handleManualLaunch}
            className="lg:col-span-5 p-6 rounded-2xl bg-[#110e24] border border-amber-500/35 space-y-4 h-fit"
          >
            <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
              <Play className="w-4 h-4 text-amber-400" /> Quick Launch Glory Bot Group
            </h2>
            <p className="text-xs text-slate-400">
              Directly calls <code className="text-cyan-300">POST /api/client/auto-clan-group</code> (deducts 1 credit from your FFGlory balance).
            </p>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Guild / Clan ID *</label>
                <input
                  required
                  value={launchClanId}
                  onChange={(e) => setLaunchClanId(e.target.value.replace(/\D/g, ''))}
                  placeholder="e.g. 3012456789"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 font-mono text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Region *</label>
                  <select
                    value={launchRegion}
                    onChange={(e) => setLaunchRegion(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-white"
                  >
                    {(config?.regions || []).map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.label} ({r.tier})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Auto-Stop Target</label>
                  <input
                    type="number"
                    min={0}
                    value={launchTargetGlory}
                    onChange={(e) => setLaunchTargetGlory(e.target.value)}
                    placeholder="0 = manual stop"
                    className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 font-mono text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Sale Amount (LKR)</label>
                  <input
                    type="number"
                    min={0}
                    value={launchAmountLkr}
                    onChange={(e) => setLaunchAmountLkr(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 font-mono text-emerald-300"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Customer Label</label>
                  <input
                    value={launchCustomer}
                    onChange={(e) => setLaunchCustomer(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-white"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={launching}
              className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {launching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              Launch Glory Group
            </button>
          </form>

          {/* Live Containers from GET /api/client/my-groups */}
          <div className="lg:col-span-7 p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-4">
            <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
              <Activity className="w-4 h-4 text-cyan-400" /> Live Groups on FFGlory Account ({liveGroups.length})
            </h2>
            {liveGroupsError && <p className="text-xs text-rose-300">{liveGroupsError}</p>}

            {liveGroups.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">No active bot groups returned by FFGlory.</p>
            ) : (
              <div className="space-y-3">
                {liveGroups.map((g) => (
                  <div
                    key={g.group_id}
                    className="p-4 rounded-xl bg-[#080711] border border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="text-xs font-mono space-y-0.5">
                      <div className="text-white font-bold">
                        Group {g.group_id} • Guild {g.clan_id} ({g.region})
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Status: <span className="text-emerald-400 font-bold">{g.status}</span>
                        {g.running_count !== undefined && ` • Containers: ${g.running_count}/${g.container_count ?? '?'}`}
                        {g.uptime && ` • Uptime: ${g.uptime}`}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <button
                        disabled={actingId === g.group_id}
                        onClick={() => handleGroupAction(g.group_id, 'get-glory')}
                        className="px-2.5 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-[10px] font-bold"
                      >
                        Get Glory
                      </button>
                      <button
                        disabled={actingId === g.group_id}
                        onClick={() => handleGroupAction(g.group_id, 'restart')}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-bold flex items-center gap-1"
                      >
                        <RotateCw className="w-3 h-3" /> Restart
                      </button>
                      <button
                        disabled={actingId === g.group_id}
                        onClick={() => handleGroupAction(g.group_id, 'stop')}
                        className="px-2.5 py-1.5 rounded-lg bg-purple-500/15 border border-purple-500/40 text-purple-200 text-[10px] font-bold flex items-center gap-1"
                      >
                        <Square className="w-3 h-3" /> Stop
                      </button>
                      <button
                        disabled={actingId === g.group_id}
                        onClick={() => handleGroupAction(g.group_id, 'delete')}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-300 text-[10px] font-bold flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" /> Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: TELEMETRY */}
      {activeTab === 'telemetry' && (
        <div className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-5">
          <div className="flex flex-wrap gap-2.5">
            <button
              disabled={loadingTelemetry}
              onClick={() => handleFetchTelemetry('fetch_notifications')}
              className="px-4 py-2.5 rounded-xl bg-cyan-600/20 border border-cyan-500/40 text-cyan-300 text-xs font-bold"
            >
              Fetch Notifications (/api/client/notifications)
            </button>
            <button
              disabled={loadingTelemetry}
              onClick={() => handleFetchTelemetry('fetch_pricing')}
              className="px-4 py-2.5 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-300 text-xs font-bold"
            >
              Fetch Live Region Pricing (/api/pricing)
            </button>
            <button
              disabled={loadingTelemetry}
              onClick={() => handleFetchTelemetry('fetch_transactions')}
              className="px-4 py-2.5 rounded-xl bg-purple-500/20 border border-purple-500/40 text-purple-200 text-xs font-bold"
            >
              Fetch Credit Transactions (/api/client/transactions)
            </button>
          </div>

          {notifications.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase text-cyan-300">Provider Notifications</h3>
              {notifications.map((n, i) => (
                <div key={i} className="p-3 rounded-xl bg-[#080711] border border-white/[0.06] text-xs font-mono">
                  [{n.type}] <strong className="text-white">{n.title}</strong>: {n.message}
                </div>
              ))}
            </div>
          )}

          {transactions.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase text-purple-300">Recent Credit Transactions</h3>
              <div className="max-h-60 overflow-y-auto space-y-1.5">
                {transactions.map((t, i) => (
                  <div key={i} className="p-3 rounded-xl bg-[#080711] text-[11px] font-mono text-slate-300">
                    {JSON.stringify(t)}
                  </div>
                ))}
              </div>
            </div>
          )}

          {pricingJson && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase text-amber-300">Live /api/pricing Snapshot</h3>
              <pre className="p-4 rounded-xl bg-[#080711] text-[11px] font-mono text-slate-300 overflow-x-auto max-h-80">
                {JSON.stringify(pricingJson, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: API KEYS, REGIONS & PRICING */}
      {activeTab === 'settings' && draftConfig && (
        <div className="space-y-6">
          {/* API Credentials Card */}
          <div className="p-6 rounded-2xl bg-[#110e24] border border-amber-500/35 space-y-4">
            <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-amber-400" /> FFGlory Pro Dual-Key API Credentials
            </h2>
            <p className="text-xs text-slate-400">
              Stored server-side only (never exposed to customers). Leave blank to keep existing saved key or Vercel env vars (<code className="text-cyan-300">FF_GLORY_API_KEY</code> &amp; <code className="text-cyan-300">FF_GLORY_MASTER_KEY</code>).
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">API Base URL</label>
                <input
                  value={draftConfig.apiBaseUrl}
                  onChange={(e) => setDraftConfig({ ...draftConfig, apiBaseUrl: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
                  Account api_key ({draftConfig.hasApiKey ? `Saved: ${draftConfig.apiKeyPreview}` : 'Not Set'})
                </label>
                <input
                  type="password"
                  value={draftConfig.apiKey}
                  onChange={(e) => setDraftConfig({ ...draftConfig, apiKey: e.target.value })}
                  placeholder="ak_YOUR_API_KEY"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
                  Master x-api-key ({draftConfig.hasMasterKey ? `Saved: ${draftConfig.masterKeyPreview}` : 'Not Set'})
                </label>
                <input
                  type="password"
                  value={draftConfig.masterKey}
                  onChange={(e) => setDraftConfig({ ...draftConfig, masterKey: e.target.value })}
                  placeholder="x-api-key header value"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 font-mono text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs pt-2">
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">USD → LKR Rate</label>
                <input
                  type="number"
                  value={draftConfig.usdToLkrRate}
                  onChange={(e) => setDraftConfig({ ...draftConfig, usdToLkrRate: Number(e.target.value) || 300 })}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Basic Credit Cost (USD)</label>
                <input
                  type="number"
                  step="0.01"
                  value={draftConfig.basicCreditCostUsd}
                  onChange={(e) => setDraftConfig({ ...draftConfig, basicCreditCostUsd: Number(e.target.value) || 0 })}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Premium Credit Cost (USD)</label>
                <input
                  type="number"
                  step="0.01"
                  value={draftConfig.premiumCreditCostUsd}
                  onChange={(e) => setDraftConfig({ ...draftConfig, premiumCreditCostUsd: Number(e.target.value) || 0 })}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 font-mono text-white"
                />
              </div>
            </div>
          </div>

          {/* Payment Methods & Regions */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-3">
              <h3 className="text-xs font-black uppercase tracking-wider text-white">Enabled Payment Methods</h3>
              {(['shadow_wallet', 'ez_cash', 'bank_transfer', 'dialog_pay'] as const).map((k) => (
                <label
                  key={k}
                  className="p-3 rounded-xl bg-[#080711] border border-white/[0.06] flex items-center justify-between text-xs cursor-pointer"
                >
                  <span className="font-bold text-white uppercase font-mono">{k.replace('_', ' ')}</span>
                  <input
                    type="checkbox"
                    checked={draftConfig.paymentMethods[k]}
                    onChange={(e) =>
                      setDraftConfig({
                        ...draftConfig,
                        paymentMethods: { ...draftConfig.paymentMethods, [k]: e.target.checked },
                      })
                    }
                    className="w-4 h-4 accent-amber-500"
                  />
                </label>
              ))}
            </div>

            <div className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-3">
              <h3 className="text-xs font-black uppercase tracking-wider text-white">Enabled Regions &amp; Credit Tier</h3>
              <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
                {draftConfig.regions.map((r, idx) => (
                  <div
                    key={r.code}
                    className="p-2.5 rounded-xl bg-[#080711] border border-white/[0.06] flex items-center justify-between gap-2 text-xs"
                  >
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={r.enabled}
                        onChange={(e) => updateRegion(idx, { enabled: e.target.checked })}
                        className="accent-amber-500"
                      />
                      <span className="font-bold text-white">{r.label}</span>
                    </label>
                    <select
                      value={r.tier}
                      onChange={(e) => updateRegion(idx, { tier: e.target.value as any })}
                      className="px-2 py-1 rounded bg-[#110e24] border border-purple-950/70 text-[11px] font-mono text-amber-300"
                    >
                      <option value="basic">basic</option>
                      <option value="premium">premium</option>
                    </select>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Packages Pricing Table */}
          <div className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-4">
            <h3 className="text-xs font-black uppercase tracking-wider text-white">Glory Packages &amp; LKR Pricing</h3>
            <div className="space-y-3">
              {draftConfig.packages.map((pkg, idx) => (
                <div
                  key={pkg.key}
                  className="p-4 rounded-xl bg-[#080711] border border-white/[0.06] grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-end text-xs"
                >
                  <div className="sm:col-span-2">
                    <label className="text-[10px] font-mono text-slate-400">Package Name</label>
                    <input
                      value={pkg.name}
                      onChange={(e) => updatePackage(idx, { name: e.target.value })}
                      className="w-full px-2.5 py-2 rounded-lg bg-[#110e24] border border-purple-950/70 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-mono text-slate-400">Target Glory</label>
                    <input
                      type="number"
                      value={pkg.targetGlory}
                      onChange={(e) => updatePackage(idx, { targetGlory: Number(e.target.value) || 0 })}
                      className="w-full px-2.5 py-2 rounded-lg bg-[#110e24] border border-purple-950/70 font-mono text-amber-300"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-mono text-slate-400">Normal LKR</label>
                    <input
                      type="number"
                      value={pkg.normalPrice}
                      onChange={(e) => updatePackage(idx, { normalPrice: Number(e.target.value) || 0 })}
                      className="w-full px-2.5 py-2 rounded-lg bg-[#110e24] border border-purple-950/70 font-mono text-emerald-300"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-mono text-slate-400">Silver LKR</label>
                    <input
                      type="number"
                      value={pkg.silverPrice}
                      onChange={(e) => updatePackage(idx, { silverPrice: Number(e.target.value) || 0 })}
                      className="w-full px-2.5 py-2 rounded-lg bg-[#110e24] border border-purple-950/70 font-mono text-cyan-300"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-mono text-slate-400">Gold LKR</label>
                    <input
                      type="number"
                      value={pkg.goldPrice}
                      onChange={(e) => updatePackage(idx, { goldPrice: Number(e.target.value) || 0 })}
                      className="w-full px-2.5 py-2 rounded-lg bg-[#110e24] border border-purple-950/70 font-mono text-amber-300"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <button
            onClick={handleSaveSettings}
            disabled={savingSettings}
            className="px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black uppercase tracking-wider flex items-center gap-2 disabled:opacity-50"
          >
            {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save FFGlory Settings
          </button>
        </div>
      )}

      {slipModalUrl && (
        <div
          onClick={() => setSlipModalUrl(null)}
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
        >
          <img
            src={slipModalUrl}
            alt="Payment Slip"
            className="max-w-full max-h-[88vh] rounded-xl border border-white/15 object-contain"
          />
        </div>
      )}
    </div>
  );
}
