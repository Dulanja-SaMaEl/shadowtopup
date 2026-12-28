'use client';

import { useState, useEffect } from 'react';
import { ShellAccount, ShellRegion } from '@/types/database';
import {
  Plus,
  Edit2,
  Trash2,
  X,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Zap,
  Shield,
  Save,
  Globe2,
  Coins,
} from 'lucide-react';
import AdminStockEnduranceWidget from '@/components/AdminStockEnduranceWidget';

interface RegionSummary {
  my: { accountsCount: number; totalShells: number; totalValueLkr: number; avgUnitCost: number; primaryAccount: string | null };
  sg: { accountsCount: number; totalShells: number; totalValueLkr: number; avgUnitCost: number; primaryAccount: string | null };
  totalShells: number;
  totalValueLkr: number;
  hasActiveSgAccount: boolean;
}

export default function AdminShellAccountsPage() {
  const [accounts, setAccounts] = useState<ShellAccount[]>([]);
  const [regionSummary, setRegionSummary] = useState<RegionSummary | null>(null);
  const [pricingDefaults, setPricingDefaults] = useState({
    myShellAmount: 1300,
    myBasePrice: 3380,
    sgShellAmount: 1000,
    sgBasePrice: 3000,
  });
  const [loading, setLoading] = useState(true);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  // Edit modal states
  const [editAcc, setEditAcc] = useState<ShellAccount | null>(null);
  const [editRegion, setEditRegion] = useState<ShellRegion>('MY');
  const [editBalance, setEditBalance] = useState('');
  const [editBuyShells, setEditBuyShells] = useState('1300');
  const [editBuyPrice, setEditBuyPrice] = useState('3380');
  const [editAutocode, setEditAutocode] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editIsMain, setEditIsMain] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Add modal states
  const [addRegion, setAddRegion] = useState<ShellRegion>('SG');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [autocode, setAutocode] = useState('');
  const [addBalance, setAddBalance] = useState('0');
  const [addBuyShells, setAddBuyShells] = useState('1000');
  const [addBuyPrice, setAddBuyPrice] = useState('3000');
  const [isMain, setIsMain] = useState(true);
  const [saving, setSaving] = useState(false);

  // Test UC Bot modal states
  const [isTestModalOpen, setIsTestModalOpen] = useState(false);
  const [testPlayerId, setTestPlayerId] = useState('8718615060');
  const [testPackage, setTestPackage] = useState('LITE');
  const [testAccountId, setTestAccountId] = useState('AUTO');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<any>(null);

  const [toastMsg, setToastMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [enduranceRefreshKey, setEnduranceRefreshKey] = useState(0);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToastMsg({ type, text });
    setTimeout(() => setToastMsg(null), 5000);
  };

  const loadAccounts = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/shell-accounts', { cache: 'no-store' });
      const data = await res.json();
      if (data.success && data.accounts) {
        setAccounts(data.accounts);
        if (data.regionSummary) setRegionSummary(data.regionSummary);
        if (data.pricingDefaults) {
          setPricingDefaults({
            myShellAmount: Number(data.pricingDefaults.myShellAmount || 1300),
            myBasePrice: Number(data.pricingDefaults.myBasePrice || 3380),
            sgShellAmount: Number(data.pricingDefaults.sgShellAmount || 1000),
            sgBasePrice: Number(data.pricingDefaults.sgBasePrice || 3000),
          });
        }
      }
    } catch (err) {
      console.error('Error loading shell accounts:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAccounts();
  }, []);

  const handleSyncAccount = async (acc: ShellAccount) => {
    setSyncingId(acc.id);
    try {
      const res = await fetch('/api/admin/shell-accounts/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: acc.id,
          username: acc.account_username,
        }),
      });
      const data = await res.json();
      if (data.isLive) {
        await loadAccounts();
        showToast(
          'success',
          data.message || `Synchronized ${acc.account_username}! Live Balance: ${data.liveBalance.toLocaleString()} Shells.`
        );
        setEnduranceRefreshKey((k) => k + 1);
      } else {
        showToast(
          'error',
          data.message || `Garena anti-bot challenge active. Preserved stored balance (${(acc.available_balance || 0).toLocaleString()} Shells).`
        );
      }
    } catch (err: any) {
      showToast('error', err.message || 'Failed to connect to Garena sync API');
    } finally {
      setSyncingId(null);
    }
  };

  const handleSyncAll = async () => {
    if (accounts.length === 0) return;
    setSyncingId('ALL');
    let anyLive = false;
    let anyErrorMsg = '';
    for (const acc of accounts) {
      try {
        const res = await fetch('/api/admin/shell-accounts/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: acc.id,
            username: acc.account_username,
          }),
        });
        const data = await res.json();
        if (data.isLive) anyLive = true;
        else if (data.message) anyErrorMsg = data.message;
      } catch {}
    }
    setSyncingId(null);
    await loadAccounts();
    setEnduranceRefreshKey((k) => k + 1);
    if (anyLive) {
      showToast('success', 'Garena shell accounts updated with live balance!');
    } else {
      showToast('error', anyErrorMsg || 'Garena anti-bot challenge active. Preserved stored balances.');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editAcc) return;
    const newBal = parseFloat(editBalance);
    const buyAmt = Math.max(1, Math.round(Number(editBuyShells) || 1300));
    const buyPrice = Math.max(0, Number(editBuyPrice) || 0);
    if (isNaN(newBal) || newBal < 0) {
      showToast('error', 'Please enter a valid numeric Shell balance amount');
      return;
    }

    setSavingEdit(true);
    try {
      const cleanAuto = editAutocode.replace(/[\s-]+/g, '').trim();
      const payload: any = {
        id: editAcc.id,
        available_balance: newBal,
        shell_region: editRegion,
        buying_shell_amount: buyAmt,
        buying_base_price: buyPrice,
        is_main: editIsMain,
        autocode: cleanAuto,
      };
      if (editPassword.trim()) payload.password = editPassword.trim();

      const res = await fetch('/api/admin/shell-accounts', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (json.success) {
        await loadAccounts();
        setEnduranceRefreshKey((k) => k + 1);
        showToast('success', json.message || `Successfully updated ${editAcc.account_username}!`);
        setEditAcc(null);
      } else {
        showToast('error', json.message || 'Failed to update account');
      }
    } catch {
      showToast('error', 'Failed to save updated account details');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const cleanAuto = autocode.replace(/[\s-]+/g, '').trim();
      const res = await fetch('/api/admin/shell-accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          account_username: username,
          password: password,
          autocode: cleanAuto,
          shell_region: addRegion,
          available_balance: addBalance === '' ? 0 : Number(addBalance),
          buying_shell_amount: Math.max(1, Math.round(Number(addBuyShells) || 1000)),
          buying_base_price: Math.max(0, Number(addBuyPrice) || 0),
          is_main: isMain,
        }),
      });

      const data = await res.json();
      if (data.success && data.account) {
        await loadAccounts();
        setEnduranceRefreshKey((k) => k + 1);
        showToast('success', data.message || `Added ${addRegion} shell account ${username} successfully!`);
        setIsAddModalOpen(false);
        setUsername('');
        setPassword('');
        setAutocode('');
      } else {
        showToast('error', data.message || 'Failed to add shell account');
      }
    } catch (err: any) {
      showToast('error', err.message || 'Failed to connect to API');
    } finally {
      setSaving(false);
    }
  };

  const handleTestUCBot = async (e: React.FormEvent) => {
    e.preventDefault();
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/admin/ucbot/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerId: testPlayerId,
          packageName: testPackage,
          accountId: testAccountId === 'AUTO' ? undefined : testAccountId,
        }),
      });
      const data = await res.json();
      setTestResult(data);
      if (data.success) {
        showToast('success', data.message || 'UC Bot topup executed successfully!');
        await loadAccounts();
        setEnduranceRefreshKey((k) => k + 1);
      } else {
        showToast('error', data.message || 'UC Bot topup failed');
      }
    } catch (err: any) {
      setTestResult({ success: false, message: err.message });
      showToast('error', 'Error calling UC Bot test endpoint');
    } finally {
      setTesting(false);
    }
  };

  const handleDeleteAccount = async (id: string) => {
    if (!confirm('Are you sure you want to delete this shell account?')) return;
    try {
      const res = await fetch(`/api/admin/shell-accounts?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        await loadAccounts();
        setEnduranceRefreshKey((k) => k + 1);
        showToast('success', 'Shell account removed successfully.');
      }
    } catch {
      showToast('error', 'Failed to delete account');
    }
  };

  const addUnitPreview =
    (Number(addBuyPrice) || 0) / Math.max(1, Number(addBuyShells) || 1);
  const editUnitPreview =
    (Number(editBuyPrice) || 0) / Math.max(1, Number(editBuyShells) || 1);

  return (
    <div className="space-y-8">
      {/* Toast Alert */}
      {toastMsg && (
        <div
          className={`p-4 rounded-2xl border flex items-center justify-between text-xs font-bold shadow-xl transition-all ${
            toastMsg.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {toastMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            )}
            <span>{toastMsg.text}</span>
          </div>
          <button onClick={() => setToastMsg(null)} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-black text-white uppercase tracking-wider flex items-center gap-2">
            <Shield className="w-7 h-7 text-cyan-400" /> Garena Shell Accounts (MY &amp; SG)
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Each shell account has its own <b className="text-cyan-300">Region (MY / SG)</b>, editable <b className="text-emerald-300">Buying Shell Amount</b>, and <b className="text-amber-300">Base Value (LKR)</b>. Weekly Lite auto-routes to SG (<code className="text-cyan-300">lksgshell</code>, 14 shells).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={handleSyncAll}
            disabled={syncingId !== null || loading || accounts.length === 0}
            className="px-4 py-2.5 rounded-xl bg-purple-950/80 border border-purple-800/80 text-purple-300 hover:text-white hover:border-purple-500 font-bold text-xs uppercase tracking-wider flex items-center gap-2 transition-all disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 text-purple-400 ${syncingId === 'ALL' ? 'animate-spin' : ''}`} />
            <span>{syncingId === 'ALL' ? 'Syncing...' : 'Sync Live (Garena)'}</span>
          </button>

          <button
            onClick={() => {
              setTestPlayerId('8718615060');
              setTestPackage('LITE');
              setTestAccountId('AUTO');
              setTestResult(null);
              setIsTestModalOpen(true);
            }}
            className="px-4 py-2.5 rounded-xl bg-cyan-950/80 border border-cyan-800/80 text-cyan-300 hover:text-white hover:border-cyan-500 font-bold text-xs uppercase tracking-wider flex items-center gap-2 transition-all"
          >
            <Zap className="w-4 h-4 text-cyan-400" />
            <span>Test UC Bot Dispatch</span>
          </button>

          <button
            onClick={() => {
              setAddRegion('SG');
              setUsername('');
              setPassword('');
              setAutocode('');
              setAddBalance('0');
              setAddBuyShells(String(pricingDefaults.sgShellAmount));
              setAddBuyPrice(String(pricingDefaults.sgBasePrice));
              setIsMain(true);
              setIsAddModalOpen(true);
            }}
            className="px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs uppercase tracking-wider flex items-center gap-2 shadow-lg shadow-purple-600/30 transition-all"
          >
            <Plus className="w-4 h-4" /> Add Shell Account
          </button>
        </div>
      </div>

      {/* Multi-Region Stock & Valuation Summary Cards */}
      {regionSummary && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-5 rounded-2xl bg-[#141229] border border-purple-500/35 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono font-bold uppercase text-purple-300 flex items-center gap-1.5">
                <Globe2 className="w-3.5 h-3.5" /> MY Shell Pool (lkshell)
              </span>
              <span className="text-[10px] font-mono text-slate-400">{regionSummary.my.accountsCount} acct(s)</span>
            </div>
            <div className="text-2xl font-black text-white font-mono">
              {regionSummary.my.totalShells.toLocaleString()} <span className="text-xs text-purple-300">Shells</span>
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              Value: <b className="text-emerald-400">LKR {regionSummary.my.totalValueLkr.toLocaleString('en-US', { minimumFractionDigits: 2 })}</b> • Avg LKR {regionSummary.my.avgUnitCost.toFixed(2)}/sh
            </div>
            <div className="text-[10px] text-slate-500">Handles Weekly, Monthly, Diamonds &amp; Level Up</div>
          </div>

          <div className="p-5 rounded-2xl bg-[#141229] border border-cyan-500/40 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono font-bold uppercase text-cyan-300 flex items-center gap-1.5">
                <Globe2 className="w-3.5 h-3.5" /> SG Shell Pool (lksgshell)
              </span>
              <span className="text-[10px] font-mono text-slate-400">{regionSummary.sg.accountsCount} acct(s)</span>
            </div>
            <div className="text-2xl font-black text-cyan-300 font-mono">
              {regionSummary.sg.totalShells.toLocaleString()} <span className="text-xs text-cyan-400">Shells</span>
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              Value: <b className="text-emerald-400">LKR {regionSummary.sg.totalValueLkr.toLocaleString('en-US', { minimumFractionDigits: 2 })}</b> • Avg LKR {regionSummary.sg.avgUnitCost.toFixed(2)}/sh
            </div>
            <div className="text-[10px] text-cyan-400/90">
              {regionSummary.hasActiveSgAccount
                ? `Active! Weekly Lite auto-routes here @ 14 shells (~${Math.floor(regionSummary.sg.totalShells / 14)} packs)`
                : 'Add an SG account to auto-route Weekly Lite @ 14 shells'}
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-[#141229] border border-emerald-500/35 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono font-bold uppercase text-emerald-300 flex items-center gap-1.5">
                <Coins className="w-3.5 h-3.5" /> Combined Stock Valuation
              </span>
              <span className="text-[10px] font-mono text-slate-400">{accounts.length} total</span>
            </div>
            <div className="text-2xl font-black text-emerald-400 font-mono">
              LKR {regionSummary.totalValueLkr.toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              {regionSummary.totalShells.toLocaleString()} Total Shells across MY + SG
            </div>
            <div className="text-[10px] text-slate-500">Sum of each account&apos;s balance × own unit shell cost</div>
          </div>
        </div>
      )}

      {/* Total Stock & Endurance Forecasting Widget */}
      <AdminStockEnduranceWidget refreshKey={enduranceRefreshKey} />

      {/* Account Table */}
      <div className="p-6 rounded-3xl bg-[#141229] border border-purple-950/40 space-y-6 shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0e0c1f] text-[10px] font-mono uppercase text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-4">Region &amp; Code</th>
                <th className="p-4">Garena Username</th>
                <th className="p-4">2FA Autocode</th>
                <th className="p-4">Available Shells</th>
                <th className="p-4">Buying Pack &amp; Base Value</th>
                <th className="p-4">Stock Value (LKR)</th>
                <th className="p-4">Role</th>
                <th className="p-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-mono">
              {loading ? (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-slate-500">Loading shell accounts...</td>
                </tr>
              ) : accounts.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-slate-500">No Garena shell accounts configured. Click &quot;Add Shell Account&quot; above!</td>
                </tr>
              ) : (
                accounts.map((acc) => {
                  const reg = acc.shell_region === 'SG' ? 'SG' : 'MY';
                  const buyAmt = Number(acc.buying_shell_amount || (reg === 'SG' ? 1000 : 1300));
                  const buyPrice = Number(acc.buying_base_price || (reg === 'SG' ? 3000 : 3380));
                  const unitCost = Number(acc.unit_shell_cost || buyPrice / Math.max(1, buyAmt));
                  const stockValue = Number(acc.available_balance || 0) * unitCost;

                  return (
                    <tr key={acc.id} className="hover:bg-slate-900/40 transition-colors">
                      <td className="p-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase border ${
                            reg === 'SG'
                              ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                              : 'bg-purple-500/15 border-purple-500/40 text-purple-300'
                          }`}
                        >
                          {reg} · {reg === 'SG' ? 'lksgshell' : 'lkshell'}
                        </span>
                      </td>
                      <td className="p-4 font-extrabold text-white">
                        <div className="flex items-center gap-2 uppercase">
                          <Zap className={`w-3.5 h-3.5 ${reg === 'SG' ? 'text-cyan-400' : 'text-purple-400'}`} />
                          <span>{acc.account_username}</span>
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          Synced: {acc.last_synced_at ? new Date(acc.last_synced_at).toLocaleString() : 'Manual'}
                        </div>
                      </td>
                      <td className="p-4">
                        {acc.autocode ? (
                          <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold flex items-center gap-1.5 w-fit">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                            <span>{acc.autocode.slice(0, 4)}••••{acc.autocode.slice(-4)}</span>
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-400 text-[10px] font-bold flex items-center gap-1.5 w-fit">
                            <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
                            <span>{reg === 'SG' ? 'Set SG Autocode' : 'Default Key Active'}</span>
                          </span>
                        )}
                      </td>
                      <td className="p-4">
                        <span className={`text-base font-black ${reg === 'SG' ? 'text-cyan-300' : 'text-purple-400'}`}>
                          {acc.available_balance.toLocaleString()}
                        </span>
                        <span className="text-[10px] text-slate-400 block">
                          {reg === 'SG' ? `~${Math.floor(acc.available_balance / 14)} Weekly Lite` : 'Shells'}
                        </span>
                      </td>
                      <td className="p-4">
                        <div className="text-white font-bold">
                          {buyAmt.toLocaleString()} sh @ LKR {buyPrice.toLocaleString()}
                        </div>
                        <div className="text-[10px] text-emerald-400 font-bold">
                          Unit: LKR {unitCost.toFixed(2)} / shell
                        </div>
                      </td>
                      <td className="p-4">
                        <span className="text-emerald-400 font-bold">
                          LKR {stockValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </td>
                      <td className="p-4 font-sans">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[9px] font-mono font-bold uppercase tracking-wider ${
                            acc.is_main
                              ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400'
                              : 'bg-slate-800 text-slate-400 border border-slate-700'
                          }`}
                        >
                          {acc.is_main ? `PRIMARY ${reg}` : `BACKUP ${reg}`}
                        </span>
                      </td>
                      <td className="p-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() => handleSyncAccount(acc)}
                            disabled={syncingId === acc.id || syncingId === 'ALL'}
                            className="px-3 py-1.5 rounded-xl bg-purple-950/80 border border-purple-800/80 text-purple-300 hover:text-white hover:bg-purple-900 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider transition-all disabled:opacity-50"
                            title="Sync live balance"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 text-purple-400 ${
                                syncingId === acc.id || syncingId === 'ALL' ? 'animate-spin' : ''
                              }`}
                            />
                            <span>{syncingId === acc.id ? '...' : 'Sync'}</span>
                          </button>

                          <button
                            onClick={() => {
                              setEditAcc(acc);
                              setEditRegion(reg);
                              setEditBalance(String(acc.available_balance || 0));
                              setEditBuyShells(String(buyAmt));
                              setEditBuyPrice(String(buyPrice));
                              setEditAutocode(acc.autocode || '');
                              setEditPassword('');
                              setEditIsMain(Boolean(acc.is_main));
                            }}
                            className="px-3 py-1.5 rounded-xl bg-indigo-950/80 border border-indigo-800/80 text-indigo-300 hover:text-white hover:bg-indigo-900 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider transition-all"
                            title="Edit Balance, Buying Shell Amount, Base Value & Autocode"
                          >
                            <Edit2 className="w-3.5 h-3.5 text-indigo-400" />
                            <span>Edit</span>
                          </button>

                          <button
                            onClick={() => handleDeleteAccount(acc.id)}
                            className="p-2 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 hover:bg-red-500/20 transition-all"
                            title="Delete Account"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Account Modal */}
      {editAcc && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-lg bg-[#141229] border border-purple-950/80 rounded-3xl p-6 space-y-5 shadow-2xl my-8">
            <div className="flex justify-between items-center border-b border-slate-800 pb-4">
              <div>
                <h3 className="text-sm font-black text-white uppercase tracking-wider">Edit Shell Account &amp; Base Pricing</h3>
                <p className="text-[10px] text-slate-400 font-mono">Account: {editAcc.account_username}</p>
              </div>
              <button onClick={() => setEditAcc(null)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4 text-xs font-mono">
              {/* Region Selector */}
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1.5">Shell Account Region</label>
                <div className="grid grid-cols-2 gap-2.5">
                  {(['MY', 'SG'] as ShellRegion[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setEditRegion(r)}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        editRegion === r
                          ? r === 'SG'
                            ? 'bg-cyan-500/15 border-cyan-400 text-white'
                            : 'bg-purple-500/15 border-purple-400 text-white'
                          : 'bg-[#0e0c1f] border-slate-800 text-slate-400'
                      }`}
                    >
                      <div className="font-bold">{r === 'SG' ? 'SG Shell (Singapore)' : 'MY Shell (Malaysia)'}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {r === 'SG' ? 'Code: lksgshell • Weekly Lite = 14sh' : 'Code: lkshell • All standard packs'}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Available Shell Balance</label>
                <input
                  type="number"
                  required
                  min="0"
                  step="1"
                  value={editBalance}
                  onChange={(e) => setEditBalance(e.target.value)}
                  className="w-full px-4 py-2.5 bg-[#0e0c1f] border border-slate-800 rounded-xl text-white font-bold text-base focus:outline-none focus:border-cyan-500"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {[100, 500, 1000, 1300, 2500].map((addVal) => (
                    <button
                      key={addVal}
                      type="button"
                      onClick={() => setEditBalance(String((parseFloat(editBalance) || 0) + addVal))}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-cyan-300 hover:bg-cyan-500/20 text-[10px] font-bold"
                    >
                      +{addVal}
                    </button>
                  ))}
                </div>
              </div>

              {/* Editable Buying Shell Amount & Base Value (Per Account!) */}
              <div className="p-4 rounded-2xl bg-[#0e0c1f] border border-emerald-500/30 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase text-emerald-300">Account Buying Cost (Separate per Account)</span>
                  <span className="text-[11px] font-bold text-emerald-400">
                    1 Shell = LKR {editUnitPreview.toFixed(2)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] text-slate-400 uppercase mb-1">Buying Shell Amount</label>
                    <input
                      type="number"
                      required
                      min="1"
                      step="1"
                      value={editBuyShells}
                      onChange={(e) => setEditBuyShells(e.target.value)}
                      placeholder="e.g. 1000 or 1300"
                      className="w-full px-3 py-2 bg-[#141229] border border-slate-700 rounded-xl text-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 uppercase mb-1">Base Value (LKR)</label>
                    <input
                      type="number"
                      required
                      min="0"
                      step="0.01"
                      value={editBuyPrice}
                      onChange={(e) => setEditBuyPrice(e.target.value)}
                      placeholder="e.g. 3380"
                      className="w-full px-3 py-2 bg-[#141229] border border-slate-700 rounded-xl text-emerald-300 font-bold"
                    />
                  </div>
                </div>
                {editRegion === 'SG' && (
                  <p className="text-[10px] text-cyan-300">
                    Weekly Lite Cost on this SG account (14 shells): <b>LKR {(14 * editUnitPreview).toFixed(2)}</b>
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                  Google Authenticator 2FA Setup Key (Autocode)
                </label>
                <input
                  type="text"
                  value={editAutocode}
                  onChange={(e) => setEditAutocode(e.target.value)}
                  placeholder="16-character 2FA Secret Key"
                  className="w-full px-4 py-2.5 bg-[#0e0c1f] border border-slate-800 rounded-xl text-cyan-300 font-bold focus:outline-none focus:border-cyan-500 tracking-wider"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                  Update Password (Optional — leave blank to keep current)
                </label>
                <input
                  type="password"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  placeholder="Leave blank to keep unchanged"
                  className="w-full px-4 py-2.5 bg-[#0e0c1f] border border-slate-800 rounded-xl text-white focus:outline-none focus:border-cyan-500"
                />
              </div>

              <label className="flex items-center gap-2 text-slate-300 font-sans text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={editIsMain}
                  onChange={(e) => setEditIsMain(e.target.checked)}
                  className="rounded border-slate-700"
                />
                Set as Primary Main account for <b className="text-white">{editRegion}</b> region
              </label>

              <button
                type="submit"
                disabled={savingEdit}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-purple-600 via-indigo-600 to-cyan-500 hover:from-purple-500 hover:to-cyan-400 text-white font-black uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 font-sans text-xs disabled:opacity-50"
              >
                {savingEdit ? 'Saving...' : <><Save className="w-4 h-4" /> Save Account Settings</>}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Add Account Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-lg bg-[#141229] border border-purple-950/80 rounded-3xl p-6 space-y-5 shadow-2xl my-8">
            <div className="flex justify-between items-center border-b border-slate-800 pb-4">
              <div>
                <h3 className="text-sm font-black text-white uppercase tracking-wider">Add Garena Shell Account</h3>
                <p className="text-[10px] text-slate-400 font-mono">Add MY (lkshell) or SG (lksgshell) account with its own base price</p>
              </div>
              <button onClick={() => setIsAddModalOpen(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddAccount} className="space-y-4 text-xs font-mono">
              {/* Region Selector */}
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1.5">Select Shell Region *</label>
                <div className="grid grid-cols-2 gap-2.5">
                  {(['SG', 'MY'] as ShellRegion[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => {
                        setAddRegion(r);
                        if (r === 'SG') {
                          setAddBuyShells(String(pricingDefaults.sgShellAmount));
                          setAddBuyPrice(String(pricingDefaults.sgBasePrice));
                        } else {
                          setAddBuyShells(String(pricingDefaults.myShellAmount));
                          setAddBuyPrice(String(pricingDefaults.myBasePrice));
                        }
                      }}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        addRegion === r
                          ? r === 'SG'
                            ? 'bg-cyan-500/15 border-cyan-400 text-white'
                            : 'bg-purple-500/15 border-purple-400 text-white'
                          : 'bg-[#0e0c1f] border-slate-800 text-slate-400'
                      }`}
                    >
                      <div className="font-bold">{r === 'SG' ? 'SG Shell (Singapore)' : 'MY Shell (Malaysia)'}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {r === 'SG' ? 'lksgshell • Weekly Lite = 14sh' : 'lkshell • Weekly/Monthly/Diamonds'}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Garena Username *</label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. sg_shell_1"
                    className="w-full px-3.5 py-2.5 bg-[#0e0c1f] border border-slate-800 rounded-xl text-white font-bold focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Garena Password *</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full px-3.5 py-2.5 bg-[#0e0c1f] border border-slate-800 rounded-xl text-white font-bold focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                  Google Authenticator 2FA Setup Key (Autocode) *
                </label>
                <input
                  type="text"
                  required
                  value={autocode}
                  onChange={(e) => setAutocode(e.target.value)}
                  placeholder="16-character 2FA Secret Key"
                  className="w-full px-4 py-2.5 bg-[#0e0c1f] border border-slate-800 rounded-xl text-cyan-300 font-bold focus:outline-none focus:border-cyan-500 tracking-wider"
                />
              </div>

              {/* Editable Initial Stock + Buying Shell Amount + Base Value */}
              <div className="p-4 rounded-2xl bg-[#0e0c1f] border border-emerald-500/30 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase text-emerald-300">Stock &amp; Base Pricing ({addRegion})</span>
                  <span className="text-[11px] font-bold text-emerald-400">
                    1 Shell = LKR {addUnitPreview.toFixed(2)}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10px] text-slate-400 uppercase mb-1">Current Stock</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={addBalance}
                      onChange={(e) => setAddBalance(e.target.value)}
                      className="w-full px-3 py-2 bg-[#141229] border border-slate-700 rounded-xl text-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 uppercase mb-1">Buying Shells</label>
                    <input
                      type="number"
                      required
                      min="1"
                      step="1"
                      value={addBuyShells}
                      onChange={(e) => setAddBuyShells(e.target.value)}
                      className="w-full px-3 py-2 bg-[#141229] border border-slate-700 rounded-xl text-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 uppercase mb-1">Base Value (LKR)</label>
                    <input
                      type="number"
                      required
                      min="0"
                      step="0.01"
                      value={addBuyPrice}
                      onChange={(e) => setAddBuyPrice(e.target.value)}
                      className="w-full px-3 py-2 bg-[#141229] border border-slate-700 rounded-xl text-emerald-300 font-bold"
                    />
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 text-slate-300 font-sans text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={isMain}
                  onChange={(e) => setIsMain(e.target.checked)}
                  className="rounded border-slate-700"
                />
                Set as Primary Main account for <b className="text-white">{addRegion}</b> region (won&apos;t affect {addRegion === 'SG' ? 'MY' : 'SG'} primary)
              </label>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-purple-600 via-indigo-600 to-cyan-500 hover:from-purple-500 hover:to-cyan-400 text-white font-black uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 font-sans text-xs disabled:opacity-50"
              >
                {saving ? 'Adding...' : `Save ${addRegion} Shell Account`}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Test UC Bot Topup Modal */}
      {isTestModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-lg bg-[#141229] border border-cyan-900/60 rounded-3xl p-5 sm:p-6 space-y-5 shadow-2xl max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex justify-between items-center border-b border-slate-800 pb-4">
              <div>
                <h3 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                  <Zap className="w-4 h-4 text-cyan-400" /> UC Bot API Live Dispatch Test
                </h3>
                <p className="text-[10px] text-slate-400 font-mono">Supports MY (lkshell) &amp; SG (lksgshell) accounts</p>
              </div>
              <button onClick={() => setIsTestModalOpen(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleTestUCBot} className="space-y-4 text-xs font-mono">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Shell Account to Use</label>
                <select
                  value={testAccountId}
                  onChange={(e) => setTestAccountId(e.target.value)}
                  className="w-full px-4 py-2.5 bg-[#0e0c1f] border border-slate-800 rounded-xl text-white font-bold focus:outline-none focus:border-cyan-500"
                >
                  <option value="AUTO">Auto-Route by Package (LITE → SG lksgshell, Others → MY lkshell)</option>
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      [{acc.shell_region || 'MY'}] {acc.account_username} ({acc.available_balance.toLocaleString()} sh)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Target Player UID</label>
                <input
                  type="text"
                  required
                  value={testPlayerId}
                  onChange={(e) => setTestPlayerId(e.target.value)}
                  className="w-full px-4 py-2.5 bg-[#0e0c1f] border border-slate-800 rounded-xl text-cyan-300 font-bold"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Package Name / UC Bot Code</label>
                <input
                  type="text"
                  required
                  list="ucbot-packages"
                  value={testPackage}
                  onChange={(e) => setTestPackage(e.target.value)}
                  className="w-full px-4 py-2.5 bg-[#0e0c1f] border border-slate-800 rounded-xl text-white font-bold"
                />
                <datalist id="ucbot-packages">
                  <option value="LITE">Weekly Lite Pack (SG lksgshell = 14sh)</option>
                  <option value="WEEKLY">Weekly Subscription (MY lkshell = 86sh)</option>
                  <option value="MONTHLY">Monthly Subscription (MY lkshell = 430sh)</option>
                  <option value="25">25 Diamond</option>
                  <option value="100">100 Diamond</option>
                  <option value="310">310 Diamond</option>
                  <option value="L6">Level Up 6</option>
                </datalist>
              </div>

              {testResult && (
                <div
                  className={`p-4 rounded-xl border space-y-2 text-xs font-mono ${
                    testResult.success
                      ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                      : 'bg-red-950/40 border-red-500/40 text-red-300'
                  }`}
                >
                  <div className="font-bold">{testResult.message}</div>
                  {testResult.usedShellCode && (
                    <div className="text-[11px] text-cyan-300">
                      Region: {testResult.usedRegion} ({testResult.usedShellCode}) • Account: {testResult.usedAccount?.username}
                    </div>
                  )}
                  {testResult.balanceUsed !== undefined && (
                    <div className="text-[11px] text-slate-300">
                      Shells Used: <b>{testResult.balanceUsed}</b> • Post Balance: <b>{testResult.postBalance}</b>
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={testing}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-cyan-600 via-indigo-600 to-purple-600 text-white font-black uppercase tracking-wider flex items-center justify-center gap-2 font-sans text-xs disabled:opacity-50"
              >
                {testing ? <><RefreshCw className="w-4 h-4 animate-spin" /> Dispatching...</> : <><Zap className="w-4 h-4" /> Send Test Topup Request</>}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
