'use client';

import { useState, useEffect, useCallback } from 'react';
import { Copy, Check, RefreshCw, ShieldCheck, Loader2, Sparkles, CheckCircle2, AlertCircle } from 'lucide-react';

export interface ActiveBankPayIntent {
  id: string;
  reference_code: string;
  base_amount_lkr: number;
  expected_amount_lkr: number;
  expires_at: string;
}

interface ShadowPayBankRefBoxProps {
  amount: number;
  bankHint?: string;
  context?: string;
  intent: ActiveBankPayIntent | null;
  onIntentChange: (intent: ActiveBankPayIntent | null) => void;
}

export default function ShadowPayBankRefBox({
  amount,
  bankHint,
  context = 'checkout',
  intent,
  onIntentChange,
}: ShadowPayBankRefBoxProps) {
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [copiedField, setCopiedField] = useState<'ref' | 'amt' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [detectedInfo, setDetectedInfo] = useState<{
    found: boolean;
    bankName?: string;
    amount?: number;
    message?: string;
  } | null>(null);

  const normalizedAmount = Math.round(Number(amount || 0) * 100) / 100;

  const generateIntent = useCallback(
    async (forceNew = false) => {
      if (!Number.isFinite(normalizedAmount) || normalizedAmount < 10) {
        onIntentChange(null);
        return;
      }
      setLoading(true);
      setError(null);
      if (forceNew) setDetectedInfo(null);
      try {
        const res = await fetch('/api/bank-pay/intent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'create',
            amount: normalizedAmount,
            bankHint: bankHint || undefined,
            context,
            forceNew,
          }),
        });
        const data = await res.json();
        if (data.success && data.intent) {
          onIntentChange(data.intent);
          if (data.matchedReceipt) {
            setDetectedInfo({
              found: true,
              bankName: data.matchedReceipt.bank_name,
              amount: data.matchedReceipt.amount,
              message: `Payment received via ${data.matchedReceipt.bank_name} (LKR ${Number(data.matchedReceipt.amount).toFixed(2)})! Tap Complete Order below for instant delivery.`,
            });
          } else if (forceNew) {
            setDetectedInfo(null);
          }
        } else {
          setError(data.message || 'Log in to generate your instant bank reference code.');
          onIntentChange(null);
        }
      } catch {
        setError('Network error generating bank reference code.');
      } finally {
        setLoading(false);
      }
    },
    [normalizedAmount, bankHint, context, onIntentChange]
  );

  // Automatically generate or resume existing active/matched intent when base order amount changes
  useEffect(() => {
    if (!Number.isFinite(normalizedAmount) || normalizedAmount < 10) return;
    if (intent && Math.abs(Number(intent.base_amount_lkr) - normalizedAmount) < 0.01) {
      return;
    }
    generateIntent(false);
  }, [normalizedAmount, intent, generateIntent]);

  const handleCopy = (field: 'ref' | 'amt', value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1800);
  };

  const checkReceived = useCallback(
    async (silent = false) => {
      if (!intent) return;
      if (!silent) {
        setChecking(true);
        setDetectedInfo(null);
      }
      try {
        const res = await fetch('/api/bank-pay/intent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'check',
            referenceCode: intent.reference_code,
            exactAmount: intent.expected_amount_lkr,
            minAmount: intent.base_amount_lkr,
          }),
        });
        const data = await res.json();
        if (data.success && data.transaction) {
          setDetectedInfo({
            found: true,
            bankName: data.transaction.bank_name,
            amount: data.transaction.amount,
            message: `Payment received via ${data.transaction.bank_name} (LKR ${Number(data.transaction.amount).toFixed(2)})! Tap Complete Order below for instant delivery.`,
          });
        } else if (!silent) {
          setDetectedInfo({
            found: false,
            message: data.message || 'Not received yet — wait 20–40 seconds after transferring and check again.',
          });
        }
      } catch {
        if (!silent) {
          setDetectedInfo({ found: false, message: 'Could not check status. Try again.' });
        }
      } finally {
        if (!silent) setChecking(false);
      }
    },
    [intent]
  );

  // Auto-detect payment every 8 seconds AND immediately when returning from the banking app!
  useEffect(() => {
    if (!intent || detectedInfo?.found) return;
    const interval = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        checkReceived(true);
      }
    }, 8000);
    const onResume = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        checkReceived(true);
      }
    };
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, [intent, detectedInfo?.found, checkReceived]);

  const handleCheckReceived = () => checkReceived(false);

  return (
    <div className="p-3.5 rounded-xl bg-gradient-to-br from-emerald-950/35 via-[#110e24] to-cyan-950/25 border border-emerald-500/40 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-mono font-extrabold uppercase text-emerald-300">
          <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
          <span>ShadowPay Auto-Verify (No Slip Needed!)</span>
        </div>
        {!detectedInfo?.found && (
          <button
            type="button"
            disabled={loading}
            onClick={() => generateIntent(true)}
            className="text-[10px] font-mono text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 disabled:opacity-50"
            title="Generate a fresh reference code"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            New Ref
          </button>
        )}
      </div>

      {loading && !intent ? (
        <div className="py-3 flex items-center justify-center gap-2 text-xs font-mono text-slate-300">
          <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
          Generating unique bank reference...
        </div>
      ) : error ? (
        <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-[11px] font-mono text-amber-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : intent ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {/* Reference Code */}
            <div className="p-2.5 rounded-lg bg-[#090714] border border-cyan-500/35 flex items-center justify-between gap-2">
              <div>
                <span className="block text-[9px] font-mono uppercase text-slate-400">
                  1. Reference / Remarks Code
                </span>
                <span className="font-mono font-black text-base text-cyan-300 tracking-widest">
                  {intent.reference_code}
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('ref', intent.reference_code)}
                className="px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-200 text-[10px] font-mono font-bold inline-flex items-center gap-1 shrink-0"
              >
                {copiedField === 'ref' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                {copiedField === 'ref' ? 'Copied' : 'Copy'}
              </button>
            </div>

            {/* Exact Unique Transfer Amount */}
            <div className="p-2.5 rounded-lg bg-[#090714] border border-emerald-500/40 flex items-center justify-between gap-2">
              <div>
                <span className="block text-[9px] font-mono uppercase text-slate-400">
                  2. Transfer Exact Amount
                </span>
                <span className="font-mono font-black text-base text-emerald-400">
                  LKR {Number(intent.expected_amount_lkr).toFixed(2)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('amt', Number(intent.expected_amount_lkr).toFixed(2))}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-200 text-[10px] font-mono font-bold inline-flex items-center gap-1 shrink-0"
              >
                {copiedField === 'amt' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                {copiedField === 'amt' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          <div className="text-[11px] text-slate-300 leading-relaxed space-y-1">
            <p>
              Transfer <strong className="text-emerald-300 font-mono">LKR {Number(intent.expected_amount_lkr).toFixed(2)}</strong> via CEFTS / Online Banking and enter{' '}
              <strong className="text-cyan-300 font-mono">{intent.reference_code}</strong> in <em>Remarks</em>. Wait 20–30s, then tap the checkout button below — verified &amp; delivered automatically!
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={checking}
              onClick={handleCheckReceived}
              className="px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-200 text-[11px] font-mono font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              {checking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              Check Payment Received
            </button>
            <span className="text-[10px] font-mono text-slate-400">
              Valid 30 min · Zero slip upload needed
            </span>
          </div>

          {detectedInfo && (
            <div
              className={`p-2.5 rounded-lg border text-[11px] font-mono flex items-start gap-2 ${
                detectedInfo.found
                  ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-200'
                  : 'bg-amber-500/10 border-amber-500/40 text-amber-200'
              }`}
            >
              {detectedInfo.found ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              )}
              <span>{detectedInfo.message}</span>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
