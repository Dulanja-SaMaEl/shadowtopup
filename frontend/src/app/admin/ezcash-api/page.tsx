'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  KeyRound,
  Plus,
  RefreshCw,
  Copy,
  Check,
  Power,
  RotateCw,
  Trash2,
  Smartphone,
  ShieldCheck,
  Activity,
  DollarSign,
  Send,
  Code2,
  Search,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  CalendarPlus,
  Terminal,
  Database,
  UserCheck,
  ExternalLink,
} from 'lucide-react';
import type { EzCashApiMerchant, EzCashApiReceipt, EzCashSourceMode, MerchantPlanChannels } from '@/lib/ezcashPartnerStore';

interface SiteUserOption {
  id: string;
  name: string;
  email: string;
  role: string;
}

interface AdminStats {
  totalMerchants: number;
  activeMerchants: number;
  monthlyRecurringLkr: number;
  totalIngested: number;
  totalVerified: number;
  unclaimedReceipts: number;
}

const DEFAULT_SAMPLE_SMS =
  'You have received Rs. 500.00 from 0771234567. Ref No: 261215998877. Your new eZ Cash balance is Rs. 1,850.00.';

export default function AdminEzCashApiPage() {
  const [activeTab, setActiveTab] = useState<'clients' | 'receipts' | 'simulator' | 'docs'>('clients');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [storageMode, setStorageMode] = useState<'sql' | 'fallback'>('sql');
  const [siteEzCashNumber, setSiteEzCashNumber] = useState('0765604635');
  const [merchants, setMerchants] = useState<EzCashApiMerchant[]>([]);
  const [receipts, setReceipts] = useState<EzCashApiReceipt[]>([]);
  const [siteUsers, setSiteUsers] = useState<SiteUserOption[]>([]);
  const [stats, setStats] = useState<AdminStats>({
    totalMerchants: 0,
    activeMerchants: 0,
    monthlyRecurringLkr: 0,
    totalIngested: 0,
    totalVerified: 0,
    unclaimedReceipts: 0,
  });

  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);

  // Create Client Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newContact, setNewContact] = useState('');
  const [newSourceMode, setNewSourceMode] = useState<EzCashSourceMode>('shared_site_feed');
  const [newPlanChannels, setNewPlanChannels] = useState<MerchantPlanChannels>('both');
  const [newNumber, setNewNumber] = useState('');
  const [newFee, setNewFee] = useState('2500');
  const [newDays, setNewDays] = useState('30');
  const [newAssignedUserId, setNewAssignedUserId] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [creating, setCreating] = useState(false);

  // Receipts Filter
  const [receiptMerchantFilter, setReceiptMerchantFilter] = useState('all');
  const [receiptStatusFilter, setReceiptStatusFilter] = useState('all');
  const [receiptSearch, setReceiptSearch] = useState('');

  // Simulator & Docs selected merchant
  const [selectedMerchantId, setSelectedMerchantId] = useState('');
  const [simSender, setSimSender] = useState('eZCash');
  const [simSmsText, setSimSmsText] = useState(DEFAULT_SAMPLE_SMS);
  const [simulating, setSimulating] = useState(false);
  const [simOutput, setSimOutput] = useState<any>(null);

  const [testTrxId, setTestTrxId] = useState('261215998877');
  const [testExpectedAmt, setTestExpectedAmt] = useState('500');
  const [testDryRun, setTestDryRun] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyOutput, setVerifyOutput] = useState<any>(null);

  const [codeLang, setCodeLang] = useState<'python' | 'nodejs' | 'curl'>('python');

  const appOrigin =
    typeof window !== 'undefined'
      ? window.location.origin.replace(/\/$/, '')
      : 'https://www.shadowstorelk.com';

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const res = await fetch('/api/admin/ezcash-api', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setBanner({ type: 'error', text: data.message || 'Failed to load eZ Cash Partner API.' });
      } else {
        setStorageMode(data.storageMode || 'sql');
        if (data.siteEzCashNumber) setSiteEzCashNumber(data.siteEzCashNumber);
        const mList = Array.isArray(data.merchants) ? data.merchants : [];
        setMerchants(mList);
        setReceipts(Array.isArray(data.receipts) ? data.receipts : []);
        if (Array.isArray(data.siteUsers)) setSiteUsers(data.siteUsers);
        if (data.stats) setStats(data.stats);
        if (mList.length > 0 && !selectedMerchantId) {
          setSelectedMerchantId(mList[0].id);
        }
      }
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Network error loading data.' });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedMerchantId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const copyText = (id: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleCreateMerchant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    setBanner(null);
    try {
      const selectedUser = siteUsers.find((u) => u.id === newAssignedUserId) || null;
      const res = await fetch('/api/admin/ezcash-api', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_merchant',
          name: newName.trim(),
          ownerContact: newContact.trim() || null,
          sourceMode: newSourceMode,
          planChannels: newPlanChannels,
          ezcashNumber: newSourceMode === 'shared_site_feed' ? siteEzCashNumber : newNumber.trim() || null,
          monthlyFeeLkr: Number(newFee) || 2500,
          durationDays: Number(newDays) || 30,
          assignedUserId: selectedUser?.id || null,
          assignedUserEmail: selectedUser?.email || null,
          notes: newNotes.trim() || null,
        }),
      });
      const data = await res.json();
      if (data.success && data.merchant) {
        setBanner({ type: 'success', text: data.message });
        setCreateOpen(false);
        setNewName('');
        setNewContact('');
        setNewNumber('');
        setNewAssignedUserId('');
        setNewNotes('');
        setSelectedMerchantId(data.merchant.id);
        await loadData(true);
      } else {
        setBanner({ type: 'error', text: data.message || 'Failed to create client.' });
      }
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Network error.' });
    } finally {
      setCreating(false);
    }
  };

  const runMerchantAction = async (
    merchantId: string,
    payload: Record<string, any>,
    confirmText?: string
  ) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setActingId(merchantId);
    setBanner(null);
    try {
      const res = await fetch('/api/admin/ezcash-api', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ merchantId, ...payload }),
      });
      const data = await res.json();
      if (data.success) {
        setBanner({ type: 'success', text: data.message || 'Updated successfully.' });
        await loadData(true);
      } else {
        setBanner({ type: 'error', text: data.message || 'Action failed.' });
      }
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Network error.' });
    } finally {
      setActingId(null);
    }
  };

  const handleSimulateSms = async () => {
    if (!selectedMerchantId) {
      setBanner({ type: 'error', text: 'Create or select an API client first.' });
      return;
    }
    setSimulating(true);
    setSimOutput(null);
    try {
      const res = await fetch('/api/admin/ezcash-api', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'simulate_sms',
          merchantId: selectedMerchantId,
          smsSender: simSender,
          rawMessage: simSmsText,
        }),
      });
      const data = await res.json();
      setSimOutput(data);
      if (data.success && data.receipt?.trx_id) {
        setTestTrxId(data.receipt.trx_id);
        setTestExpectedAmt(String(data.receipt.amount));
        await loadData(true);
      }
    } catch (err: any) {
      setSimOutput({ success: false, message: err?.message || 'Simulation error' });
    } finally {
      setSimulating(false);
    }
  };

  const handleTestVerify = async () => {
    if (!selectedMerchantId) {
      setBanner({ type: 'error', text: 'Create or select an API client first.' });
      return;
    }
    setVerifying(true);
    setVerifyOutput(null);
    try {
      const res = await fetch('/api/admin/ezcash-api', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test_verify',
          merchantId: selectedMerchantId,
          trxId: testTrxId,
          expectedAmount: testExpectedAmt,
          dryRun: testDryRun,
        }),
      });
      const data = await res.json();
      setVerifyOutput(data);
      await loadData(true);
    } catch (err: any) {
      setVerifyOutput({ success: false, message: err?.message || 'Verify test error' });
    } finally {
      setVerifying(false);
    }
  };

  const handleReceiptStatus = async (receiptId: string, status: 'unclaimed' | 'revoked') => {
    setActingId(receiptId);
    try {
      const res = await fetch('/api/admin/ezcash-api', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update_receipt_status', receiptId, status }),
      });
      const data = await res.json();
      if (data.success) {
        setBanner({ type: 'success', text: data.message });
        await loadData(true);
      } else {
        setBanner({ type: 'error', text: data.message || 'Update failed.' });
      }
    } finally {
      setActingId(null);
    }
  };

  const merchantMap = new Map(merchants.map((m) => [m.id, m]));
  const selectedMerchant = merchants.find((m) => m.id === selectedMerchantId) || merchants[0] || null;
  const activeApiKey = selectedMerchant?.api_key || 'ezk_live_YOUR_API_KEY';
  const activeWebhookUrl = `${appOrigin}/api/v1/ezcash/ingest?token=${selectedMerchant?.ingest_token || 'ezin_YOUR_INGEST_TOKEN'}`;

  const filteredReceipts = receipts.filter((r) => {
    if (receiptMerchantFilter !== 'all' && r.merchant_id !== receiptMerchantFilter) return false;
    if (receiptStatusFilter !== 'all' && r.status !== receiptStatusFilter) return false;
    if (!receiptSearch.trim()) return true;
    const q = receiptSearch.toLowerCase();
    return (
      r.trx_id.toLowerCase().includes(q) ||
      (r.sender_phone || '').toLowerCase().includes(q) ||
      (r.claimed_by_ref || '').toLowerCase().includes(q) ||
      (r.raw_message || '').toLowerCase().includes(q)
    );
  });

  const pythonSnippet = `import requests

API_URL = "${appOrigin}/api/v1/ezcash/verify"
API_KEY = "${activeApiKey}"

def verify_ezcash(rn_number: str, expected_lkr: float, tg_user_id: int):
    res = requests.post(
        API_URL,
        headers={
            "X-API-Key": API_KEY,
            "Content-Type": "application/json",
        },
        json={
            "transaction_id": rn_number.strip(),
            "expected_amount": expected_lkr,
            "reference": f"tg_user_{tg_user_id}",
        },
        timeout=15,
    )
    data = res.json()

    if data.get("success") and data.get("status") == "success":
        tx = data["transaction"]
        return True, f"Verified LKR {tx['amount']:.2f} (RN: {tx['trx_id']})", tx
    elif data.get("status") == "already_used":
        return False, "This RN number was already claimed.", None
    elif data.get("status") == "amount_mismatch":
        return False, data.get("message", "Paid amount is too low."), None
    else:
        return False, data.get("message", "RN not found yet. Wait 20s and retry."), None`;

  const nodejsSnippet = `const API_URL = "${appOrigin}/api/v1/ezcash/verify";
const API_KEY = "${activeApiKey}";

export async function verifyEzCash(rnNumber, expectedLkr, tgUserId) {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: {
      "X-API-Key": API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      transaction_id: String(rnNumber).trim(),
      expected_amount: expectedLkr,
      reference: \`tg_user_\${tgUserId}\`,
    }),
  });

  const data = await res.json();
  if (data.success && data.status === "success") {
    return { ok: true, transaction: data.transaction };
  }
  return { ok: false, status: data.status, message: data.message };
}`;

  const curlSnippet = `curl -X POST "${appOrigin}/api/v1/ezcash/verify" \\
  -H "X-API-Key: ${activeApiKey}" \\
  -H "Content-Type: application/json" \\
  -d '{"transaction_id":"261215998877","expected_amount":500,"reference":"tg_order_101"}'`;

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-slate-400">
          <Loader2 className="w-8 h-8 animate-spin text-amber-400" />
          <p className="text-xs font-mono uppercase tracking-wider">Loading eZ Cash Partner API Hub...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-purple-950/50">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-black text-white tracking-wide uppercase flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-300">
                <KeyRound className="w-5 h-5" />
              </span>
              eZ Cash Verification API (B2B)
            </h1>
            <span
              className={`px-2.5 py-1 rounded-full text-[10px] font-mono font-bold uppercase border flex items-center gap-1 ${
                storageMode === 'sql'
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
              }`}
            >
              <Database className="w-3 h-3" />
              {storageMode === 'sql' ? 'Native SQL Tables' : 'Fallback Mode (Run 009 SQL)'}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1.5">
            eZ Cash verification API for external Telegram bots &amp; shops. Supports direct connection to Shadow Store&apos;s <b className="text-cyan-300">{siteEzCashNumber}</b> live gateway (no SMS app needed, with cross-site double-claim lock) or separate client SIMs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setCreateOpen(true)}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-slate-950 text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-lg shadow-amber-900/30 transition-all"
          >
            <Plus className="w-4 h-4" /> New API Client
          </button>
          <button
            onClick={() => loadData(true)}
            disabled={refreshing}
            className="px-3.5 py-2.5 rounded-xl bg-[#141229] hover:bg-[#1e1a3a] border border-purple-900/60 text-slate-200 text-xs font-bold flex items-center gap-1.5 transition-all"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-amber-400 ${refreshing ? 'animate-spin' : ''}`} /> Refresh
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

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-[#141229] border border-amber-500/30">
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-amber-300 flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5" /> Active API Clients
          </span>
          <h3 className="text-2xl font-black text-white font-mono mt-1.5">
            {stats.activeMerchants} <span className="text-sm text-slate-500">/ {stats.totalMerchants}</span>
          </h3>
          <p className="text-[11px] text-slate-400 font-mono mt-1">Isolated merchant tenants</p>
        </div>

        <div className="p-5 rounded-2xl bg-[#141229] border border-emerald-500/30">
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-emerald-300 flex items-center gap-1.5">
            <DollarSign className="w-3.5 h-3.5" /> Monthly API Revenue
          </span>
          <h3 className="text-2xl font-black text-emerald-400 font-mono mt-1.5">
            LKR {stats.monthlyRecurringLkr.toLocaleString()}
          </h3>
          <p className="text-[11px] text-slate-400 font-mono mt-1">Active client recurring fees</p>
        </div>

        <div className="p-5 rounded-2xl bg-[#141229] border border-cyan-500/30">
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-cyan-300 flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5" /> Total SMS Synced
          </span>
          <h3 className="text-2xl font-black text-white font-mono mt-1.5">
            {stats.totalIngested.toLocaleString()}
          </h3>
          <p className="text-[11px] text-slate-400 font-mono mt-1">
            {stats.unclaimedReceipts} unclaimed waiting in queue
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-[#141229] border border-purple-500/30">
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-300 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" /> Verified &amp; Claimed
          </span>
          <h3 className="text-2xl font-black text-white font-mono mt-1.5">
            {stats.totalVerified.toLocaleString()}
          </h3>
          <p className="text-[11px] text-slate-400 font-mono mt-1">Atomic single-use RN claims</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-purple-950/50 pb-3">
        {[
          { id: 'clients', label: `API Clients (${merchants.length})`, icon: KeyRound },
          { id: 'receipts', label: `Synced SMS Receipts (${receipts.length})`, icon: Activity },
          { id: 'simulator', label: 'Live SMS & Verify Tester', icon: Terminal },
          { id: 'docs', label: 'Client Setup & Bot Code', icon: Code2 },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-all border ${
                active
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-300 shadow-[0_0_16px_rgba(245,158,11,0.16)]'
                  : 'bg-[#110e24] border-purple-950/50 text-slate-400 hover:text-white hover:border-purple-700/60'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: API CLIENTS */}
      {activeTab === 'clients' && (
        <div className="space-y-4">
          {merchants.length === 0 ? (
            <div className="p-12 rounded-2xl bg-[#110e24] border border-purple-950/60 text-center space-y-3">
              <KeyRound className="w-9 h-9 text-amber-400/70 mx-auto" />
              <p className="text-sm font-bold text-white">No eZ Cash API clients yet</p>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Click &quot;New API Client&quot; to generate a dedicated API Key and Android SMS Webhook URL for your customer&apos;s Telegram bot.
              </p>
              <button
                onClick={() => setCreateOpen(true)}
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black uppercase tracking-wider inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> Create First Client
              </button>
            </div>
          ) : (
            merchants.map((m) => {
              const expired = Boolean(m.expires_at && new Date(m.expires_at).getTime() < Date.now());
              const webhookUrl = `${appOrigin}/api/v1/ezcash/ingest?token=${m.ingest_token}`;
              const isBusy = actingId === m.id;

              return (
                <div
                  key={m.id}
                  className="p-5 sm:p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-4"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-base font-black text-white">{m.name}</h2>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border ${
                            !m.is_active
                              ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                              : expired
                              ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                              : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          }`}
                        >
                          {!m.is_active ? 'Suspended' : expired ? 'Expired' : 'Active'}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-purple-500/15 border border-purple-500/30 text-purple-200 text-[10px] font-mono font-bold">
                          LKR {Number(m.monthly_fee_lkr).toLocaleString()}/mo
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase border ${
                            m.source_mode === 'shared_site_feed'
                              ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                              : 'bg-slate-700/40 border-slate-600/40 text-slate-300'
                          }`}
                        >
                          {m.source_mode === 'shared_site_feed'
                            ? `Site Feed (${siteEzCashNumber})`
                            : 'Own SIM (ShadowPay App)'}
                        </span>
                        <select
                          disabled={isBusy}
                          value={m.plan_channels || 'both'}
                          onChange={(e) =>
                            runMerchantAction(m.id, {
                              action: 'update_merchant',
                              planChannels: e.target.value,
                            })
                          }
                          aria-label={`ShadowPay plan channels for ${m.name}`}
                          className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase border bg-amber-500/15 border-amber-500/40 text-amber-200 focus:outline-none"
                        >
                          <option value="both" className="bg-[#110e24] text-white">Plan: eZ Cash + Bank</option>
                          <option value="ezcash_only" className="bg-[#110e24] text-white">Plan: eZ Cash Only</option>
                          <option value="bank_only" className="bg-[#110e24] text-white">Plan: Bank Only</option>
                        </select>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-slate-400">
                        <span>eZ Cash Number: <b className="text-cyan-300">{m.ezcash_number || siteEzCashNumber}</b></span>
                        <span>Contact: <b className="text-slate-200">{m.owner_contact || '—'}</b></span>
                        <span>
                          Expires:{' '}
                          <b className={expired ? 'text-rose-400' : 'text-emerald-300'}>
                            {m.expires_at ? new Date(m.expires_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Never'}
                          </b>
                        </span>
                        <span>
                          {m.source_mode === 'shared_site_feed' ? 'Live Gateway:' : 'Phone Sync:'}{' '}
                          <b className={m.source_mode === 'shared_site_feed' || m.last_sms_at ? 'text-emerald-400' : 'text-amber-300'}>
                            {m.source_mode === 'shared_site_feed'
                              ? `Connected to ${siteEzCashNumber}`
                              : m.last_sms_at
                              ? new Date(m.last_sms_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
                              : 'Waiting for 1st SMS'}
                          </b>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        disabled={isBusy}
                        onClick={() => runMerchantAction(m.id, { action: 'renew_merchant', days: 30 })}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold flex items-center gap-1"
                      >
                        <CalendarPlus className="w-3.5 h-3.5" /> +30d Renew
                      </button>
                      <button
                        disabled={isBusy}
                        onClick={() => runMerchantAction(m.id, { action: 'toggle_merchant' })}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 border ${
                          m.is_active
                            ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-300'
                            : 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400 text-white'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" /> {m.is_active ? 'Suspend' : 'Activate'}
                      </button>
                      <button
                        onClick={() => {
                          setSelectedMerchantId(m.id);
                          setActiveTab('docs');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-[11px] font-bold flex items-center gap-1"
                      >
                        <Code2 className="w-3.5 h-3.5" /> Setup &amp; Code
                      </button>
                      <button
                        disabled={isBusy}
                        onClick={() =>
                          runMerchantAction(
                            m.id,
                            { action: 'rotate_keys', target: 'both' },
                            'Rotate both API Key and Android Webhook Token? Existing client bot & phone app will need the new keys.'
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/40 text-purple-200 text-[11px] font-bold flex items-center gap-1"
                      >
                        <RotateCw className="w-3.5 h-3.5" /> Rotate
                      </button>
                      <button
                        disabled={isBusy}
                        onClick={() =>
                          runMerchantAction(
                            m.id,
                            { action: 'delete_merchant' },
                            `Delete API client "${m.name}" and all its synced receipts?`
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 text-[11px] font-bold"
                        title="Delete Client"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Customer-Only Partner Portal User Assignment & Manual Verify Toggle */}
                  <div className="p-3.5 rounded-xl bg-[#080711] border border-emerald-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <span className="text-[10px] font-mono uppercase text-emerald-300 font-bold flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5" /> Partner Portal Login (/ezcash-portal)
                      </span>
                      <p className="text-[11px] font-mono text-slate-400">
                        {m.assigned_user_email ? (
                          <>
                            Assigned site user: <b className="text-white">{m.assigned_user_email}</b> — can view, sort, export{m.allow_manual_verify !== false ? ', and manually verify RNs' : ' (read-only)'}.
                          </>
                        ) : (
                          'Assign a registered Shadow Store user so they can log in to their partner portal.'
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <select
                        disabled={isBusy}
                        value={m.assigned_user_id || ''}
                        onChange={(e) => {
                          const uid = e.target.value;
                          const usr = siteUsers.find((u) => u.id === uid) || null;
                          runMerchantAction(m.id, {
                            action: 'assign_user',
                            assignedUserId: usr?.id || null,
                            assignedUserEmail: usr?.email || null,
                          });
                        }}
                        aria-label={`Assign portal user for ${m.name}`}
                        className="w-full sm:w-auto px-3 py-1.5 rounded-lg bg-[#110e24] border border-purple-900/70 text-[11px] font-mono text-white focus:outline-none focus:border-emerald-400 sm:max-w-[260px]"
                      >
                        <option value="">-- No Portal User Assigned --</option>
                        {siteUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.email} ({u.name})
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runMerchantAction(m.id, { action: 'toggle_manual_verify' })}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold flex items-center gap-1 border transition-colors ${
                          m.allow_manual_verify !== false
                            ? 'bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-500/40 text-cyan-300'
                            : 'bg-slate-800/80 hover:bg-slate-700 border-slate-700 text-slate-400'
                        }`}
                        title="Toggle whether this API user can manually verify & claim eZ Cash RNs in /ezcash-portal"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Manual Verify: {m.allow_manual_verify !== false ? 'ON' : 'OFF'}
                      </button>

                      <button
                        type="button"
                        onClick={() => copyText(`portal-${m.id}`, `${appOrigin}/ezcash-portal`)}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-[11px] font-mono font-bold flex items-center gap-1"
                        title="Copy Customer Portal URL"
                      >
                        {copiedKey === `portal-${m.id}` ? <Check className="w-3.5 h-3.5" /> : <ExternalLink className="w-3.5 h-3.5" />}
                        {copiedKey === `portal-${m.id}` ? 'Copied Link' : 'Portal Link'}
                      </button>
                    </div>
                  </div>

                  {/* Credentials Grid */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-2 border-t border-white/[0.06]">
                    <div className="p-3.5 rounded-xl bg-[#080711] border border-purple-950/70 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono uppercase text-amber-300 font-bold">
                          1. Telegram Bot API Key (X-API-Key)
                        </span>
                        <button
                          onClick={() => copyText(`api-${m.id}`, m.api_key)}
                          className="text-[10px] font-mono text-cyan-300 hover:text-cyan-200 flex items-center gap-1"
                        >
                          {copiedKey === `api-${m.id}` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          {copiedKey === `api-${m.id}` ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <code className="block text-[11px] font-mono text-white break-all">{m.api_key}</code>
                    </div>

                    {m.source_mode === 'shared_site_feed' ? (
                      <div className="p-3.5 rounded-xl bg-[#080711] border border-cyan-500/35 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-mono uppercase text-cyan-300 font-bold">
                            2. Connected Live eZ Cash Number (No SMS App Needed)
                          </span>
                          <span className="text-[10px] font-mono text-emerald-400 font-bold">Cross-Site Lock ON</span>
                        </div>
                        <p className="text-[11px] font-mono text-slate-200">
                          Directly uses Shadow Store&apos;s <b className="text-white">{siteEzCashNumber}</b> gateway. Claimed RNs are auto-locked across both this bot and shadowstorelk.com.
                        </p>
                      </div>
                    ) : (
                      <div className="p-3.5 rounded-xl bg-[#080711] border border-purple-950/70 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-mono uppercase text-emerald-300 font-bold">
                            2. Android SMS Forwarder Webhook URL
                          </span>
                          <button
                            onClick={() => copyText(`wh-${m.id}`, webhookUrl)}
                            className="text-[10px] font-mono text-cyan-300 hover:text-cyan-200 flex items-center gap-1"
                          >
                            {copiedKey === `wh-${m.id}` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                            {copiedKey === `wh-${m.id}` ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                        <code className="block text-[11px] font-mono text-slate-200 break-all">{webhookUrl}</code>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                    <div className="flex items-center gap-4">
                      <span>Synced: <b className="text-white">{m.total_ingested}</b></span>
                      <span>Verified: <b className="text-emerald-400">{m.total_verified}</b></span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        disabled={isBusy}
                        onClick={() =>
                          runMerchantAction(m.id, {
                            action: 'update_merchant',
                            sourceMode: m.source_mode === 'shared_site_feed' ? 'sms_forwarder' : 'shared_site_feed',
                          })
                        }
                        className="text-[10px] px-2.5 py-1 rounded-lg bg-[#080711] border border-cyan-500/30 hover:border-cyan-400 text-cyan-300"
                      >
                        Switch to {m.source_mode === 'shared_site_feed' ? 'Own SIM (SMS App)' : `Site Feed (${siteEzCashNumber})`}
                      </button>
                      {m.source_mode === 'sms_forwarder' && (
                        <button
                          disabled={isBusy}
                          onClick={() =>
                            runMerchantAction(m.id, {
                              action: 'update_merchant',
                              allowAnySender: !m.allow_any_sender,
                            })
                          }
                          className="text-[10px] px-2.5 py-1 rounded-lg bg-[#080711] border border-white/10 hover:border-cyan-500/40 text-slate-300"
                        >
                          SMS Sender Filter: <b className={m.allow_any_sender ? 'text-amber-300' : 'text-emerald-300'}>{m.allow_any_sender ? 'Any Sender (Test)' : 'Strict eZCash/Dialog'}</b>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: LIVE SYNCED SMS RECEIPTS */}
      {activeTab === 'receipts' && (
        <div className="rounded-2xl bg-[#110e24] border border-purple-950/60 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-purple-950/50 flex flex-col md:flex-row gap-3 justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={receiptSearch}
                onChange={(e) => setReceiptSearch(e.target.value)}
                placeholder="Search by RN, payer number, or reference..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/60"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <select
                value={receiptMerchantFilter}
                onChange={(e) => setReceiptMerchantFilter(e.target.value)}
                className="px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-slate-200"
              >
                <option value="all">All Clients</option>
                {merchants.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>

              <select
                value={receiptStatusFilter}
                onChange={(e) => setReceiptStatusFilter(e.target.value)}
                className="px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-slate-200"
              >
                <option value="all">All Statuses</option>
                <option value="unclaimed">Unclaimed</option>
                <option value="claimed">Claimed</option>
                <option value="revoked">Revoked</option>
              </select>
            </div>
          </div>

          {filteredReceipts.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <Activity className="w-8 h-8 text-slate-600 mx-auto" />
              <p className="text-sm font-bold text-slate-300">No eZ Cash SMS receipts synced yet</p>
              <p className="text-xs text-slate-500">Use the &quot;Live SMS &amp; Verify Tester&quot; tab to simulate an incoming Dialog eZ Cash SMS right now.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#0b0918] border-b border-purple-950/50 text-[10px] font-mono uppercase text-slate-400">
                    <th className="py-3 px-4">RN / Trx ID</th>
                    <th className="py-3 px-4">Client</th>
                    <th className="py-3 px-4">Amount</th>
                    <th className="py-3 px-4">Payer &amp; SMS</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-purple-950/40 text-xs">
                  {filteredReceipts.map((r) => {
                    const merch = merchantMap.get(r.merchant_id);
                    return (
                      <tr key={r.id} className="hover:bg-[#17132f]/60">
                        <td className="py-3.5 px-4 font-mono">
                          <div className="font-bold text-amber-300">{r.trx_id}</div>
                          <div className="text-[10px] text-slate-500">
                            {new Date(r.sms_received_at).toLocaleString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-bold text-white">{merch?.name || 'Unknown'}</td>
                        <td className="py-3.5 px-4 font-mono font-bold text-emerald-400">
                          LKR {Number(r.amount).toFixed(2)}
                        </td>
                        <td className="py-3.5 px-4 max-w-xs">
                          <div className="font-mono text-cyan-300">{r.sender_phone || '—'} <span className="text-slate-500">({r.sms_sender || 'SMS'})</span></div>
                          <div className="text-[10px] text-slate-400 truncate" title={r.raw_message || ''}>
                            {r.raw_message}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border ${
                              r.status === 'claimed'
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                : r.status === 'unclaimed'
                                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                                : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                            }`}
                          >
                            {r.status}
                          </span>
                          {r.claimed_by_ref && (
                            <div className="text-[10px] font-mono text-slate-400 mt-1">Ref: {r.claimed_by_ref}</div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right space-x-1.5">
                          {r.status !== 'unclaimed' && (
                            <button
                              disabled={actingId === r.id}
                              onClick={() => handleReceiptStatus(r.id, 'unclaimed')}
                              className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-[10px] font-bold"
                            >
                              Reset Unclaimed
                            </button>
                          )}
                          {r.status !== 'revoked' && (
                            <button
                              disabled={actingId === r.id}
                              onClick={() => handleReceiptStatus(r.id, 'revoked')}
                              className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-[10px] font-bold"
                            >
                              Revoke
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

      {/* TAB 3: LIVE SIMULATOR & VERIFY TESTER */}
      {activeTab === 'simulator' && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-[#110e24] border border-purple-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="text-xs font-bold text-slate-300">Testing Target Client:</span>
            <select
              value={selectedMerchantId}
              onChange={(e) => setSelectedMerchantId(e.target.value)}
              className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-white sm:min-w-[240px]"
            >
              {merchants.length === 0 && <option value="">Create an API client first</option>}
              {merchants.map((m) => (
                <option key={m.id} value={m.id}>{m.name} ({m.ezcash_number || 'No SIM set'})</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Step 1: Simulate Incoming Android SMS */}
            <div className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-4">
              <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-emerald-400" /> 1. Simulate Android Forwarded SMS
              </h2>
              <div className="space-y-3">
                <div>
                  <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1">SMS Sender Name</label>
                  <input
                    type="text"
                    value={simSender}
                    onChange={(e) => setSimSender(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1">SMS Text Body</label>
                  <textarea
                    rows={3}
                    value={simSmsText}
                    onChange={(e) => setSimSmsText(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-xs font-mono text-white"
                  />
                </div>
                <button
                  onClick={handleSimulateSms}
                  disabled={simulating || !selectedMerchantId}
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {simulating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  Simulate Incoming eZ Cash SMS
                </button>
              </div>
              {simOutput && (
                <pre className="p-3.5 rounded-xl bg-[#080711] border border-white/[0.08] text-[11px] font-mono text-emerald-300 overflow-x-auto">
                  {JSON.stringify(simOutput, null, 2)}
                </pre>
              )}
            </div>

            {/* Step 2: Simulate Telegram Bot Verify Call */}
            <div className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-4">
              <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-400" /> 2. Simulate Telegram Bot Verify Call
              </h2>
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1">RN / Transaction ID</label>
                    <input
                      type="text"
                      value={testTrxId}
                      onChange={(e) => setTestTrxId(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-xs font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1">Expected Amount (Optional LKR)</label>
                    <input
                      type="number"
                      value={testExpectedAmt}
                      onChange={(e) => setTestExpectedAmt(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-xs font-mono text-white"
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={testDryRun}
                    onChange={(e) => setTestDryRun(e.target.checked)}
                    className="rounded border-purple-700"
                  />
                  Dry-run only (check without locking as claimed)
                </label>
                <button
                  onClick={handleTestVerify}
                  disabled={verifying || !selectedMerchantId}
                  className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {verifying ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                  Run /api/v1/ezcash/verify
                </button>
              </div>
              {verifyOutput && (
                <pre className="p-3.5 rounded-xl bg-[#080711] border border-white/[0.08] text-[11px] font-mono text-cyan-300 overflow-x-auto">
                  {JSON.stringify(verifyOutput, null, 2)}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: CLIENT SETUP GUIDE & TELEGRAM BOT CODE */}
      {activeTab === 'docs' && (
        <div className="space-y-6">
          <div className="p-4 rounded-xl bg-[#110e24] border border-purple-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="text-xs font-bold text-slate-300">Auto-Fill Credentials For Client:</span>
            <select
              value={selectedMerchantId}
              onChange={(e) => setSelectedMerchantId(e.target.value)}
              className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-white sm:min-w-[240px]"
            >
              {merchants.length === 0 && <option value="">Placeholder Credentials (No Clients Yet)</option>}
              {merchants.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </div>

          {/* Part 1: Connection Mode Overview */}
          {(!selectedMerchant || selectedMerchant.source_mode === 'shared_site_feed') ? (
            <div className="p-6 rounded-2xl bg-[#110e24] border border-emerald-500/35 space-y-3">
              <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" /> Step 1: Connected Directly to Shadow Store eZ Cash ({siteEzCashNumber})
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                This API key is linked directly to Shadow Store&apos;s live <b className="text-white">{siteEzCashNumber}</b> eZ Cash verification feed. <b className="text-emerald-300">No Android SMS forwarder app is required.</b> Customers simply send eZ Cash to <code className="text-cyan-300">{siteEzCashNumber}</code> and enter their RN number in the Telegram bot.
              </p>
              <div className="p-3.5 rounded-xl bg-[#080711] border border-white/[0.08] text-[11px] font-mono text-slate-300 space-y-1">
                <p>• <b className="text-emerald-300">Cross-Site Double-Claim Lock:</b> Every RN verified via this API is locked in <code className="text-amber-300">ezcash_transactions</code> so it can never be reused on shadowstorelk.com or another bot.</p>
                <p>• <b className="text-cyan-300">Status Endpoint:</b> <code>GET {appOrigin}/api/v1/ezcash/status</code> (with <code>X-API-Key</code> header)</p>
              </div>
            </div>
          ) : (
            <div className="p-6 rounded-2xl bg-[#110e24] border border-emerald-500/30 space-y-4">
              <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-emerald-400" /> Step 1: Free Android SMS Forwarder Setup (Client&apos;s Phone)
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                Recommended 100% Free &amp; Open-Source Android Apps: <b>Incoming SMS to URL Forwarder</b> (GitHub: <code className="text-cyan-300">bogkonstantin/android_income_sms_gateway_webhook</code>) or <b>SMS-Forwarder</b> on Google Play (<code className="text-cyan-300">ronylicha/SMS-Forwarder</code>).
              </p>
              <div className="p-4 rounded-xl bg-[#080711] border border-white/[0.08] space-y-2 text-xs font-mono">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-emerald-300 font-bold">Webhook URL (Method: POST, JSON):</span>
                  <button
                    onClick={() => copyText('doc-wh', activeWebhookUrl)}
                    className="text-cyan-300 hover:text-cyan-200 flex items-center gap-1"
                  >
                    {copiedKey === 'doc-wh' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedKey === 'doc-wh' ? 'Copied' : 'Copy URL'}
                  </button>
                </div>
                <code className="block text-white break-all">{activeWebhookUrl}</code>
                <div className="pt-2 text-slate-400 text-[11px] space-y-1">
                  <p>• Sender Filter: <b className="text-white">eZCash</b> (or leave `*` — our server auto-ignores non-eZ Cash &amp; outgoing SMS)</p>
                  <p>• JSON Template: <code className="text-amber-300">{`{"from":"%from%","text":"%text%","receivedStamp":%receivedStamp%}`}</code></p>
                  <p>• Disable Android Battery Optimization for the SMS app so it stays online 24/7.</p>
                </div>
              </div>
            </div>
          )}

          {/* Part 2: Telegram Bot Code */}
          <div className="p-6 rounded-2xl bg-[#110e24] border border-cyan-500/30 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                <Code2 className="w-4 h-4 text-cyan-400" /> Step 2: Telegram Bot Integration Code
              </h2>
              <div className="flex items-center gap-2">
                {(['python', 'nodejs', 'curl'] as const).map((lang) => (
                  <button
                    key={lang}
                    onClick={() => setCodeLang(lang)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-mono font-bold uppercase border ${
                      codeLang === lang
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                        : 'bg-[#080711] border-white/10 text-slate-400'
                    }`}
                  >
                    {lang}
                  </button>
                ))}
                <button
                  onClick={() =>
                    copyText(
                      'code-snippet',
                      codeLang === 'python' ? pythonSnippet : codeLang === 'nodejs' ? nodejsSnippet : curlSnippet
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1"
                >
                  {copiedKey === 'code-snippet' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'code-snippet' ? 'Copied' : 'Copy Code'}
                </button>
              </div>
            </div>

            <pre className="p-4 rounded-xl bg-[#080711] border border-white/[0.08] text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
              {codeLang === 'python' ? pythonSnippet : codeLang === 'nodejs' ? nodejsSnippet : curlSnippet}
            </pre>
          </div>
        </div>
      )}

      {/* CREATE CLIENT MODAL */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={() => setCreateOpen(false)}
        >
          <form
            onSubmit={handleCreateMerchant}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#110e24] border border-amber-500/40 p-5 sm:p-6 space-y-4 shadow-2xl max-h-[90dvh] overflow-y-auto my-auto"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black text-white uppercase tracking-wider">Create New eZ Cash API Client</h2>
              <button type="button" onClick={() => setCreateOpen(false)} className="text-slate-400 hover:text-white">
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1">Client / Telegram Bot Name *</label>
                <input
                  required
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Alpha TopUp Telegram Bot"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-white"
                />
              </div>

              <div>
                <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1.5">ShadowPay Channels Plan *</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'both', title: 'eZ Cash + Bank', sub: 'Full Gateway' },
                    { id: 'ezcash_only', title: 'eZ Cash Only', sub: 'RN Verify' },
                    { id: 'bank_only', title: 'Bank Only', sub: 'Ref + Amount' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setNewPlanChannels(opt.id as MerchantPlanChannels)}
                      className={`p-2 rounded-xl border text-left transition-all ${
                        newPlanChannels === opt.id
                          ? 'bg-emerald-500/15 border-emerald-400 text-white'
                          : 'bg-[#080711] border-purple-950/70 text-slate-400'
                      }`}
                    >
                      <div className="font-bold text-[11px]">{opt.title}</div>
                      <div className="text-[9px] text-emerald-300">{opt.sub}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1.5">eZ Cash Number Source *</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewSourceMode('shared_site_feed')}
                    className={`p-2.5 rounded-xl border text-left transition-all ${
                      newSourceMode === 'shared_site_feed'
                        ? 'bg-cyan-500/15 border-cyan-400 text-white'
                        : 'bg-[#080711] border-purple-950/70 text-slate-400'
                    }`}
                  >
                    <div className="font-bold text-[11px]">Our Site ({siteEzCashNumber})</div>
                    <div className="text-[10px] text-cyan-300">No SMS app needed</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewSourceMode('sms_forwarder')}
                    className={`p-2.5 rounded-xl border text-left transition-all ${
                      newSourceMode === 'sms_forwarder'
                        ? 'bg-amber-500/15 border-amber-400 text-white'
                        : 'bg-[#080711] border-purple-950/70 text-slate-400'
                    }`}
                  >
                    <div className="font-bold text-[11px]">Separate Client SIM</div>
                    <div className="text-[10px] text-amber-300">Via Android SMS app</div>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1">
                    {newSourceMode === 'shared_site_feed' ? 'Connected eZ Cash Number' : "Client's eZ Cash Number"}
                  </label>
                  <input
                    type="text"
                    disabled={newSourceMode === 'shared_site_feed'}
                    value={newSourceMode === 'shared_site_feed' ? siteEzCashNumber : newNumber}
                    onChange={(e) => setNewNumber(e.target.value)}
                    placeholder="0771234567"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 font-mono text-white disabled:opacity-70"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1">WhatsApp / Telegram</label>
                  <input
                    type="text"
                    value={newContact}
                    onChange={(e) => setNewContact(e.target.value)}
                    placeholder="@username / 077..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1">Monthly Fee (LKR)</label>
                  <input
                    type="number"
                    min={0}
                    value={newFee}
                    onChange={(e) => setNewFee(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1">Initial Validity (Days)</label>
                  <input
                    type="number"
                    min={0}
                    value={newDays}
                    onChange={(e) => setNewDays(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 font-mono text-white"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1">
                  Assign Shadow Store User for Portal Access (Optional)
                </label>
                <select
                  value={newAssignedUserId}
                  onChange={(e) => setNewAssignedUserId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 font-mono text-white"
                >
                  <option value="">-- Assign later --</option>
                  {siteUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.email} ({u.name})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1">Notes (Optional)</label>
                <input
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Setup fee paid via bank transfer..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-white"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              {creating ? 'Generating Keys...' : 'Generate API Key & Webhook'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
