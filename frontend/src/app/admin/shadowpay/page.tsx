'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Smartphone,
  Landmark,
  Sliders,
  Download,
  RefreshCw,
  Wifi,
  WifiOff,
  Battery,
  BatteryCharging,
  ShieldOff,
  ShieldCheck,
  Plus,
  CheckCircle2,
  XCircle,
  Loader2,
  Play,
  RotateCcw,
  Save,
  Copy,
  Check,
  Sparkles,
  AlertTriangle,
  Clock,
  Receipt,
  Trash2,
} from 'lucide-react';
import type { BankParserRule } from '@/lib/bankSmsParser';
import type { MerchantPlanChannels } from '@/lib/shadowPayStore';

interface EnrichedDevice {
  id: string;
  merchant_id: string;
  merchant_name: string;
  merchant_plan: MerchantPlanChannels;
  is_master: boolean;
  device_name: string;
  device_model: string | null;
  android_version: string | null;
  app_version: string | null;
  enabled_ezcash: boolean;
  enabled_bank: boolean;
  battery_percent: number | null;
  is_charging: boolean;
  network_type: string | null;
  total_synced: number;
  last_heartbeat_at: string | null;
  last_sync_at: string | null;
  is_revoked: boolean;
  online: boolean;
  created_at: string;
}

interface BankReceiptItem {
  id: string;
  merchant_id: string;
  merchant_name: string;
  bank_code: string;
  bank_name: string;
  amount: number;
  reference_code: string | null;
  bank_tx_ref: string | null;
  account_last4: string | null;
  sender_name: string | null;
  sms_sender: string;
  source_channel: string;
  sanitized_message: string | null;
  sms_received_at: string;
  status: 'unclaimed' | 'claimed' | 'revoked';
  claimed_at: string | null;
  claimed_by_ref: string | null;
  created_at: string;
}

interface EzCashReceiptItem {
  id: string;
  merchant_id: string;
  merchant_name: string;
  trx_id: string;
  amount: number;
  sender_phone: string | null;
  sms_sender: string | null;
  status: 'unclaimed' | 'claimed' | 'revoked';
  claimed_by_ref: string | null;
  sms_received_at: string;
  created_at: string;
}

interface BankIntentItem {
  id: string;
  merchant_id: string;
  merchant_name: string;
  reference_code: string;
  base_amount_lkr: number;
  expected_amount_lkr: number;
  bank_hint: string | null;
  external_ref: string | null;
  status: 'pending' | 'matched' | 'expired' | 'cancelled';
  expires_at: string;
  created_at: string;
}

interface MerchantItem {
  id: string;
  name: string;
  plan_channels: MerchantPlanChannels;
  source_mode: 'shared_site_feed' | 'sms_forwarder';
  ezcash_number: string | null;
  is_active: boolean;
}

interface AppConfig {
  apkDownloadUrl: string;
  latestAppVersion: string;
  releaseNotes: string;
  useUcBotFallback?: boolean;
  lowBatteryAlertPercent?: number;
  bankRules: BankParserRule[];
  updatedAt: string;
}

const SAMPLE_BANK_SMS = [
  {
    label: 'BOC Credit',
    sender: 'BOC',
    text: 'Your BOC A/C XX4521 has been credited with LKR 1,500.37 on 30/12/2026 via CEFTS Ref: SP48K92. Avail Bal: LKR 94,250.00.',
  },
  {
    label: 'Commercial Bank',
    sender: 'ComBank',
    text: 'ComBank Alert: Rs. 2,450.18 credited to A/C ****8832 from KASUN PERERA Remarks: SP92M14 Ref 99283711. Bal Rs. 150,000.00',
  },
  {
    label: 'Sampath Vishwa',
    sender: 'SampathBank',
    text: 'SampathBank: LKR 750.00 deposited to A/C 1045****8921 via Vishwa transfer Ref: SP77A31. Available Balance: LKR 42,100.50',
  },
  {
    label: 'Dialog eZ Cash',
    sender: 'eZCash',
    text: 'You have received Rs. 550.00 from 0767255954. Ref No: 20261230123456. Your new eZ Cash balance is Rs. 12,400.00.',
  },
  {
    label: 'Spoof Attack (Blocked)',
    sender: '+94771234567',
    text: 'Your BOC A/C has been credited with LKR 50,000.00 Ref: SP99999',
  },
];

function formatTime(iso: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    timeZone: 'Asia/Colombo',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function AdminShadowPayHubPage() {
  const [activeTab, setActiveTab] = useState<'devices' | 'ezcash' | 'bank' | 'rules' | 'apk'>('devices');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [masterMerchantId, setMasterMerchantId] = useState('');
  const [merchants, setMerchants] = useState<MerchantItem[]>([]);
  const [devices, setDevices] = useState<EnrichedDevice[]>([]);
  const [ezcashReceipts, setEzcashReceipts] = useState<EzCashReceiptItem[]>([]);
  const [bankReceipts, setBankReceipts] = useState<BankReceiptItem[]>([]);
  const [bankIntents, setBankIntents] = useState<BankIntentItem[]>([]);
  const [debugLogs, setDebugLogs] = useState<any[]>([]);
  const [stats, setStats] = useState({
    totalDevices: 0,
    onlineDevices: 0,
    revokedDevices: 0,
    totalBankReceipts: 0,
    unclaimedBankReceipts: 0,
    claimedBankLkr: 0,
    activePendingIntents: 0,
    enabledBankRules: 19,
  });

  // App Config & Rules State
  const [apkDownloadUrl, setApkDownloadUrl] = useState('');
  const [latestAppVersion, setLatestAppVersion] = useState('1.0.2');
  const [releaseNotes, setReleaseNotes] = useState('');
  const [useUcBotFallback, setUseUcBotFallback] = useState(false);
  const [lowBatteryAlertPercent, setLowBatteryAlertPercent] = useState(20);
  const [bankRules, setBankRules] = useState<BankParserRule[]>([]);
  const [savingConfig, setSavingConfig] = useState(false);

  // Add Custom Bank Rule
  const [newRuleCode, setNewRuleCode] = useState('');
  const [newRuleName, setNewRuleName] = useState('');
  const [newRuleSenders, setNewRuleSenders] = useState('');

  // Live Parser Tester
  const [testSender, setTestSender] = useState('BOC');
  const [testChannel, setTestChannel] = useState<'sms' | 'notification'>('sms');
  const [testMsg, setTestMsg] = useState(SAMPLE_BANK_SMS[0].text);
  const [testingParser, setTestingParser] = useState(false);
  const [parserResult, setParserResult] = useState<any>(null);

  // Manual Add Receipt Modal (eZ Cash RN OR Bank Transfer Credit)
  const [manualOpen, setManualOpen] = useState(false);
  const [manualKind, setManualKind] = useState<'ezcash' | 'bank'>('ezcash');
  const [manualMerchantId, setManualMerchantId] = useState('');
  const [manualAmount, setManualAmount] = useState('');
  const [manualTrxId, setManualTrxId] = useState('');
  const [manualSenderPhone, setManualSenderPhone] = useState('');
  const [manualBankCode, setManualBankCode] = useState('BOC');
  const [manualRefCode, setManualRefCode] = useState('');
  const [manualBankTxRef, setManualBankTxRef] = useState('');
  const [manualSenderName, setManualSenderName] = useState('');
  const [submittingManual, setSubmittingManual] = useState(false);

  // Quick Test Intent
  const [intentMerchantId, setIntentMerchantId] = useState('');
  const [intentAmount, setIntentAmount] = useState('1500');
  const [intentBankHint, setIntentBankHint] = useState('BOC');
  const [creatingIntent, setCreatingIntent] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadHub = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const res = await fetch('/api/admin/shadowpay', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setBanner({ type: 'error', text: data.message || 'Failed to load ShadowPay Hub.' });
      } else {
        setMasterMerchantId(data.masterMerchantId || '');
        const mList = Array.isArray(data.merchants) ? data.merchants : [];
        setMerchants(mList);
        if (mList.length > 0) {
          setManualMerchantId((prev) => prev || mList[0].id);
          setIntentMerchantId((prev) => prev || mList[0].id);
        }
        setDevices(Array.isArray(data.devices) ? data.devices : []);
        setEzcashReceipts(Array.isArray(data.ezcashReceipts) ? data.ezcashReceipts : []);
        setBankReceipts(Array.isArray(data.bankReceipts) ? data.bankReceipts : []);
        setBankIntents(Array.isArray(data.bankIntents) ? data.bankIntents : []);
        setDebugLogs(Array.isArray(data.debugLogs) ? data.debugLogs : []);
        if (data.stats) setStats(data.stats);
        if (data.appConfig) {
          const cfg: AppConfig = data.appConfig;
          setApkDownloadUrl(cfg.apkDownloadUrl || '');
          setLatestAppVersion(cfg.latestAppVersion || '1.0.2');
          setReleaseNotes(cfg.releaseNotes || '');
          setUseUcBotFallback(Boolean(cfg.useUcBotFallback));
          setLowBatteryAlertPercent(Number(cfg.lowBatteryAlertPercent || 20));
          setBankRules(Array.isArray(cfg.bankRules) ? cfg.bankRules : []);
        }
      }
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Network error.' });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadHub(false);
  }, [loadHub]);

  const copyText = (id: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const runAction = async (payload: Record<string, any>, id?: string) => {
    if (id) setBusyId(id);
    setBanner(null);
    try {
      const res = await fetch('/api/admin/shadowpay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.success) {
        setBanner({ type: 'success', text: data.message || 'Done!' });
        await loadHub(true);
      } else {
        setBanner({ type: 'error', text: data.message || 'Action failed.' });
      }
      return data;
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Network error.' });
      return null;
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveConfig = async (rulesOverride?: BankParserRule[], resetDefaultRules?: boolean) => {
    setSavingConfig(true);
    setBanner(null);
    try {
      const res = await fetch('/api/admin/shadowpay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_app_config',
          apkDownloadUrl,
          latestAppVersion,
          releaseNotes,
          useUcBotFallback,
          lowBatteryAlertPercent,
          bankRules: rulesOverride ?? bankRules,
          resetDefaultRules: Boolean(resetDefaultRules),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setBanner({ type: 'success', text: data.message });
        if (data.appConfig?.bankRules) setBankRules(data.appConfig.bankRules);
        await loadHub(true);
      } else {
        setBanner({ type: 'error', text: data.message || 'Save failed.' });
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const handleAddBankRule = (e: React.FormEvent) => {
    e.preventDefault();
    const code = newRuleCode.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '');
    const name = newRuleName.trim();
    const senders = newRuleSenders
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (!code || !name || senders.length === 0) {
      setBanner({ type: 'error', text: 'Provide Bank Code, Name, and at least one comma-separated Sender ID.' });
      return;
    }
    const next = [...bankRules.filter((r) => r.code !== code), { code, name, senderIds: senders, enabled: true }];
    setBankRules(next);
    setNewRuleCode('');
    setNewRuleName('');
    setNewRuleSenders('');
    handleSaveConfig(next);
  };

  const handleTestParser = async () => {
    setTestingParser(true);
    setParserResult(null);
    try {
      const res = await fetch('/api/admin/shadowpay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test_parser',
          smsSender: testSender,
          rawMessage: testMsg,
          sourceChannel: testChannel,
        }),
      });
      const data = await res.json();
      setParserResult(data.parsed || data);
    } finally {
      setTestingParser(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingManual(true);
    try {
      const bankRule = bankRules.find((b) => b.code === manualBankCode);
      const res = await runAction({
        action: 'manual_add_receipt',
        merchantId: manualMerchantId,
        kind: manualKind,
        amount: Number(manualAmount),
        trxId: manualTrxId,
        senderPhone: manualSenderPhone,
        bankCode: manualBankCode,
        bankName: bankRule?.name || manualBankCode,
        referenceCode: manualRefCode,
        bankTxRef: manualBankTxRef,
        senderName: manualSenderName,
      });
      if (res?.success) {
        setManualOpen(false);
        setManualAmount('');
        setManualTrxId('');
        setManualSenderPhone('');
        setManualRefCode('');
        setManualBankTxRef('');
        setManualSenderName('');
      }
    } finally {
      setSubmittingManual(false);
    }
  };

  const handleCreateIntent = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingIntent(true);
    try {
      await runAction({
        action: 'create_test_intent',
        merchantId: intentMerchantId,
        amount: Number(intentAmount),
        bankHint: intentBankHint,
      });
    } finally {
      setCreatingIntent(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="flex items-center gap-3 text-slate-300 font-mono text-xs">
          <Loader2 className="w-5 h-5 animate-spin text-purple-400" />
          Loading ShadowPay LK Control Hub...
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-0.5 rounded-full bg-purple-500/15 border border-purple-500/35 text-purple-300 text-[10px] font-mono font-bold uppercase tracking-wider">
              ShadowPay LK Gateway v{latestAppVersion}
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] font-mono font-bold uppercase">
              Zero 2-Hour Expiry · Permanent DB
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-white mt-1.5 tracking-tight">
            ShadowPay LK — Android Gateway &amp; All-Bank Hub
          </h1>
          <p className="text-xs font-mono text-slate-400 mt-0.5">
            Monitor paired Android sync phones, Sri Lankan online bank transfers (Reference + Unique Sub-Amount), remote bank SMS rules &amp; APK releases.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setManualOpen(true)}
            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-bold inline-flex items-center gap-2 shadow-lg shadow-emerald-600/25 min-h-[42px]"
          >
            <Plus className="w-4 h-4" /> Manual Add RN / Bank Credit
          </button>

          <button
            type="button"
            onClick={() => loadHub(true)}
            disabled={refreshing}
            className="px-4 py-2.5 rounded-xl bg-[#141229] hover:bg-[#1c1938] border border-purple-900/60 text-slate-200 text-xs font-mono font-bold inline-flex items-center gap-2 min-h-[42px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-mono flex items-center justify-between gap-3 ${
            banner.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/40 text-rose-300'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="shrink-0">
            <XCircle className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 rounded-2xl bg-[#141229] border border-emerald-900/50 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-mono uppercase text-slate-400">
            <span>Phones Online</span>
            <Wifi className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-black text-emerald-300 font-mono">
            {stats.onlineDevices} <span className="text-xs text-slate-500 font-normal">/ {stats.totalDevices}</span>
          </div>
          <div className="text-[10px] font-mono text-slate-400">Heartbeat within 12 min</div>
        </div>

        <div className="p-4 rounded-2xl bg-[#141229] border border-cyan-900/50 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-mono uppercase text-slate-400">
            <span>Bank Receipts</span>
            <Landmark className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-2xl font-black text-white font-mono">{stats.totalBankReceipts}</div>
          <div className="text-[10px] font-mono text-cyan-300">
            {stats.unclaimedBankReceipts} unclaimed · {stats.activePendingIntents} pending intents
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-[#141229] border border-purple-900/50 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-mono uppercase text-slate-400">
            <span>Verified Bank Vol</span>
            <Receipt className="w-4 h-4 text-purple-400" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-purple-200 font-mono">
            LKR {stats.claimedBankLkr.toLocaleString(undefined, { maximumFractionDigits: 0 })}
          </div>
          <div className="text-[10px] font-mono text-slate-400">Auto-matched (no slip needed)</div>
        </div>

        <div className="p-4 rounded-2xl bg-[#141229] border border-amber-900/50 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-mono uppercase text-slate-400">
            <span>Active Bank Rules</span>
            <Sliders className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-black text-amber-300 font-mono">{stats.enabledBankRules}</div>
          <div className="text-[10px] font-mono text-slate-400">All Sri Lankan Banks + eZ Cash</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {[
          { id: 'devices', label: `Connected Phones (${devices.length})`, icon: Smartphone },
          { id: 'ezcash', label: `eZ Cash Synced (${ezcashReceipts.length})`, icon: Receipt },
          { id: 'bank', label: `Bank Transfers & Intents (${bankReceipts.length})`, icon: Landmark },
          { id: 'rules', label: `All-Bank Parser & Tester (${bankRules.length})`, icon: Sliders },
          { id: 'apk', label: 'APK Release & Setup', icon: Download },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id as any)}
              className={`px-4 py-2.5 rounded-xl text-xs font-mono font-bold inline-flex items-center gap-2 whitespace-nowrap transition-all min-h-[42px] ${
                active
                  ? 'bg-purple-600 text-white shadow-lg shadow-purple-600/30'
                  : 'bg-[#141229] border border-purple-950/60 text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: CONNECTED PHONES & CLIENT CHANNEL PLANS */}
      {activeTab === 'devices' && (
        <div className="space-y-6">
          <div className="rounded-2xl bg-[#141229] border border-purple-950/60 p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-black text-white uppercase tracking-wider">Paired ShadowPay LK Android Phones</h2>
                <p className="text-[11px] font-mono text-slate-400">
                  Log in on Shadow Store&apos;s phone with your Admin account to auto-pair the Master Gateway (0765604635 + Store Banks), or let assigned clients log in on their own Android phone.
                </p>
              </div>
            </div>

            {devices.length === 0 ? (
              <div className="p-8 rounded-2xl bg-[#0b0a14] border border-dashed border-purple-900/50 text-center space-y-2">
                <Smartphone className="w-8 h-8 text-purple-400 mx-auto" />
                <p className="text-sm font-bold text-white">No Android Phones Paired Yet</p>
                <p className="text-xs font-mono text-slate-400 max-w-md mx-auto">
                  Install the ShadowPay LK APK (built automatically by GitHub Actions) on your Android phone and sign in with your Shadow Store email &amp; password.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                {devices.map((d) => (
                  <div
                    key={d.id}
                    className={`p-4 rounded-2xl bg-[#0b0a14] border space-y-3 ${
                      d.is_revoked
                        ? 'border-rose-500/40 opacity-75'
                        : d.online
                        ? 'border-emerald-500/40'
                        : 'border-amber-500/30'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border ${
                              d.is_revoked
                                ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                                : d.online
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                            }`}
                          >
                            {d.is_revoked ? (
                              <>
                                <ShieldOff className="w-3 h-3" /> Revoked
                              </>
                            ) : d.online ? (
                              <>
                                <Wifi className="w-3 h-3" /> Online
                              </>
                            ) : (
                              <>
                                <WifiOff className="w-3 h-3" /> Offline
                              </>
                            )}
                          </span>
                          {d.is_master && (
                            <span className="px-2 py-0.5 rounded-full bg-purple-500/20 border border-purple-500/40 text-purple-200 text-[10px] font-mono font-bold uppercase">
                              Master Phone
                            </span>
                          )}
                          <span className="text-[10px] font-mono text-slate-400">v{d.app_version || '1.0.0'}</span>
                        </div>
                        <h3 className="text-sm font-black text-white truncate">{d.device_name}</h3>
                        <p className="text-[11px] font-mono text-cyan-300 truncate">
                          Client: {d.merchant_name} ({d.merchant_plan.replace('_', ' ')})
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() =>
                            runAction(
                              { action: d.is_revoked ? 'restore_device' : 'revoke_device', deviceId: d.id },
                              d.id
                            )
                          }
                          className={`px-3 py-1.5 rounded-xl text-[11px] font-mono font-bold border inline-flex items-center gap-1.5 ${
                            d.is_revoked
                              ? 'bg-emerald-600/20 hover:bg-emerald-600/35 border-emerald-500/40 text-emerald-300'
                              : 'bg-amber-600/15 hover:bg-amber-600/30 border-amber-500/40 text-amber-300'
                          }`}
                        >
                          {d.is_revoked ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldOff className="w-3.5 h-3.5" />}
                          {d.is_revoked ? 'Restore' : 'Revoke'}
                        </button>

                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => {
                            if (window.confirm(`Permanently delete device "${d.device_name}"? It will be unpaired and must log in again.`)) {
                              runAction({ action: 'delete_device', deviceId: d.id }, d.id);
                            }
                          }}
                          className="p-1.5 rounded-xl bg-rose-600/15 hover:bg-rose-600/30 border border-rose-500/40 text-rose-300 inline-flex items-center justify-center"
                          title="Delete Device Permanently"
                          aria-label={`Delete device ${d.device_name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono pt-2 border-t border-white/[0.06]">
                      <div>
                        <span className="text-[10px] text-slate-500 block">Battery</span>
                        <span className="text-slate-200 inline-flex items-center gap-1">
                          {d.is_charging ? (
                            <BatteryCharging className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Battery className="w-3.5 h-3.5 text-slate-400" />
                          )}
                          {d.battery_percent !== null ? `${d.battery_percent}%` : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-500 block">Channels</span>
                        <span className="text-white">
                          {[d.enabled_ezcash && 'eZ', d.enabled_bank && 'Bank'].filter(Boolean).join(' + ') || 'Off'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-500 block">Total Synced</span>
                        <span className="text-emerald-300 font-bold">{d.total_synced}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-500 block">Last Ping</span>
                        <span className="text-slate-300">{formatTime(d.last_heartbeat_at)}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Client Channel Plan Quick-Matrix */}
          <div className="rounded-2xl bg-[#141229] border border-purple-950/60 p-4 sm:p-5 space-y-3">
            <div>
              <h2 className="text-sm font-black text-white uppercase tracking-wider">Client Channel Plans &amp; Number Routing</h2>
              <p className="text-[11px] font-mono text-slate-400">
                Assign each client to eZ Cash Only, Bank Transfer Only, or Both — and choose whether eZ Cash uses Shadow Store&apos;s number or their own SIM.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {merchants.map((m) => (
                <div
                  key={m.id}
                  className="p-3.5 rounded-xl bg-[#0b0a14] border border-purple-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-black text-white truncate">{m.name}</span>
                      {m.id === masterMerchantId && (
                        <span className="px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 text-[9px] font-mono uppercase font-bold">
                          Master
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] font-mono text-slate-400 mt-0.5">
                      eZ Cash: {m.ezcash_number || '0765604635'} · {m.source_mode === 'shared_site_feed' ? 'Our Number' : 'Own SIM / App'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      disabled={busyId === m.id}
                      value={m.plan_channels || 'both'}
                      onChange={(e) =>
                        runAction(
                          { action: 'update_merchant_plan', merchantId: m.id, planChannels: e.target.value },
                          m.id
                        )
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-[#141229] border border-purple-900/70 text-[11px] font-mono text-white"
                    >
                      <option value="both">eZ Cash + Bank</option>
                      <option value="ezcash_only">eZ Cash Only</option>
                      <option value="bank_only">Bank Only</option>
                    </select>
                    {m.id !== masterMerchantId && (
                      <select
                        disabled={busyId === m.id}
                        value={m.source_mode}
                        onChange={(e) =>
                          runAction(
                            {
                              action: 'update_merchant_plan',
                              merchantId: m.id,
                              planChannels: m.plan_channels || 'both',
                              sourceMode: e.target.value,
                            },
                            m.id
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-[#141229] border border-cyan-900/70 text-[11px] font-mono text-cyan-200"
                      >
                        <option value="shared_site_feed">Our eZ Number</option>
                        <option value="sms_forwarder">Client Own SIM</option>
                      </select>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: SYNCED EZ CASH RECEIPTS */}
      {activeTab === 'ezcash' && (
        <div className="rounded-2xl bg-[#141229] border border-purple-950/60 overflow-hidden">
          <div className="p-4 border-b border-white/[0.06] flex items-center justify-between">
            <div>
              <h2 className="text-sm font-black text-white uppercase tracking-wider">
                Permanent Synced Dialog eZ Cash Receipts ({ezcashReceipts.length})
              </h2>
              <p className="text-[11px] font-mono text-slate-400">
                Includes live SMS synced from your paired ShadowPay LK phones (never expires after 2 hours!).
              </p>
            </div>
          </div>
          {ezcashReceipts.length === 0 ? (
            <div className="p-10 text-center text-xs font-mono text-slate-400">
              No eZ Cash SMS receipts synced yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-[#0b0a14] text-[10px] uppercase text-slate-400 border-b border-white/[0.06]">
                  <tr>
                    <th className="px-4 py-3">Client / Gateway</th>
                    <th className="px-4 py-3">RN / Transaction ID</th>
                    <th className="px-4 py-3">Amount (LKR)</th>
                    <th className="px-4 py-3">Sender</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Received (SL)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {ezcashReceipts.map((r) => (
                    <tr key={r.id} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3">
                        <div className="font-bold text-white">{r.merchant_name}</div>
                        <div className="text-[10px] text-slate-400">{r.sms_sender || 'eZCash'}</div>
                      </td>
                      <td className="px-4 py-3 font-bold text-cyan-300">{r.trx_id}</td>
                      <td className="px-4 py-3 font-black text-emerald-300">
                        LKR {Number(r.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </td>
                      <td className="px-4 py-3 text-slate-300">{r.sender_phone || '—'}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            r.status === 'claimed'
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                              : r.status === 'unclaimed'
                              ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/35'
                              : 'bg-rose-500/15 text-rose-300 border border-rose-500/35'
                          }`}
                        >
                          {r.status === 'claimed' ? 'Verified' : r.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                        {formatTime(r.sms_received_at || r.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: BANK RECEIPTS & ACTIVE REFERENCE INTENTS */}
      {activeTab === 'bank' && (
        <div className="space-y-6">
          {/* Quick Bank Intent Generator (No Slip Needed!) */}
          <form
            onSubmit={handleCreateIntent}
            className="p-4 sm:p-5 rounded-2xl bg-[#141229] border border-cyan-500/35 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-cyan-400" />
                  Generate Bank Reference + Unique Sub-Amount Intent (No Slip Required)
                </h2>
                <p className="text-[11px] font-mono text-slate-400">
                  Generates a short reference code (e.g. SP48K92) + unique cents (e.g. LKR 1,500.37) so incoming bank SMS auto-match 100% accurately.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <select
                value={intentMerchantId}
                onChange={(e) => setIntentMerchantId(e.target.value)}
                className="px-3 py-2.5 rounded-xl bg-[#0b0a14] border border-slate-800 text-xs font-mono text-white"
              >
                {merchants.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={10}
                step="0.01"
                value={intentAmount}
                onChange={(e) => setIntentAmount(e.target.value)}
                placeholder="Base Amount LKR"
                className="px-3 py-2.5 rounded-xl bg-[#0b0a14] border border-slate-800 text-xs font-mono text-white"
              />
              <select
                value={intentBankHint}
                onChange={(e) => setIntentBankHint(e.target.value)}
                className="px-3 py-2.5 rounded-xl bg-[#0b0a14] border border-slate-800 text-xs font-mono text-white"
              >
                {bankRules
                  .filter((r) => r.code !== 'EZCASH')
                  .map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.name}
                    </option>
                  ))}
              </select>
              <button
                type="submit"
                disabled={creatingIntent}
                className="px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-mono font-bold inline-flex items-center justify-center gap-2"
              >
                {creatingIntent ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                Create Intent
              </button>
            </div>

            {bankIntents.length > 0 && (
              <div className="pt-3 border-t border-white/[0.06] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {bankIntents.slice(0, 6).map((i) => (
                  <div
                    key={i.id}
                    className="p-3 rounded-xl bg-[#0b0a14] border border-slate-800 flex items-center justify-between gap-2 text-xs font-mono"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-black text-cyan-300">{i.reference_code}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] uppercase font-bold ${
                            i.status === 'matched'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : i.status === 'pending'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-slate-700 text-slate-300'
                          }`}
                        >
                          {i.status}
                        </span>
                      </div>
                      <div className="text-white font-bold mt-0.5">LKR {Number(i.expected_amount_lkr).toFixed(2)}</div>
                      <div className="text-[10px] text-slate-500 truncate">{i.merchant_name}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          `intent-${i.id}`,
                          `Transfer EXACT LKR ${Number(i.expected_amount_lkr).toFixed(2)} with Reference: ${i.reference_code}`
                        )
                      }
                      className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-cyan-300 shrink-0"
                      title="Copy transfer instruction"
                    >
                      {copiedId === `intent-${i.id}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </form>

          {/* Bank Receipts Table / Cards */}
          <div className="rounded-2xl bg-[#141229] border border-purple-950/60 overflow-hidden">
            <div className="p-4 border-b border-white/[0.06] flex items-center justify-between">
              <h2 className="text-sm font-black text-white uppercase tracking-wider">
                Permanent Sri Lankan Bank Transfer Receipts ({bankReceipts.length})
              </h2>
            </div>

            {bankReceipts.length === 0 ? (
              <div className="p-10 text-center text-xs font-mono text-slate-400">
                No bank credits synced yet. Use &ldquo;Manual Add RN / Bank Credit&rdquo; or pair an Android phone with ShadowPay LK APK.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-[#0b0a14] text-[10px] uppercase text-slate-400 border-b border-white/[0.06]">
                    <tr>
                      <th className="px-4 py-3">Bank &amp; Client</th>
                      <th className="px-4 py-3">Amount (LKR)</th>
                      <th className="px-4 py-3">Reference / TX</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Received (SL)</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {bankReceipts.map((r) => (
                      <tr key={r.id} className="hover:bg-white/[0.02]">
                        <td className="px-4 py-3">
                          <div className="font-bold text-white">{r.bank_name}</div>
                          <div className="text-[10px] text-slate-400">
                            {r.merchant_name} · via {r.source_channel}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-black text-emerald-300">
                          LKR {Number(r.amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-cyan-300 font-bold">{r.reference_code || r.bank_tx_ref || '—'}</div>
                          {r.sender_name && <div className="text-[10px] text-slate-400">{r.sender_name}</div>}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              r.status === 'claimed'
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                                : r.status === 'unclaimed'
                                ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/35'
                                : 'bg-rose-500/15 text-rose-300 border border-rose-500/35'
                            }`}
                          >
                            {r.status === 'claimed' ? 'Verified' : r.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-300 whitespace-nowrap">{formatTime(r.sms_received_at)}</td>
                        <td className="px-4 py-3 text-right">
                          {r.status !== 'unclaimed' ? (
                            <button
                              type="button"
                              disabled={busyId === r.id}
                              onClick={() =>
                                runAction({ action: 'update_bank_receipt_status', receiptId: r.id, status: 'unclaimed' }, r.id)
                              }
                              className="px-2.5 py-1 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/35 text-cyan-300 text-[10px] font-bold"
                            >
                              Release
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === r.id}
                              onClick={() =>
                                runAction({ action: 'update_bank_receipt_status', receiptId: r.id, status: 'revoked' }, r.id)
                              }
                              className="px-2.5 py-1 rounded-lg bg-rose-600/15 hover:bg-rose-600/30 text-rose-300 text-[10px] font-bold"
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: ALL-BANK PARSER RULES & LIVE SMS TESTER */}
      {activeTab === 'rules' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Live Parser Tester */}
          <div className="lg:col-span-5 p-5 rounded-2xl bg-[#141229] border border-cyan-500/35 space-y-4">
            <div>
              <h2 className="text-sm font-black text-white uppercase tracking-wider">Live SMS / Notification Parser Tester</h2>
              <p className="text-[11px] font-mono text-slate-400">
                Paste any Sri Lankan bank or eZ Cash SMS to verify amount, reference extraction, balance stripping, and anti-spoofing!
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {SAMPLE_BANK_SMS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => {
                    setTestSender(s.sender);
                    setTestMsg(s.text);
                    setTestChannel('sms');
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#0b0a14] hover:bg-purple-950/60 border border-purple-900/50 text-[10px] font-mono text-slate-300"
                >
                  {s.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">SMS Sender ID</label>
                <input
                  type="text"
                  value={testSender}
                  onChange={(e) => setTestSender(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#0b0a14] border border-slate-800 text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Channel</label>
                <select
                  value={testChannel}
                  onChange={(e) => setTestChannel(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl bg-[#0b0a14] border border-slate-800 text-xs font-mono text-white"
                >
                  <option value="sms">SMS Alert</option>
                  <option value="notification">Bank App Notification</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Raw Alert Text</label>
              <textarea
                rows={4}
                value={testMsg}
                onChange={(e) => setTestMsg(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#0b0a14] border border-slate-800 text-xs font-mono text-white"
              />
            </div>

            <button
              type="button"
              disabled={testingParser}
              onClick={handleTestParser}
              className="w-full py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-mono font-bold inline-flex items-center justify-center gap-2"
            >
              {testingParser ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              Run Live Parser Test
            </button>

            {parserResult && (
              <div
                className={`p-3.5 rounded-xl border text-xs font-mono space-y-1.5 ${
                  parserResult.valid
                    ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200'
                    : 'bg-amber-500/10 border-amber-500/40 text-amber-200'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  {parserResult.valid ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                  {parserResult.valid ? `PARSED (${parserResult.kind?.toUpperCase()})` : 'IGNORED / BLOCKED'}
                </div>
                {parserResult.valid ? (
                  <div className="space-y-1 text-[11px]">
                    <div>Bank: <b className="text-white">{parserResult.bankName}</b> ({parserResult.bankCode})</div>
                    <div>Amount: <b className="text-emerald-300">LKR {Number(parserResult.amount).toFixed(2)}</b></div>
                    <div>Ref Code: <b className="text-cyan-300">{parserResult.referenceCode || '—'}</b> · TX/RN: <b className="text-white">{parserResult.trxId || '—'}</b></div>
                    <div>Balance Stripped SMS: <span className="text-slate-300">{parserResult.sanitizedMessage}</span></div>
                  </div>
                ) : (
                  <div className="text-[11px]">{parserResult.ignoredReason}</div>
                )}
              </div>
            )}
          </div>

          {/* Remote Sri Lankan Bank Registry */}
          <div className="lg:col-span-7 p-5 rounded-2xl bg-[#141229] border border-purple-950/60 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-black text-white uppercase tracking-wider">Remote Sri Lankan Bank Whitelist</h2>
                <p className="text-[11px] font-mono text-slate-400">
                  Changes sync automatically to all connected ShadowPay LK Android phones on their next heartbeat (no APK rebuild needed!).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingConfig}
                  onClick={() => handleSaveConfig(undefined, true)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-mono font-bold inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" /> Reset 19 Defaults
                </button>
                <button
                  type="button"
                  disabled={savingConfig}
                  onClick={() => handleSaveConfig()}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-mono font-bold inline-flex items-center gap-1"
                >
                  {savingConfig ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                  Save Rules
                </button>
              </div>
            </div>

            <div className="max-h-[380px] overflow-y-auto space-y-2 pr-1">
              {bankRules.map((rule, idx) => (
                <div
                  key={rule.code}
                  className="p-3 rounded-xl bg-[#0b0a14] border border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-200 text-[10px] font-mono font-bold">
                        {rule.code}
                      </span>
                      <span className="text-xs font-bold text-white truncate">{rule.name}</span>
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 mt-1 break-all">
                      Senders: {rule.senderIds.join(', ')}
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 text-[11px] font-mono cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={(e) => {
                        const next = bankRules.slice();
                        next[idx] = { ...rule, enabled: e.target.checked };
                        setBankRules(next);
                      }}
                      className="rounded border-slate-700 bg-slate-900 text-emerald-500"
                    />
                    <span className={rule.enabled ? 'text-emerald-300 font-bold' : 'text-slate-500'}>
                      {rule.enabled ? 'Active' : 'Off'}
                    </span>
                  </label>
                </div>
              ))}
            </div>

            {/* Add Custom Bank */}
            <form onSubmit={handleAddBankRule} className="pt-3 border-t border-white/[0.06] grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                type="text"
                value={newRuleCode}
                onChange={(e) => setNewRuleCode(e.target.value)}
                placeholder="Code (e.g. SDB)"
                className="px-3 py-2 rounded-xl bg-[#0b0a14] border border-slate-800 text-xs font-mono text-white"
              />
              <input
                type="text"
                value={newRuleName}
                onChange={(e) => setNewRuleName(e.target.value)}
                placeholder="Bank Name"
                className="px-3 py-2 rounded-xl bg-[#0b0a14] border border-slate-800 text-xs font-mono text-white"
              />
              <input
                type="text"
                value={newRuleSenders}
                onChange={(e) => setNewRuleSenders(e.target.value)}
                placeholder="Sender IDs (comma sep)"
                className="px-3 py-2 rounded-xl bg-[#0b0a14] border border-slate-800 text-xs font-mono text-white"
              />
              <button
                type="submit"
                className="px-3 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-mono font-bold"
              >
                + Add Bank
              </button>
            </form>
          </div>

          {/* Live Gateway Ingest Debug Log (Exact Reason for Every Synced / Ignored Alert) */}
          <div className="lg:col-span-12 p-5 rounded-2xl bg-[#141229] border border-purple-950/60 space-y-3">
            <div>
              <h2 className="text-sm font-black text-white uppercase tracking-wider">
                Live Gateway SMS Diagnostic Log (Last {debugLogs.length})
              </h2>
              <p className="text-[11px] font-mono text-slate-400">
                Shows the exact server decision and reason for every alert uploaded by your paired phone(s).
              </p>
            </div>
            {debugLogs.length === 0 ? (
              <div className="p-6 rounded-xl bg-[#0b0a14] text-center text-xs font-mono text-slate-500">
                No incoming gateway events logged yet.
              </div>
            ) : (
              <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
                {debugLogs.map((log, i) => (
                  <div
                    key={`${log.at}-${i}`}
                    className="p-3 rounded-xl bg-[#0b0a14] border border-white/[0.06] text-[11px] font-mono space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase ${
                            log.status === 'synced'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : log.status === 'duplicate'
                              ? 'bg-cyan-500/20 text-cyan-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {log.status}
                        </span>
                        <span className="font-bold text-white">{log.sender}</span>
                        {log.amount ? <span className="text-emerald-300 font-bold">LKR {Number(log.amount).toFixed(2)}</span> : null}
                        {log.reference ? <span className="text-cyan-300">{log.reference}</span> : null}
                      </div>
                      <span className="text-slate-500">{formatTime(log.at)} · {log.device_name}</span>
                    </div>
                    <div className="text-slate-300">{log.message_preview}</div>
                    {log.reason && <div className="text-amber-300">Reason: {log.reason}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: APK RELEASE & DISTRIBUTION */}
      {activeTab === 'apk' && (
        <div className="p-5 sm:p-6 rounded-2xl bg-[#141229] border border-purple-950/60 space-y-5 max-w-3xl">
          <div>
            <h2 className="text-sm font-black text-white uppercase tracking-wider">ShadowPay LK Android APK Distribution</h2>
            <p className="text-[11px] font-mono text-slate-400 mt-1">
              Paste your GitHub Release or direct download link for <code className="text-cyan-300">ShadowPay-LK.apk</code>. All clients will immediately see the Download APK button inside their Partner Portal (<code className="text-emerald-300">/ezcash-portal</code>).
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">APK Download URL</label>
              <input
                type="url"
                value={apkDownloadUrl}
                onChange={(e) => setApkDownloadUrl(e.target.value)}
                placeholder="https://github.com/your-org/shadowtopup/releases/latest/download/ShadowPay-LK.apk"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0b0a14] border border-slate-800 text-xs font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Latest Version</label>
              <input
                type="text"
                value={latestAppVersion}
                onChange={(e) => setLatestAppVersion(e.target.value)}
                placeholder="1.0.0"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0b0a14] border border-slate-800 text-xs font-mono text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Release Notes</label>
            <textarea
              rows={3}
              value={releaseNotes}
              onChange={(e) => setReleaseNotes(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0b0a14] border border-slate-800 text-xs font-mono text-white"
            />
          </div>

          {/* Reliability & Watchdog Controls */}
          <div className="p-4 rounded-xl bg-[#0b0a14] border border-emerald-500/30 space-y-3">
            <div className="text-[11px] font-mono font-bold uppercase text-emerald-300">
              Gateway Reliability &amp; Watchdog Settings
            </div>
            <label className="flex items-start justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-white">Legacy UCBot Fallback (Recommended: OFF)</div>
                <p className="text-[11px] font-mono text-slate-400">
                  Keep OFF now that ShadowPay LK is syncing directly to your permanent Supabase DB — prevents &ldquo;Service Temporarily Unavailable&rdquo; errors on partner bots and makes verification ~5x faster.
                </p>
              </div>
              <input
                type="checkbox"
                checked={useUcBotFallback}
                onChange={(e) => setUseUcBotFallback(e.target.checked)}
                className="mt-1 rounded border-slate-700 bg-slate-900 text-emerald-500"
              />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.06]">
              <div>
                <div className="text-xs font-bold text-white">Low-Battery Email Alert Threshold (%)</div>
                <p className="text-[11px] font-mono text-slate-400">
                  Sends an email warning when Master Phone drops to or below this % while unplugged.
                </p>
              </div>
              <input
                type="number"
                min={5}
                max={50}
                value={lowBatteryAlertPercent}
                onChange={(e) => setLowBatteryAlertPercent(Number(e.target.value) || 20)}
                className="w-20 px-3 py-1.5 rounded-lg bg-[#141229] border border-slate-700 text-xs font-mono text-white text-center"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => handleSaveConfig()}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-bold inline-flex items-center gap-2"
            >
              {savingConfig ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save APK Settings
            </button>

            {apkDownloadUrl && (
              <a
                href={apkDownloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2.5 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/40 text-cyan-200 text-xs font-mono font-bold inline-flex items-center gap-2"
              >
                <Download className="w-4 h-4" /> Test Download Link
              </a>
            )}
          </div>

          <div className="p-4 rounded-xl bg-[#0b0a14] border border-purple-950/60 text-[11px] font-mono text-slate-300 space-y-1.5">
            <div className="font-bold text-purple-300 uppercase text-[10px]">How Automated APK Builds Work (GitHub Actions)</div>
            <p>1. Push changes under <code className="text-cyan-300">shadowpay-app/</code> (or run workflow manually in GitHub &rarr; Actions &rarr; <b>Build ShadowPay LK APK</b>).</p>
            <p>2. GitHub compiles the signed Flutter + Kotlin release APK automatically in ~3 minutes with zero local Android SDK needed.</p>
            <p>3. Download <code className="text-emerald-300">ShadowPay-LK.apk</code> from the workflow Artifacts / Releases and paste the release URL above.</p>
          </div>
        </div>
      )}

      {/* MANUAL ADD RN / BANK CREDIT MODAL */}
      {manualOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={() => setManualOpen(false)}
        >
          <form
            onSubmit={handleManualSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#110e24] border border-emerald-500/40 p-5 sm:p-6 space-y-4 shadow-2xl max-h-[90dvh] overflow-y-auto my-auto"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black text-white uppercase tracking-wider">Manual Add Payment Receipt</h2>
              <button type="button" onClick={() => setManualOpen(false)} className="text-slate-400 hover:text-white">
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setManualKind('ezcash')}
                className={`py-2.5 rounded-xl border text-xs font-mono font-bold ${
                  manualKind === 'ezcash'
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                    : 'bg-[#080711] border-slate-800 text-slate-400'
                }`}
              >
                eZ Cash RN
              </button>
              <button
                type="button"
                onClick={() => setManualKind('bank')}
                className={`py-2.5 rounded-xl border text-xs font-mono font-bold ${
                  manualKind === 'bank'
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                    : 'bg-[#080711] border-slate-800 text-slate-400'
                }`}
              >
                Bank Transfer Credit
              </button>
            </div>

            <div className="space-y-3 text-xs font-mono">
              <div>
                <label className="block text-[10px] uppercase text-slate-400 mb-1">Target Client / Merchant *</label>
                <select
                  value={manualMerchantId}
                  onChange={(e) => setManualMerchantId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-slate-800 text-white"
                >
                  {merchants.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] uppercase text-slate-400 mb-1">Amount (LKR) *</label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min={1}
                  value={manualAmount}
                  onChange={(e) => setManualAmount(e.target.value)}
                  placeholder="e.g. 550 or 1500.37"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-slate-800 text-white"
                />
              </div>

              {manualKind === 'ezcash' ? (
                <>
                  <div>
                    <label className="block text-[10px] uppercase text-slate-400 mb-1">eZ Cash RN / Transaction ID *</label>
                    <input
                      required
                      type="text"
                      value={manualTrxId}
                      onChange={(e) => setManualTrxId(e.target.value)}
                      placeholder="e.g. 20261230123456"
                      className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-slate-800 text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase text-slate-400 mb-1">Sender Mobile (Optional)</label>
                    <input
                      type="text"
                      value={manualSenderPhone}
                      onChange={(e) => setManualSenderPhone(e.target.value)}
                      placeholder="0771234567"
                      className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-slate-800 text-white"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-[10px] uppercase text-slate-400 mb-1">Sri Lankan Bank *</label>
                    <select
                      value={manualBankCode}
                      onChange={(e) => setManualBankCode(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-slate-800 text-white"
                    >
                      {bankRules
                        .filter((r) => r.code !== 'EZCASH')
                        .map((r) => (
                          <option key={r.code} value={r.code}>
                            {r.name}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] uppercase text-slate-400 mb-1">Reference Code</label>
                      <input
                        type="text"
                        value={manualRefCode}
                        onChange={(e) => setManualRefCode(e.target.value)}
                        placeholder="SP48K92"
                        className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-slate-800 text-white uppercase"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] uppercase text-slate-400 mb-1">Bank TX Ref</label>
                      <input
                        type="text"
                        value={manualBankTxRef}
                        onChange={(e) => setManualBankTxRef(e.target.value)}
                        placeholder="Optional"
                        className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-slate-800 text-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase text-slate-400 mb-1">Sender Name (Optional)</label>
                    <input
                      type="text"
                      value={manualSenderName}
                      onChange={(e) => setManualSenderName(e.target.value)}
                      placeholder="Customer Name"
                      className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-slate-800 text-white"
                    />
                  </div>
                </>
              )}
            </div>

            <button
              type="submit"
              disabled={submittingManual}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {submittingManual ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              {submittingManual ? 'Saving...' : 'Add Receipt to Permanent DB'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
