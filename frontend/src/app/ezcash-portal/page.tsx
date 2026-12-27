'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import Pagination from '@/components/Pagination';
import {
  ShieldCheck,
  Search,
  Download,
  RefreshCw,
  Calendar,
  ArrowUpDown,
  Copy,
  Check,
  CheckCircle2,
  Clock,
  XCircle,
  Lock,
  ArrowLeft,
  Smartphone,
  Wallet,
  Activity,
  KeyRound,
  Loader2,
  SlidersHorizontal,
  AlertTriangle,
  ScanSearch,
  ShieldAlert,
} from 'lucide-react';

interface PortalMerchant {
  id: string;
  name: string;
  ezcash_number: string | null;
  source_mode: 'shared_site_feed' | 'sms_forwarder';
  is_active: boolean;
  paused: boolean;
  expired: boolean;
  expires_at: string | null;
  days_left: number | null;
  total_verified: number;
  total_ingested: number;
  last_verify_at: string | null;
  last_sms_at: string | null;
  allow_manual_verify?: boolean;
  api_key_masked: string;
}

interface ManualVerifyResponse {
  success: boolean;
  status: string;
  message: string;
  dry_run?: boolean;
  amount?: number;
  expected_amount?: number;
  claimed_at?: string | null;
  transaction?: {
    trx_id: string;
    amount: number;
    currency: string;
    sender: string | null;
    provider: string;
    sms_received_at: string;
    verified_at: string;
    reference: string | null;
  };
}

interface PortalReceipt {
  id: string;
  trx_id: string;
  amount: number;
  sender_phone: string | null;
  status: 'claimed' | 'unclaimed' | 'revoked';
  claimed_by_ref: string | null;
  claimed_at: string | null;
  sms_received_at: string;
  created_at: string;
}

interface PortalSummary {
  totalCount: number;
  verifiedCount: number;
  unclaimedCount: number;
  revokedCount: number;
  verifiedVolumeLkr: number;
  avgVerifiedAmountLkr: number;
}

function formatColomboTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    timeZone: 'Asia/Colombo',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function EzCashPartnerPortalPage() {
  const todayColombo = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [authorized, setAuthorized] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string>('');

  const [merchants, setMerchants] = useState<PortalMerchant[]>([]);
  const [activeMerchant, setActiveMerchant] = useState<PortalMerchant | null>(null);
  const [selectedMerchantId, setSelectedMerchantId] = useState<string>('');

  const [receipts, setReceipts] = useState<PortalReceipt[]>([]);
  const [summary, setSummary] = useState<PortalSummary>({
    totalCount: 0,
    verifiedCount: 0,
    unclaimedCount: 0,
    revokedCount: 0,
    verifiedVolumeLkr: 0,
    avgVerifiedAmountLkr: 0,
  });

  // Filters & Sorting
  const [range, setRange] = useState<'all' | 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'custom'>('all');
  const [startDate, setStartDate] = useState<string>(todayColombo);
  const [endDate, setEndDate] = useState<string>(todayColombo);
  const [statusFilter, setStatusFilter] = useState<'all' | 'claimed' | 'unclaimed' | 'revoked'>('claimed');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest' | 'amount_desc' | 'amount_asc'>('newest');

  // Pagination & Copy feedback
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);

  // Manual RN Verification State
  const [manualTrxId, setManualTrxId] = useState('');
  const [manualExpectedAmt, setManualExpectedAmt] = useState('');
  const [manualRef, setManualRef] = useState('');
  const [manualBusyMode, setManualBusyMode] = useState<'check' | 'claim' | null>(null);
  const [manualResult, setManualResult] = useState<ManualVerifyResponse | null>(null);

  const buildQueryString = useCallback(
    (overrides?: { format?: 'csv' | 'json'; customRange?: string; customStart?: string; customEnd?: string; searchVal?: string }) => {
      const qs = new URLSearchParams();
      if (selectedMerchantId) qs.set('merchantId', selectedMerchantId);
      const effRange = overrides?.customRange ?? range;
      qs.set('range', effRange);
      if (effRange === 'custom') {
        const s = overrides?.customStart ?? startDate;
        const e = overrides?.customEnd ?? endDate;
        if (s) qs.set('startDate', s);
        if (e) qs.set('endDate', e);
      }
      qs.set('status', statusFilter);
      const effSearch = overrides?.searchVal !== undefined ? overrides.searchVal : appliedSearch;
      if (effSearch.trim()) qs.set('search', effSearch.trim());
      if (minAmount.trim()) qs.set('minAmount', minAmount.trim());
      if (maxAmount.trim()) qs.set('maxAmount', maxAmount.trim());
      qs.set('sort', sort);
      if (overrides?.format) qs.set('format', overrides.format);
      return qs.toString();
    },
    [selectedMerchantId, range, startDate, endDate, statusFilter, appliedSearch, minAmount, maxAmount, sort]
  );

  const loadPortal = useCallback(
    async (silent = false, overrides?: { customRange?: string; customStart?: string; customEnd?: string; searchVal?: string }) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      setErrorMsg(null);

      try {
        const qs = buildQueryString(overrides);
        const res = await fetch(`/api/ezcash-portal?${qs}`, { cache: 'no-store' });
        if (res.status === 401) {
          window.location.href = '/login';
          return;
        }
        const data = await res.json();
        if (!res.ok || !data.success) {
          setErrorMsg(data.message || 'Unable to load eZ Cash Partner Portal.');
        } else {
          setAuthorized(Boolean(data.authorized));
          if (data.user?.email) setUserEmail(data.user.email);
          setMerchants(Array.isArray(data.merchants) ? data.merchants : []);
          setActiveMerchant(data.activeMerchant || null);
          if (data.activeMerchant?.id && !selectedMerchantId) {
            setSelectedMerchantId(data.activeMerchant.id);
          }
          setReceipts(Array.isArray(data.receipts) ? data.receipts : []);
          if (data.summary) setSummary(data.summary);
          setCurrentPage(1);
        }
      } catch (err: any) {
        setErrorMsg(err?.message || 'Network error while loading portal data.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [buildQueryString, selectedMerchantId]
  );

  useEffect(() => {
    loadPortal(false);
  }, [selectedMerchantId, range, statusFilter, sort, appliedSearch]);

  const handleCopy = (id: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      const qs = buildQueryString({ format: 'csv' });
      const res = await fetch(`/api/ezcash-portal?${qs}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('CSV export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = (activeMerchant?.name || 'partner').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      a.download = `ezcash-verified-${safeName}-${todayColombo}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setErrorMsg('Failed to export CSV. Please try again.');
    } finally {
      setExportingCsv(false);
    }
  };

  const handleApplySearchAndAmount = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedSearch(searchInput);
    loadPortal(true, { searchVal: searchInput });
  };

  const handleResetFilters = () => {
    setRange('all');
    setStartDate(todayColombo);
    setEndDate(todayColombo);
    setStatusFilter('claimed');
    setSearchInput('');
    setAppliedSearch('');
    setMinAmount('');
    setMaxAmount('');
    setSort('newest');
  };

  const handleManualVerify = async (dryRun: boolean) => {
    if (!activeMerchant) return;
    const cleanRn = manualTrxId.trim();
    if (!cleanRn) {
      setManualResult({
        success: false,
        status: 'error',
        message: 'Please enter an eZ Cash RN / Transaction ID first.',
      });
      return;
    }

    setManualBusyMode(dryRun ? 'check' : 'claim');
    setManualResult(null);

    try {
      const res = await fetch('/api/ezcash-portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          merchantId: activeMerchant.id,
          trxId: cleanRn,
          expectedAmount: manualExpectedAmt.trim() !== '' ? Number(manualExpectedAmt) : null,
          reference: manualRef.trim() || undefined,
          dryRun,
        }),
      });

      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }

      const data: ManualVerifyResponse = await res.json();
      setManualResult(data);

      if (data.success && !dryRun) {
        setManualTrxId('');
        setManualExpectedAmt('');
        setManualRef('');
        await loadPortal(true);
      } else if (data.success && dryRun) {
        await loadPortal(true);
      }
    } catch (err: any) {
      setManualResult({
        success: false,
        status: 'error',
        message: err?.message || 'Network error while verifying RN.',
      });
    } finally {
      setManualBusyMode(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center px-4">
        <div className="flex items-center gap-3 text-slate-300 font-mono text-xs">
          <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
          Loading eZ Cash Partner Portal...
        </div>
      </div>
    );
  }

  if (!authorized || !activeMerchant) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16">
        <div className="p-8 rounded-3xl bg-[#110e24] border border-purple-950/60 text-center space-y-5 shadow-2xl">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center mx-auto">
            <Lock className="w-7 h-7 text-amber-300" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-black text-white uppercase tracking-wide">
              eZ Cash Partner Portal Access Required
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed max-w-md mx-auto">
              Your account ({userEmail || 'current user'}) is not linked to an active Shadow Store eZ Cash API client yet.
              Ask Shadow Store Admin to assign your account to your API profile.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              href="/dashboard"
              className="px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 transition-colors min-h-[44px]"
            >
              <ArrowLeft className="w-4 h-4" /> Back to Dashboard
            </Link>
            <a
              href="https://wa.me/94765604635"
              target="_blank"
              rel="noopener noreferrer"
              className="px-5 py-2.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 transition-colors min-h-[44px]"
            >
              Contact Shadow Store Support
            </a>
          </div>
        </div>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(receipts.length / pageSize));
  const pagedReceipts = receipts.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400 hover:text-cyan-300 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Dashboard
            </Link>
            <span className="text-slate-600">/</span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] font-mono font-bold uppercase tracking-wider">
              <ShieldCheck className="w-3 h-3" />{' '}
              {activeMerchant.allow_manual_verify !== false ? 'Partner Portal • Manual Verify Enabled' : 'Read-Only Partner View'}
            </span>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl font-black text-white tracking-tight">
              {activeMerchant.name} — Verified eZ Cash Ledger
            </h1>
          </div>

          <p className="text-xs text-slate-400 font-mono">
            Signed in as <span className="text-slate-200">{userEmail}</span> · API Key{' '}
            <span className="text-amber-300">{activeMerchant.api_key_masked}</span> · Connected Number{' '}
            <span className="text-cyan-300">{activeMerchant.ezcash_number || '0765604635'}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {merchants.length > 1 && (
            <select
              value={activeMerchant.id}
              onChange={(e) => setSelectedMerchantId(e.target.value)}
              aria-label="Select API Client"
              className="px-3.5 py-2.5 rounded-xl bg-[#141229] border border-purple-900/60 text-xs font-mono font-bold text-white focus:outline-none focus:border-cyan-400 min-h-[44px]"
            >
              {merchants.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => loadPortal(true)}
            disabled={refreshing}
            className="px-4 py-2.5 rounded-xl bg-[#141229] hover:bg-[#1c1938] border border-purple-900/60 text-slate-200 text-xs font-mono font-bold inline-flex items-center gap-2 transition-colors disabled:opacity-50 min-h-[44px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={exportingCsv || receipts.length === 0}
            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-bold inline-flex items-center gap-2 shadow-lg shadow-emerald-600/25 transition-all disabled:opacity-50 min-h-[44px]"
          >
            {exportingCsv ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            Export CSV ({receipts.length})
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/40 text-rose-300 text-xs font-mono flex items-center justify-between">
          <span>{errorMsg}</span>
          <button onClick={() => setErrorMsg(null)} className="text-rose-300 hover:text-white">
            <XCircle className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-[#141229] border border-purple-950/60 space-y-2">
          <div className="flex items-center justify-between text-[10px] font-mono uppercase text-slate-400">
            <span>API Subscription Status</span>
            <KeyRound className="w-4 h-4 text-amber-400" />
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-mono font-extrabold uppercase border ${
                activeMerchant.is_active
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : activeMerchant.expired
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
              }`}
            >
              {activeMerchant.is_active ? 'Active' : activeMerchant.expired ? 'Expired' : 'Paused'}
            </span>
            {activeMerchant.days_left !== null && (
              <span className="text-xs font-mono text-slate-300 font-bold">
                {activeMerchant.days_left}d left
              </span>
            )}
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            {activeMerchant.source_mode === 'shared_site_feed'
              ? `Shared Gateway (${activeMerchant.ezcash_number || '0765604635'})`
              : `Own SIM (${activeMerchant.ezcash_number || 'Configured'})`}
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-[#141229] border border-emerald-900/50 space-y-2">
          <div className="flex items-center justify-between text-[10px] font-mono uppercase text-slate-400">
            <span>Verified Receipts</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-black text-white font-mono">
            {summary.verifiedCount.toLocaleString()}
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            {summary.totalCount} total matching current filter
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-[#141229] border border-cyan-950/60 space-y-2">
          <div className="flex items-center justify-between text-[10px] font-mono uppercase text-slate-400">
            <span>Verified Volume</span>
            <Wallet className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-2xl font-black text-cyan-300 font-mono">
            LKR{' '}
            {summary.verifiedVolumeLkr.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            Avg: LKR {summary.avgVerifiedAmountLkr.toFixed(2)} / receipt
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-[#141229] border border-purple-950/60 space-y-2">
          <div className="flex items-center justify-between text-[10px] font-mono uppercase text-slate-400">
            <span>Last Verified Activity</span>
            <Activity className="w-4 h-4 text-purple-400" />
          </div>
          <div className="text-sm font-black text-white font-mono pt-1">
            {formatColomboTime(activeMerchant.last_verify_at)}
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            All-time verified: {activeMerchant.total_verified.toLocaleString()}
          </div>
        </div>
      </div>

      {/* Manual eZ Cash RN Verification Panel */}
      {activeMerchant.allow_manual_verify !== false && (
        <div className="p-5 sm:p-6 rounded-2xl bg-[#141229] border border-cyan-500/35 shadow-xl space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                <ScanSearch className="w-4 h-4 text-cyan-400" />
                Manual eZ Cash RN Verification
              </h2>
              <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                Check an RN without claiming it, or <b className="text-emerald-300">Verify &amp; Claim</b> to lock it permanently across your API &amp; Shadow Store.
              </p>
            </div>
            {!activeMerchant.is_active && (
              <span className="px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-500/40 text-rose-300 text-[10px] font-mono font-bold uppercase inline-flex items-center gap-1">
                <ShieldAlert className="w-3 h-3" />
                {activeMerchant.expired ? 'Subscription Expired' : 'API Paused'}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-4">
              <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
                eZ Cash RN / Transaction ID *
              </label>
              <input
                type="text"
                value={manualTrxId}
                onChange={(e) => setManualTrxId(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleManualVerify(true);
                  }
                }}
                disabled={!activeMerchant.is_active || manualBusyMode !== null}
                placeholder="e.g. 20261227123456"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0c1f] border border-slate-800 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400 disabled:opacity-50 min-h-[44px]"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
                Min Amount (LKR)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={manualExpectedAmt}
                onChange={(e) => setManualExpectedAmt(e.target.value)}
                disabled={!activeMerchant.is_active || manualBusyMode !== null}
                placeholder="Optional"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0c1f] border border-slate-800 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400 disabled:opacity-50 min-h-[44px]"
              />
            </div>

            <div className="lg:col-span-3">
              <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
                Customer / Order Note
              </label>
              <input
                type="text"
                value={manualRef}
                onChange={(e) => setManualRef(e.target.value)}
                disabled={!activeMerchant.is_active || manualBusyMode !== null}
                placeholder="e.g. WhatsApp 077xxxx (Optional)"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e0c1f] border border-slate-800 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400 disabled:opacity-50 min-h-[44px]"
              />
            </div>

            <div className="lg:col-span-3 flex items-end gap-2">
              <button
                type="button"
                disabled={!activeMerchant.is_active || manualBusyMode !== null}
                onClick={() => handleManualVerify(true)}
                className="flex-1 px-3 py-2.5 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/45 text-cyan-200 text-xs font-mono font-bold inline-flex items-center justify-center gap-1.5 transition-all disabled:opacity-50 min-h-[44px]"
                title="Check if RN is valid & available without locking it"
              >
                {manualBusyMode === 'check' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Search className="w-3.5 h-3.5" />
                )}
                Check Only
              </button>

              <button
                type="button"
                disabled={!activeMerchant.is_active || manualBusyMode !== null}
                onClick={() => handleManualVerify(false)}
                className="flex-1 px-3 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-bold inline-flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-600/25 transition-all disabled:opacity-50 min-h-[44px]"
                title="Verify RN and permanently claim/lock it in your ledger"
              >
                {manualBusyMode === 'claim' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                Verify &amp; Claim
              </button>
            </div>
          </div>

          {manualResult && (
            <div
              className={`p-4 rounded-xl border text-xs font-mono space-y-2 ${
                manualResult.success
                  ? manualResult.dry_run
                    ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-200'
                    : 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200'
                  : manualResult.status === 'already_used' || manualResult.status === 'amount_mismatch'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-200'
                  : 'bg-rose-500/10 border-rose-500/40 text-rose-200'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2 font-bold">
                  {manualResult.success ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {manualResult.success
                      ? manualResult.dry_run
                        ? 'VALID — CHECK ONLY (NOT CLAIMED YET)'
                        : 'VERIFIED & CLAIMED (LOCKED)'
                      : manualResult.status.replace(/_/g, ' ').toUpperCase()}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setManualResult(null)}
                  className="text-slate-400 hover:text-white"
                  aria-label="Dismiss result"
                >
                  <XCircle className="w-4 h-4" />
                </button>
              </div>

              <p className="text-[11px] opacity-90">{manualResult.message}</p>

              {manualResult.transaction && (
                <div className="pt-2 border-t border-white/10 grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px]">
                  <div>
                    <span className="text-slate-400 block text-[10px]">RN Number</span>
                    <span className="text-white font-bold">{manualResult.transaction.trx_id}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">Verified Amount</span>
                    <span className="text-emerald-300 font-bold">
                      LKR {Number(manualResult.transaction.amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">Sender</span>
                    <span className="text-white">{manualResult.transaction.sender || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">SMS Received (SL)</span>
                    <span className="text-slate-200">{formatColomboTime(manualResult.transaction.sms_received_at)}</span>
                  </div>
                </div>
              )}

              {manualResult.success && manualResult.dry_run && (
                <div className="pt-2">
                  <button
                    type="button"
                    disabled={manualBusyMode !== null}
                    onClick={() => handleManualVerify(false)}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Claim &amp; Lock This RN Now
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Filters, Date Range & Sorting Toolbar */}
      <div className="p-5 rounded-2xl bg-[#141229] border border-purple-950/50 space-y-4">
        {/* Row 1: Date Presets & Custom Date Selector */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'all', label: 'All Time' },
              { id: 'today', label: 'Today' },
              { id: 'yesterday', label: 'Yesterday' },
              { id: '7d', label: 'Last 7 Days' },
              { id: '30d', label: 'Last 30 Days' },
              { id: 'month', label: 'This Month' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id as any)}
                className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold transition-all ${
                  range === opt.id
                    ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                    : 'bg-[#0e0c1f] border border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase text-slate-400">
              <Calendar className="w-3.5 h-3.5 text-cyan-400" />
              Date:
            </span>
            <input
              type="date"
              value={startDate}
              max={todayColombo}
              onChange={(e) => {
                const v = e.target.value;
                setStartDate(v);
                if (v && endDate && v > endDate) setEndDate(v);
              }}
              className="px-2.5 py-1.5 rounded-xl bg-[#0e0c1f] border border-slate-800 text-white text-xs font-mono [color-scheme:dark] focus:outline-none focus:border-cyan-400"
            />
            <span className="text-slate-500">→</span>
            <input
              type="date"
              value={endDate}
              max={todayColombo}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl bg-[#0e0c1f] border border-slate-800 text-white text-xs font-mono [color-scheme:dark] focus:outline-none focus:border-cyan-400"
            />
            <button
              type="button"
              onClick={() => {
                setRange('custom');
                loadPortal(true, { customRange: 'custom', customStart: startDate, customEnd: endDate });
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold transition-all ${
                range === 'custom'
                  ? 'bg-cyan-600 text-white shadow-md shadow-cyan-600/30'
                  : 'bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/40 text-cyan-300'
              }`}
            >
              Apply
            </button>
          </div>
        </div>

        {/* Row 2: Search, Status, Amount Range, Sort */}
        <form
          onSubmit={handleApplySearchAndAmount}
          className="pt-3 border-t border-slate-800/70 flex flex-wrap items-center gap-2.5"
        >
          <div className="relative flex-1 min-w-[210px]">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search RN number, sender phone, or bot reference..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#0e0c1f] border border-slate-800 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-purple-500"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            aria-label="Filter by status"
            className="px-3 py-2 rounded-xl bg-[#0e0c1f] border border-slate-800 text-xs font-mono font-bold text-slate-200 focus:outline-none focus:border-purple-500"
          >
            <option value="claimed">Verified Only</option>
            <option value="all">All Statuses</option>
            <option value="unclaimed">Pending (Unclaimed)</option>
            <option value="revoked">Revoked</option>
          </select>

          <div className="flex items-center gap-1.5 bg-[#0e0c1f] border border-slate-800 rounded-xl px-2.5 py-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
            <input
              type="number"
              min={0}
              value={minAmount}
              onChange={(e) => setMinAmount(e.target.value)}
              placeholder="Min LKR"
              className="w-20 bg-transparent text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none"
            />
            <span className="text-slate-600">-</span>
            <input
              type="number"
              min={0}
              value={maxAmount}
              onChange={(e) => setMaxAmount(e.target.value)}
              placeholder="Max LKR"
              className="w-20 bg-transparent text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5 bg-[#0e0c1f] border border-slate-800 rounded-xl px-2.5 py-2">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as any)}
              aria-label="Sort receipts"
              className="bg-transparent text-xs font-mono font-bold text-slate-200 focus:outline-none"
            >
              <option value="newest" className="bg-[#0e0c1f]">Newest First</option>
              <option value="oldest" className="bg-[#0e0c1f]">Oldest First</option>
              <option value="amount_desc" className="bg-[#0e0c1f]">Highest Amount</option>
              <option value="amount_asc" className="bg-[#0e0c1f]">Lowest Amount</option>
            </select>
          </div>

          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-mono font-bold transition-colors"
          >
            Filter
          </button>

          <button
            type="button"
            onClick={handleResetFilters}
            className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-400 hover:text-white text-xs font-mono"
          >
            Reset
          </button>
        </form>
      </div>

      {/* Verified eZ Cash Receipts Table */}
      <div className="p-6 rounded-3xl bg-[#141229] border border-purple-950/40 shadow-2xl space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-black text-white uppercase tracking-wider">
              eZ Cash Verification History
            </h2>
            <p className="text-[11px] font-mono text-slate-400 mt-0.5">
              Showing only transactions verified under <b className="text-white">{activeMerchant.name}</b>. All timestamps in Asia/Colombo time.
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-400">
            {receipts.length.toLocaleString()} record{receipts.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0e0c1f] text-[10px] font-mono uppercase text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-4">Date &amp; Time (SL)</th>
                <th className="p-4">RN / Transaction ID</th>
                <th className="p-4">Amount (LKR)</th>
                <th className="p-4">Sender</th>
                <th className="p-4">Bot Reference</th>
                <th className="p-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {pagedReceipts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-12 text-center text-slate-400 font-mono space-y-2">
                    <Smartphone className="w-7 h-7 text-slate-600 mx-auto mb-2" />
                    <div>No eZ Cash receipts match your current filter.</div>
                  </td>
                </tr>
              ) : (
                pagedReceipts.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-900/40 transition-colors">
                    <td className="p-4 font-mono text-slate-300 whitespace-nowrap">
                      {formatColomboTime(r.claimed_at || r.created_at)}
                    </td>

                    <td className="p-4 font-mono">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-white">{r.trx_id}</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(r.id, r.trx_id)}
                          className="p-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-slate-400 hover:text-cyan-300 transition-colors"
                          title="Copy RN number"
                        >
                          {copiedId === r.id ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </td>

                    <td className="p-4 font-mono font-bold text-emerald-400 whitespace-nowrap">
                      LKR {Number(r.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>

                    <td className="p-4 font-mono text-slate-300">
                      {r.sender_phone || <span className="text-slate-600">—</span>}
                    </td>

                    <td className="p-4 font-mono text-cyan-300 text-[11px]">
                      {r.claimed_by_ref || <span className="text-slate-600">—</span>}
                    </td>

                    <td className="p-4 font-mono">
                      {r.status === 'claimed' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] font-bold uppercase">
                          <CheckCircle2 className="w-3 h-3" /> Verified
                        </span>
                      ) : r.status === 'unclaimed' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[10px] font-bold uppercase">
                          <Clock className="w-3 h-3" /> Pending
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-300 text-[10px] font-bold uppercase">
                          <XCircle className="w-3 h-3" /> Revoked
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={receipts.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={(sz) => {
            setPageSize(sz);
            setCurrentPage(1);
          }}
          pageSizeOptions={[15, 30, 50, 100]}
        />
      </div>
    </div>
  );
}
