'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Sliders,
  Sparkles,
  CheckCircle2,
  RefreshCw,
  Loader2,
  Database,
  ArrowRight,
  Globe2,
  Save,
  Shield,
} from 'lucide-react';
import Link from 'next/link';
import { ShellAccount, ShellRegion } from '@/types/database';

interface AccountDraft {
  id: string;
  account_username: string;
  shell_region: ShellRegion;
  available_balance: number;
  buying_shell_amount: string;
  buying_base_price: string;
}

export default function AdminPricingRulesPage() {
  // Region defaults (both buying shell amount AND base value are editable separately!)
  const [myShellAmount, setMyShellAmount] = useState('1300');
  const [myBasePrice, setMyBasePrice] = useState('3380');
  const [sgShellAmount, setSgShellAmount] = useState('1000');
  const [sgBasePrice, setSgBasePrice] = useState('3000');

  // Individual shell accounts editable rows
  const [accountDrafts, setAccountDrafts] = useState<AccountDraft[]>([]);
  const [savingAccId, setSavingAccId] = useState<string | null>(null);

  const [loadingSettings, setLoadingSettings] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadPricingRules = useCallback(async () => {
    setLoadingSettings(true);
    try {
      const res = await fetch('/api/admin/pricing-rules', { cache: 'no-store' });
      const data = await res.json();
      if (data.success && data.pricingRules) {
        const rules = data.pricingRules;
        setMyShellAmount(String(rules.myShellAmount ?? 1300));
        setMyBasePrice(String(rules.myBasePrice ?? rules.basePrice1300 ?? 3380));
        setSgShellAmount(String(rules.sgShellAmount ?? 1000));
        setSgBasePrice(String(rules.sgBasePrice ?? 3000));
      }
      if (data.success && Array.isArray(data.shellAccounts)) {
        setAccountDrafts(
          data.shellAccounts.map((acc: ShellAccount) => ({
            id: acc.id,
            account_username: acc.account_username,
            shell_region: acc.shell_region === 'SG' ? 'SG' : 'MY',
            available_balance: Number(acc.available_balance || 0),
            buying_shell_amount: String(acc.buying_shell_amount || (acc.shell_region === 'SG' ? 1000 : 1300)),
            buying_base_price: String(acc.buying_base_price || (acc.shell_region === 'SG' ? 3000 : 3380)),
          }))
        );
      }
    } catch (err) {
      console.error('Error fetching pricing rules from DB:', err);
    } finally {
      setLoadingSettings(false);
    }
  }, []);

  useEffect(() => {
    loadPricingRules();
  }, [loadPricingRules]);

  const myShellsNum = Math.max(1, parseFloat(myShellAmount) || 1300);
  const myBaseNum = Math.max(0, parseFloat(myBasePrice) || 3380);
  const myUnitCost = myBaseNum / myShellsNum;

  const sgShellsNum = Math.max(1, parseFloat(sgShellAmount) || 1000);
  const sgBaseNum = Math.max(0, parseFloat(sgBasePrice) || 3000);
  const sgUnitCost = sgBaseNum / sgShellsNum;

  const handleSaveRegionDefaults = async () => {
    setUpdating(true);
    setMsg(null);
    try {
      const res = await fetch('/api/admin/pricing-rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          myShellAmount: myShellsNum,
          myBasePrice: myBaseNum,
          sgShellAmount: sgShellsNum,
          sgBasePrice: sgBaseNum,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setMsg({ type: 'success', text: data.message });
        await loadPricingRules();
      } else {
        setMsg({ type: 'error', text: data.message || 'Failed to update pricing rules.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Network error updating pricing rules.' });
    } finally {
      setUpdating(false);
    }
  };

  const handleSaveAccountPricing = async (draft: AccountDraft) => {
    setSavingAccId(draft.id);
    setMsg(null);
    try {
      const res = await fetch('/api/admin/shell-accounts', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: draft.id,
          shell_region: draft.shell_region,
          buying_shell_amount: Math.max(1, Math.round(Number(draft.buying_shell_amount) || 1000)),
          buying_base_price: Math.max(0, Number(draft.buying_base_price) || 0),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setMsg({ type: 'success', text: data.message || `Updated ${draft.account_username} pricing!` });
        await loadPricingRules();
      } else {
        setMsg({ type: 'error', text: data.message || 'Failed to update account pricing.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Network error saving account pricing.' });
    } finally {
      setSavingAccId(null);
    }
  };

  const updateDraft = (id: string, patch: Partial<AccountDraft>) => {
    setAccountDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-black text-white uppercase tracking-wider flex items-center gap-2">
            <Sliders className="w-7 h-7 text-purple-400" /> Multi-Region Shell Pricing Rules
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Set separate editable <b className="text-white">Buying Shell Amount</b> &amp; <b className="text-emerald-400">Base Value (LKR)</b> for MY, SG, and every individual Shell Account.
          </p>
        </div>

        {loadingSettings ? (
          <div className="px-4 py-2 rounded-xl bg-purple-950/40 border border-purple-800/40 text-purple-300 text-xs font-mono font-bold flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-purple-400" /> Loading saved settings...
          </div>
        ) : (
          <div className="px-4 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-mono font-bold flex items-center gap-2">
            <Database className="w-4 h-4 text-emerald-400" /> Synced with Database
          </div>
        )}
      </div>

      {msg && (
        <div
          className={`p-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 border ${
            msg.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : 'bg-red-500/10 border-red-500/30 text-red-400'
          }`}
        >
          {msg.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{msg.text}</span>
        </div>
      )}

      {/* Side-by-Side MY & SG Regional Default Pricing */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* MY Shell Default Pricing */}
        <div className="p-6 sm:p-7 rounded-3xl bg-[#141229] border border-purple-500/35 space-y-5 shadow-2xl">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[10px] font-mono font-bold uppercase text-purple-300 flex items-center gap-1.5">
                <Globe2 className="w-3.5 h-3.5" /> Malaysia Shell Default (lkshell)
              </span>
              <h2 className="text-base font-black text-white mt-0.5">MY Shell Base Configuration</h2>
            </div>
            <span className="px-3 py-1 rounded-xl bg-purple-500/15 border border-purple-500/40 text-purple-200 text-xs font-mono font-bold">
              LKR {myUnitCost.toFixed(2)} / sh
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-[10px] font-mono uppercase text-slate-400 font-bold">
                MY Buying Shell Amount
              </label>
              <input
                type="number"
                min="1"
                step="1"
                disabled={loadingSettings}
                value={myShellAmount}
                onChange={(e) => setMyShellAmount(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-[#0e0c1f] border border-slate-800 text-white font-mono text-sm font-bold focus:outline-none focus:border-purple-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[10px] font-mono uppercase text-slate-400 font-bold">
                MY Base Value (LKR)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                disabled={loadingSettings}
                value={myBasePrice}
                onChange={(e) => setMyBasePrice(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-[#0e0c1f] border border-slate-800 text-emerald-300 font-mono text-sm font-bold focus:outline-none focus:border-purple-500"
              />
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[#0e0c1f] border border-purple-950/60 font-mono text-[11px] text-slate-300 space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-400">Formula:</span>
              <span className="text-purple-300 font-bold">LKR {myBaseNum.toFixed(2)} / {myShellsNum.toLocaleString()} = LKR {myUnitCost.toFixed(2)}/sh</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Weekly Sub (86 sh):</span>
              <span className="text-white font-bold">LKR {(86 * myUnitCost).toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Monthly Sub (430 sh):</span>
              <span className="text-white font-bold">LKR {(430 * myUnitCost).toFixed(2)}</span>
            </div>
          </div>
        </div>

        {/* SG Shell Default Pricing */}
        <div className="p-6 sm:p-7 rounded-3xl bg-[#141229] border border-cyan-500/40 space-y-5 shadow-2xl">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[10px] font-mono font-bold uppercase text-cyan-300 flex items-center gap-1.5">
                <Globe2 className="w-3.5 h-3.5" /> Singapore Shell Default (lksgshell)
              </span>
              <h2 className="text-base font-black text-white mt-0.5">SG Shell Base Configuration</h2>
            </div>
            <span className="px-3 py-1 rounded-xl bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 text-xs font-mono font-bold">
              LKR {sgUnitCost.toFixed(2)} / sh
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-[10px] font-mono uppercase text-slate-400 font-bold">
                SG Buying Shell Amount
              </label>
              <input
                type="number"
                min="1"
                step="1"
                disabled={loadingSettings}
                value={sgShellAmount}
                onChange={(e) => setSgShellAmount(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-[#0e0c1f] border border-slate-800 text-white font-mono text-sm font-bold focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[10px] font-mono uppercase text-slate-400 font-bold">
                SG Base Value (LKR)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                disabled={loadingSettings}
                value={sgBasePrice}
                onChange={(e) => setSgBasePrice(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-[#0e0c1f] border border-slate-800 text-emerald-300 font-mono text-sm font-bold focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[#0e0c1f] border border-cyan-950/60 font-mono text-[11px] text-slate-300 space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-400">Formula:</span>
              <span className="text-cyan-300 font-bold">LKR {sgBaseNum.toFixed(2)} / {sgShellsNum.toLocaleString()} = LKR {sgUnitCost.toFixed(2)}/sh</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Weekly Lite on SG (14 sh):</span>
              <span className="text-emerald-400 font-bold">LKR {(14 * sgUnitCost).toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">vs MY Weekly Lite (18 sh):</span>
              <span className="text-slate-400">LKR {(18 * myUnitCost).toFixed(2)} (4 shells saved!)</span>
            </div>
          </div>
        </div>
      </div>

      {/* Save Regional Defaults Button */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-5 rounded-2xl bg-[#110e24] border border-purple-950/60">
        <p className="text-xs text-slate-400">
          Regional defaults pre-fill new MY &amp; SG accounts and drive package profit previews. Each individual account below can also have its own exact buying shell amount &amp; base value.
        </p>
        <button
          onClick={handleSaveRegionDefaults}
          disabled={updating || loadingSettings}
          className="px-6 py-3 rounded-2xl bg-gradient-to-r from-purple-600 via-indigo-600 to-cyan-500 hover:from-purple-500 hover:to-cyan-400 text-white font-extrabold text-xs uppercase tracking-wider shadow-lg flex items-center gap-2 shrink-0 disabled:opacity-50"
        >
          {updating ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          {updating ? 'Saving...' : 'Save MY & SG Regional Defaults'}
        </button>
      </div>

      {/* Per-Account Individual Editable Shell Amount & Base Value Table */}
      <div className="rounded-3xl bg-[#141229] border border-purple-950/50 overflow-hidden shadow-2xl">
        <div className="p-5 sm:p-6 border-b border-purple-950/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
              <Shield className="w-4 h-4 text-cyan-400" /> Individual Shell Account Buying Rates ({accountDrafts.length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Edit each shell account&apos;s own Region, Buying Shell Amount, and Base Value (LKR) independently.
            </p>
          </div>
          <Link
            href="/admin/shell-accounts"
            className="text-xs font-mono font-bold text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
          >
            Manage Shell Accounts <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {accountDrafts.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400">
            No shell accounts added yet. Add your MY or SG shell accounts under{' '}
            <Link href="/admin/shell-accounts" className="text-cyan-400 underline">
              Shell Accounts
            </Link>
            .
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-[#0e0c1f] text-[10px] uppercase text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-4">Account</th>
                  <th className="p-4">Region</th>
                  <th className="p-4">Stock</th>
                  <th className="p-4">Buying Shell Amt</th>
                  <th className="p-4">Base Value (LKR)</th>
                  <th className="p-4">Unit Cost</th>
                  <th className="p-4">Stock Value</th>
                  <th className="p-4 text-right">Save</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {accountDrafts.map((d) => {
                  const amt = Math.max(1, Number(d.buying_shell_amount) || 1);
                  const price = Math.max(0, Number(d.buying_base_price) || 0);
                  const unit = price / amt;
                  const val = d.available_balance * unit;
                  return (
                    <tr key={d.id} className="hover:bg-slate-900/40">
                      <td className="p-4 font-bold text-white uppercase">{d.account_username}</td>
                      <td className="p-4">
                        <select
                          value={d.shell_region}
                          onChange={(e) => updateDraft(d.id, { shell_region: e.target.value as ShellRegion })}
                          className="px-2.5 py-1.5 rounded-lg bg-[#0e0c1f] border border-slate-700 text-cyan-300 font-bold"
                        >
                          <option value="MY">MY (lkshell)</option>
                          <option value="SG">SG (lksgshell)</option>
                        </select>
                      </td>
                      <td className="p-4 text-slate-200">{d.available_balance.toLocaleString()} sh</td>
                      <td className="p-4">
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={d.buying_shell_amount}
                          onChange={(e) => updateDraft(d.id, { buying_shell_amount: e.target.value })}
                          className="w-28 px-2.5 py-1.5 rounded-lg bg-[#0e0c1f] border border-slate-700 text-white font-bold"
                        />
                      </td>
                      <td className="p-4">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={d.buying_base_price}
                          onChange={(e) => updateDraft(d.id, { buying_base_price: e.target.value })}
                          className="w-28 px-2.5 py-1.5 rounded-lg bg-[#0e0c1f] border border-slate-700 text-emerald-300 font-bold"
                        />
                      </td>
                      <td className="p-4 text-cyan-300 font-bold">LKR {unit.toFixed(2)}/sh</td>
                      <td className="p-4 text-emerald-400 font-bold">
                        LKR {val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="p-4 text-right">
                        <button
                          disabled={savingAccId === d.id}
                          onClick={() => handleSaveAccountPricing(d)}
                          className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          {savingAccId === d.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                          Save
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
