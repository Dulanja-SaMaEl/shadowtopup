'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  UserCheck,
  RefreshCw,
  DollarSign,
  TrendingUp,
  Plus,
  Edit3,
  Trash2,
  Eye,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ExternalLink,
  Loader2,
  Save,
  Sliders,
  Upload,
  MessageCircle,
  Package,
  ShoppingBag,
  Inbox,
  RotateCcw,
  ArrowRightLeft,
} from 'lucide-react';
import type {
  AccountCheckoutMode,
  AccountListing,
  AccountListingStatus,
  AccountOrder,
  AccountsMarketplaceConfig,
  AccountSubmission,
} from '@/lib/accountsStore';

interface AccountsMetrics {
  totalListings: number;
  availableCount: number;
  reservedCount: number;
  soldCount: number;
  availableInventoryValueLkr: number;
  totalOrders: number;
  deliveredCount: number;
  pendingOrdersCount: number;
  totalSalesLkr: number;
  totalBuyingCostLkr: number;
  netProfitLkr: number;
  marginPercent: number;
  pendingSubmissionsCount: number;
}

const EMPTY_LISTING_FORM = {
  id: '',
  listing_code: '',
  title: '',
  subtitle: '',
  description: '',
  price_lkr: '',
  original_price_lkr: '',
  buying_cost_lkr: '',
  server_region: 'SG',
  bind_type: 'Google',
  recovery_email_status: 'Clean / Changeable',
  account_level: '70',
  masked_uid: '',
  rank_br: 'Heroic',
  rank_cs: '',
  evo_guns_count: '0',
  evo_guns_list: '',
  bundles_highlights: '',
  gun_skins_count: '0',
  badges_count: '0',
  prime_level: '',
  video_url: '',
  status: 'available' as AccountListingStatus,
  is_featured: false,
  admin_notes: '',
  images: [] as string[],
};

export default function AdminAccountsPage() {
  const [activeTab, setActiveTab] = useState<'listings' | 'orders' | 'submissions' | 'settings'>('listings');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [config, setConfig] = useState<AccountsMarketplaceConfig | null>(null);
  const [draftConfig, setDraftConfig] = useState<AccountsMarketplaceConfig | null>(null);
  const [listings, setListings] = useState<AccountListing[]>([]);
  const [orders, setOrders] = useState<AccountOrder[]>([]);
  const [submissions, setSubmissions] = useState<AccountSubmission[]>([]);
  const [metrics, setMetrics] = useState<AccountsMetrics>({
    totalListings: 0,
    availableCount: 0,
    reservedCount: 0,
    soldCount: 0,
    availableInventoryValueLkr: 0,
    totalOrders: 0,
    deliveredCount: 0,
    pendingOrdersCount: 0,
    totalSalesLkr: 0,
    totalBuyingCostLkr: 0,
    netProfitLkr: 0,
    marginPercent: 0,
    pendingSubmissionsCount: 0,
  });

  // Listing modal state
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({ ...EMPTY_LISTING_FORM });
  const [uploadingImg, setUploadingImg] = useState(false);
  const [savingListing, setSavingListing] = useState(false);

  // Action states
  const [actingId, setActingId] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [slipModalUrl, setSlipModalUrl] = useState<string | null>(null);
  const [convertPriceMap, setConvertPriceMap] = useState<Record<string, string>>({});

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const res = await fetch('/api/admin/accounts', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setBanner({ type: 'error', text: data.message || 'Failed to load Accounts admin data.' });
      } else {
        setConfig(data.config);
        setDraftConfig(data.config);
        setListings(Array.isArray(data.listings) ? data.listings : []);
        setOrders(Array.isArray(data.orders) ? data.orders : []);
        setSubmissions(Array.isArray(data.submissions) ? data.submissions : []);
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

  const openCreateModal = () => {
    setForm({ ...EMPTY_LISTING_FORM });
    setShowModal(true);
  };

  const openEditModal = (l: AccountListing) => {
    setForm({
      id: l.id,
      listing_code: l.listing_code,
      title: l.title,
      subtitle: l.subtitle || '',
      description: l.description || '',
      price_lkr: String(l.price_lkr),
      original_price_lkr: l.original_price_lkr ? String(l.original_price_lkr) : '',
      buying_cost_lkr: String(l.buying_cost_lkr || 0),
      server_region: l.server_region,
      bind_type: l.bind_type,
      recovery_email_status: l.recovery_email_status,
      account_level: String(l.account_level || 0),
      masked_uid: l.masked_uid || '',
      rank_br: l.rank_br || '',
      rank_cs: l.rank_cs || '',
      evo_guns_count: String(l.evo_guns_count || 0),
      evo_guns_list: l.evo_guns_list || '',
      bundles_highlights: l.bundles_highlights || '',
      gun_skins_count: String(l.gun_skins_count || 0),
      badges_count: String(l.badges_count || 0),
      prime_level: l.prime_level || '',
      video_url: l.video_url || '',
      status: l.status,
      is_featured: l.is_featured,
      admin_notes: l.admin_notes || '',
      images: [...l.images],
    });
    setShowModal(true);
  };

  const handleUploadPhotos = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingImg(true);
    const urls: string[] = [];
    try {
      for (const file of Array.from(files).slice(0, Math.max(0, 10 - form.images.length))) {
        const fd = new FormData();
        fd.append('file', file);
        const res = await fetch('/api/accounts/upload-image', { method: 'POST', body: fd });
        const data = await res.json();
        if (res.ok && data.success && data.url) {
          urls.push(data.url);
        } else {
          setBanner({ type: 'error', text: data.message || `Failed to upload ${file.name}` });
        }
      }
      if (urls.length > 0) {
        setForm((prev) => ({ ...prev, images: [...prev.images, ...urls].slice(0, 10) }));
      }
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Image upload error' });
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSaveListing = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingListing(true);
    setBanner(null);
    try {
      const res = await fetch('/api/admin/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: form.id ? 'update_listing' : 'create_listing',
          ...form,
          price_lkr: Number(form.price_lkr) || 0,
          original_price_lkr: form.original_price_lkr ? Number(form.original_price_lkr) : null,
          buying_cost_lkr: Number(form.buying_cost_lkr) || 0,
          account_level: Number(form.account_level) || 0,
          evo_guns_count: Number(form.evo_guns_count) || 0,
          gun_skins_count: Number(form.gun_skins_count) || 0,
          badges_count: Number(form.badges_count) || 0,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setBanner({ type: 'error', text: data.message || 'Could not save listing.' });
      } else {
        setBanner({ type: 'success', text: data.message || 'Listing saved!' });
        setShowModal(false);
        await loadData(true);
      }
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Network error' });
    } finally {
      setSavingListing(false);
    }
  };

  const handleDeleteListing = async (l: AccountListing) => {
    if (!window.confirm(`Delete listing ${l.listing_code} (${l.title})?`)) return;
    setActingId(l.id);
    try {
      const res = await fetch('/api/admin/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete_listing', id: l.id }),
      });
      const data = await res.json();
      setBanner({ type: data.success ? 'success' : 'error', text: data.message || 'Deleted' });
      await loadData(true);
    } finally {
      setActingId(null);
    }
  };

  const handleSetListingStatus = async (id: string, status: AccountListingStatus) => {
    setActingId(id);
    try {
      const res = await fetch('/api/admin/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'set_listing_status', id, status }),
      });
      const data = await res.json();
      if (!data.success) setBanner({ type: 'error', text: data.message || 'Update failed' });
      await loadData(true);
    } finally {
      setActingId(null);
    }
  };

  const handleOrderAction = async (
    orderId: string,
    action: 'approve_order_reserve' | 'mark_order_delivered' | 'cancel_order' | 'refund_order'
  ) => {
    const prompts: Record<string, string> = {
      approve_order_reserve: 'Verify payment and mark order Reserved for WhatsApp handover?',
      mark_order_delivered: 'Confirm account handover is complete and mark listing SOLD?',
      cancel_order: 'Cancel this order and return the account to Available stock?',
      refund_order: 'Refund full LKR amount to buyer Shadow Wallet and return account to Available?',
    };
    if (!window.confirm(prompts[action])) return;
    setActingId(orderId);
    try {
      const res = await fetch('/api/admin/accounts', {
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

  const handleSubmissionAction = async (
    sub: AccountSubmission,
    decision: 'approve' | 'reject' | 'convert_to_listing',
    publishNow = false
  ) => {
    const customSellPrice = Number(convertPriceMap[sub.id] || 0);
    setActingId(sub.id);
    try {
      const res = await fetch('/api/admin/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'review_submission',
          submissionId: sub.id,
          decision,
          sellingPriceLkr: customSellPrice > 0 ? customSellPrice : undefined,
          publishNow,
        }),
      });
      const data = await res.json();
      setBanner({ type: data.success ? 'success' : 'error', text: data.message || 'Updated submission.' });
      await loadData(true);
    } finally {
      setActingId(null);
    }
  };

  const handleSaveSettings = async () => {
    if (!draftConfig) return;
    setSavingSettings(true);
    setBanner(null);
    try {
      const res = await fetch('/api/admin/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_config',
          storefrontEnabled: draftConfig.storefrontEnabled,
          checkoutMode: draftConfig.checkoutMode,
          allowSellSubmissions: draftConfig.allowSellSubmissions,
          showSoldListings: draftConfig.showSoldListings,
          whatsappNumber: draftConfig.whatsappNumber,
          paymentMethods: draftConfig.paymentMethods,
          disclaimerText: draftConfig.disclaimerText,
        }),
      });
      const data = await res.json();
      if (data.success && data.config) {
        setConfig(data.config);
        setDraftConfig(data.config);
        setBanner({ type: 'success', text: 'Accounts Marketplace checkout mode & payment settings saved!' });
      } else {
        setBanner({ type: 'error', text: data.message || 'Could not save settings.' });
      }
    } finally {
      setSavingSettings(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-purple-400" />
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
              <span className="w-9 h-9 rounded-xl bg-purple-500/15 border border-purple-500/35 flex items-center justify-center text-purple-300">
                <UserCheck className="w-5 h-5" />
              </span>
              Free Fire Accounts Hub
            </h1>
            <span className="px-2.5 py-1 rounded-full text-[10px] font-mono font-bold uppercase bg-cyan-500/15 border border-cyan-500/40 text-cyan-300">
              Mode: {config?.checkoutMode?.replace('_', ' ')}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1.5">
            Isolated from Diamond Top-Ups &amp; Likes. Manage inventory, Admin escrow handover, customer sell submissions, and checkout/payment rules.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={openCreateModal}
            className="px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 shadow-lg shadow-purple-900/40"
          >
            <Plus className="w-4 h-4" /> Add Account Listing
          </button>
          <Link
            href="/accounts"
            target="_blank"
            className="px-3.5 py-2.5 rounded-xl bg-[#141229] hover:bg-[#1e1a3a] border border-purple-900/60 text-slate-200 text-xs font-bold flex items-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5 text-purple-400" /> View Store
          </Link>
          <button
            onClick={() => loadData(true)}
            disabled={refreshing}
            className="px-3.5 py-2.5 rounded-xl bg-[#141229] hover:bg-[#1e1a3a] border border-purple-900/60 text-slate-200 text-xs font-bold flex items-center gap-1.5"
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

      {/* Isolated KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-[#141229] border border-purple-500/30">
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-300 flex items-center gap-1.5">
            <DollarSign className="w-3.5 h-3.5" /> Account Sales (Separate)
          </span>
          <h3 className="text-2xl font-black text-white font-mono mt-1.5">
            LKR {metrics.totalSalesLkr.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </h3>
          <p className="text-[11px] text-slate-400 font-mono mt-1">
            {metrics.deliveredCount} sold • {metrics.pendingOrdersCount} in escrow
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-[#141229] border border-emerald-500/30">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-emerald-300 flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5" /> Account Net Profit
            </span>
            <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-mono font-bold">
              {metrics.marginPercent.toFixed(1)}%
            </span>
          </div>
          <h3 className="text-2xl font-black text-emerald-400 font-mono mt-1.5">
            LKR {metrics.netProfitLkr.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </h3>
          <p className="text-[11px] text-slate-400 font-mono mt-1">
            Buying Cost: LKR {metrics.totalBuyingCostLkr.toLocaleString()}
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-[#141229] border border-cyan-500/30">
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-cyan-300 flex items-center gap-1.5">
            <Package className="w-3.5 h-3.5" /> Active Stock Value
          </span>
          <h3 className="text-2xl font-black text-white font-mono mt-1.5">
            LKR {metrics.availableInventoryValueLkr.toLocaleString()}
          </h3>
          <p className="text-[11px] text-slate-400 font-mono mt-1">
            {metrics.availableCount} available • {metrics.reservedCount} reserved • {metrics.soldCount} sold
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-[#141229] border border-amber-500/30">
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-amber-300 flex items-center gap-1.5">
            <Inbox className="w-3.5 h-3.5" /> Seller Submissions
          </span>
          <h3 className="text-2xl font-black text-white font-mono mt-1.5">
            {metrics.pendingSubmissionsCount} Pending
          </h3>
          <p className="text-[11px] text-slate-400 font-mono mt-1">
            {submissions.length} total customer sell requests
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-purple-950/50 pb-3">
        {[
          { id: 'listings', label: `Listings (${listings.length})`, icon: Package },
          { id: 'orders', label: `Escrow Orders (${orders.length})`, icon: ShoppingBag },
          { id: 'submissions', label: `Sell Submissions (${metrics.pendingSubmissionsCount} new)`, icon: Inbox },
          { id: 'settings', label: 'Checkout & Payment Rules', icon: Sliders },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 border transition-all ${
                active
                  ? 'bg-purple-600/20 border-purple-500/50 text-purple-200'
                  : 'bg-[#110e24] border-purple-950/50 text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: LISTINGS */}
      {activeTab === 'listings' && (
        <div className="rounded-2xl bg-[#110e24] border border-purple-950/60 overflow-hidden">
          {listings.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <Package className="w-8 h-8 text-slate-600 mx-auto" />
              <p className="text-sm font-bold text-slate-300">No Free Fire account listings yet</p>
              <button
                onClick={openCreateModal}
                className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> Create First Listing
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#0b0918] border-b border-purple-950/50 text-[10px] font-mono uppercase text-slate-400">
                    <th className="py-3 px-4">Account</th>
                    <th className="py-3 px-4">Specs</th>
                    <th className="py-3 px-4">Sell / Buy Cost</th>
                    <th className="py-3 px-4">Est. Profit</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-purple-950/40">
                  {listings.map((l) => {
                    const estProfit = Number(l.price_lkr) - Number(l.buying_cost_lkr || 0);
                    return (
                      <tr key={l.id} className="hover:bg-[#17132f]/60">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            {l.images[0] ? (
                              <img
                                src={l.images[0]}
                                alt={l.title}
                                className="w-12 h-10 rounded-lg object-cover border border-white/10 shrink-0"
                              />
                            ) : (
                              <div className="w-12 h-10 rounded-lg bg-[#080711] border border-white/10 shrink-0" />
                            )}
                            <div>
                              <span className="font-mono text-[10px] text-cyan-400 font-bold">{l.listing_code}</span>
                              <div className="font-bold text-white line-clamp-1">{l.title}</div>
                              <div className="text-[10px] text-slate-500">{l.images.length} photos</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-[11px] text-slate-300">
                          Lv.{l.account_level} • {l.server_region} • {l.bind_type}
                          <div className="text-[10px] text-amber-300">{l.evo_guns_count} Evo Guns</div>
                        </td>
                        <td className="py-3.5 px-4 font-mono">
                          <div className="text-emerald-400 font-bold">LKR {l.price_lkr.toLocaleString()}</div>
                          <div className="text-[10px] text-slate-400">
                            Cost: LKR {Number(l.buying_cost_lkr || 0).toLocaleString()}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono">
                          <span className={estProfit >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                            {estProfit >= 0 ? '+' : ''}LKR {estProfit.toLocaleString()}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <select
                            value={l.status}
                            disabled={actingId === l.id}
                            onChange={(e) => handleSetListingStatus(l.id, e.target.value as AccountListingStatus)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#080711] border border-purple-900/70 text-[11px] font-mono text-white"
                          >
                            <option value="available">Available</option>
                            <option value="reserved">Reserved</option>
                            <option value="sold">Sold</option>
                            <option value="draft">Draft (Hidden)</option>
                          </select>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => openEditModal(l)}
                              className="p-2 rounded-lg bg-purple-500/15 hover:bg-purple-500/30 border border-purple-500/40 text-purple-300"
                              title="Edit"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteListing(l)}
                              disabled={actingId === l.id}
                              className="p-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300"
                              title="Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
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

      {/* TAB 2: ORDERS & ESCROW */}
      {activeTab === 'orders' && (
        <div className="rounded-2xl bg-[#110e24] border border-purple-950/60 overflow-hidden">
          {orders.length === 0 ? (
            <div className="p-12 text-center text-xs text-slate-400">No account orders placed yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#0b0918] border-b border-purple-950/50 text-[10px] font-mono uppercase text-slate-400">
                    <th className="py-3 px-4">Order</th>
                    <th className="py-3 px-4">Account</th>
                    <th className="py-3 px-4">Buyer &amp; WhatsApp</th>
                    <th className="py-3 px-4">Amount &amp; Payment</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Escrow Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-purple-950/40">
                  {orders.map((o) => {
                    const waDigits = (o.customer_whatsapp || '').replace(/\D/g, '');
                    const waLink = waDigits
                      ? `https://wa.me/${waDigits.startsWith('0') ? '94' + waDigits.slice(1) : waDigits}?text=${encodeURIComponent(
                          `Hi ${o.customer_name || 'Buyer'}, Shadow Store Admin here regarding your Free Fire Account Order ${o.order_code} (${o.listing_code}). Ready for handover!`
                        )}`
                      : null;
                    return (
                      <tr key={o.id} className="hover:bg-[#17132f]/60">
                        <td className="py-3.5 px-4 font-mono">
                          <div className="text-cyan-400 font-bold">{o.order_code}</div>
                          <div className="text-[10px] text-slate-500">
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
                          <span className="font-mono text-[10px] text-purple-300 font-bold">{o.listing_code}</span>
                          <div className="font-bold text-white">{o.listing_title}</div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-white">{o.customer_name}</div>
                          <div className="text-[10px] font-mono text-slate-400">{o.customer_email}</div>
                          {waLink && (
                            <a
                              href={waLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-400 hover:underline mt-0.5"
                            >
                              <MessageCircle className="w-3 h-3" /> {o.customer_whatsapp}
                            </a>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-mono">
                          <div className="text-emerald-400 font-bold">LKR {o.amount_lkr.toLocaleString()}</div>
                          <div className="text-[10px] text-slate-400 uppercase">{o.payment_method.replace('_', ' ')}</div>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-mono font-bold uppercase bg-purple-500/15 border border-purple-500/40 text-purple-200">
                            {o.status.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {o.receipt_url && (
                              <button
                                onClick={() => setSlipModalUrl(o.receipt_url)}
                                className="px-2.5 py-1.5 rounded-lg bg-purple-500/15 border border-purple-500/40 text-purple-200 text-[10px] font-bold flex items-center gap-1"
                              >
                                <Eye className="w-3 h-3" /> Slip
                              </button>
                            )}
                            {o.status === 'proof_submitted' && (
                              <button
                                disabled={actingId === o.id}
                                onClick={() => handleOrderAction(o.id, 'approve_order_reserve')}
                                className="px-2.5 py-1.5 rounded-lg bg-cyan-600/25 border border-cyan-500/50 text-cyan-300 text-[10px] font-bold"
                              >
                                Verify Slip
                              </button>
                            )}
                            {(o.status === 'reserved' || o.status === 'proof_submitted' || o.status === 'pending') && (
                              <button
                                disabled={actingId === o.id}
                                onClick={() => handleOrderAction(o.id, 'mark_order_delivered')}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-600/25 border border-emerald-500/50 text-emerald-300 text-[10px] font-bold"
                              >
                                Mark Sold/Delivered
                              </button>
                            )}
                            {o.status !== 'delivered' && o.status !== 'refunded' && o.status !== 'cancelled' && (
                              <button
                                disabled={actingId === o.id}
                                onClick={() => handleOrderAction(o.id, 'cancel_order')}
                                className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-300 text-[10px] font-bold"
                              >
                                Cancel &amp; Release
                              </button>
                            )}
                            {o.status !== 'refunded' && o.user_id && o.amount_lkr > 0 && (
                              <button
                                disabled={actingId === o.id}
                                onClick={() => handleOrderAction(o.id, 'refund_order')}
                                className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-bold flex items-center gap-1"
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

      {/* TAB 3: CUSTOMER SELL SUBMISSIONS QUEUE */}
      {activeTab === 'submissions' && (
        <div className="space-y-4">
          {submissions.length === 0 ? (
            <div className="p-12 rounded-2xl bg-[#110e24] border border-purple-950/60 text-center text-xs text-slate-400">
              No customer &quot;Sell Your Account&quot; submissions yet.
            </div>
          ) : (
            submissions.map((sub) => {
              const waDigits = sub.seller_whatsapp.replace(/\D/g, '');
              const waLink = `https://wa.me/${waDigits.startsWith('0') ? '94' + waDigits.slice(1) : waDigits}?text=${encodeURIComponent(
                `Hi ${sub.seller_name}, Shadow Store Admin here regarding your Free Fire account submission: "${sub.title}".`
              )}`;
              return (
                <div
                  key={sub.id}
                  className="p-5 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-4"
                >
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase bg-amber-500/15 border border-amber-500/40 text-amber-300">
                          {sub.status}
                        </span>
                        <h3 className="text-base font-black text-white">{sub.title}</h3>
                      </div>
                      <p className="text-xs font-mono text-slate-300">
                        Seller: <strong className="text-white">{sub.seller_name}</strong> • Expected Payout:{' '}
                        <strong className="text-emerald-400">LKR {sub.expected_price_lkr.toLocaleString()}</strong> • Lv.{sub.account_level} • {sub.server_region} • {sub.bind_type}
                      </p>
                      {sub.evo_guns_list && (
                        <p className="text-xs text-slate-400">
                          <strong className="text-amber-300">Evo Guns ({sub.evo_guns_count}):</strong> {sub.evo_guns_list}
                        </p>
                      )}
                      {sub.bundles_highlights && (
                        <p className="text-xs text-slate-400">
                          <strong className="text-purple-300">Bundles:</strong> {sub.bundles_highlights}
                        </p>
                      )}
                      {sub.notes && <p className="text-xs text-slate-400">Notes: {sub.notes}</p>}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <a
                        href={waLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-2 rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" /> WhatsApp ({sub.seller_whatsapp})
                      </a>
                    </div>
                  </div>

                  {/* Submitted Photos */}
                  {sub.images.length > 0 && (
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {sub.images.map((img, i) => (
                        <button
                          key={i}
                          onClick={() => setSlipModalUrl(img)}
                          className="w-24 h-16 rounded-lg overflow-hidden border border-white/10 shrink-0"
                        >
                          <img src={img} alt={`Sub ${i + 1}`} className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Review & Convert Bar */}
                  {sub.status !== 'converted' && (
                    <div className="pt-3 border-t border-white/[0.06] flex flex-wrap items-center gap-2.5">
                      <input
                        type="number"
                        placeholder={`Your Sell Price LKR (default ${Math.ceil(sub.expected_price_lkr * 1.15)})`}
                        value={convertPriceMap[sub.id] || ''}
                        onChange={(e) => setConvertPriceMap((prev) => ({ ...prev, [sub.id]: e.target.value }))}
                        className="px-3 py-2 rounded-xl bg-[#080711] border border-purple-950/70 text-xs font-mono text-white w-full sm:w-64"
                      />
                      <button
                        disabled={actingId === sub.id}
                        onClick={() => handleSubmissionAction(sub, 'convert_to_listing', false)}
                        className="px-3.5 py-2 rounded-xl bg-cyan-600/25 hover:bg-cyan-600/40 border border-cyan-500/50 text-cyan-300 text-xs font-bold flex items-center gap-1.5"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" /> Convert as Draft
                      </button>
                      <button
                        disabled={actingId === sub.id}
                        onClick={() => handleSubmissionAction(sub, 'convert_to_listing', true)}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Convert &amp; Publish Live
                      </button>
                      <button
                        disabled={actingId === sub.id}
                        onClick={() => handleSubmissionAction(sub, 'reject')}
                        className="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-xs font-bold"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 4: SETTINGS & CHECKOUT MODE (Admin Chooses!) */}
      {activeTab === 'settings' && draftConfig && (
        <div className="p-6 rounded-2xl bg-[#110e24] border border-purple-950/60 space-y-6 max-w-3xl">
          <div>
            <h2 className="text-base font-black text-white uppercase tracking-wider">
              Checkout Mode &amp; Payment Rules
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Control how customers buy Free Fire accounts and which payment gateways are allowed.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="p-4 rounded-xl bg-[#080711] border border-white/[0.08] flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-xs font-bold text-white">Storefront Enabled</p>
                <p className="text-[11px] text-slate-400">Show /accounts publicly</p>
              </div>
              <input
                type="checkbox"
                checked={draftConfig.storefrontEnabled}
                onChange={(e) => setDraftConfig({ ...draftConfig, storefrontEnabled: e.target.checked })}
                className="w-4 h-4 accent-purple-600"
              />
            </label>

            <label className="p-4 rounded-xl bg-[#080711] border border-white/[0.08] flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-xs font-bold text-white">Customer Sell Submissions</p>
                <p className="text-[11px] text-slate-400">Allow /accounts/sell form</p>
              </div>
              <input
                type="checkbox"
                checked={draftConfig.allowSellSubmissions}
                onChange={(e) => setDraftConfig({ ...draftConfig, allowSellSubmissions: e.target.checked })}
                className="w-4 h-4 accent-purple-600"
              />
            </label>

            <label className="p-4 rounded-xl bg-[#080711] border border-white/[0.08] flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-xs font-bold text-white">Show Sold Listings</p>
                <p className="text-[11px] text-slate-400">Keep sold items visible as proof</p>
              </div>
              <input
                type="checkbox"
                checked={draftConfig.showSoldListings}
                onChange={(e) => setDraftConfig({ ...draftConfig, showSoldListings: e.target.checked })}
                className="w-4 h-4 accent-purple-600"
              />
            </label>

            <div className="p-4 rounded-xl bg-[#080711] border border-white/[0.08]">
              <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">
                Admin Escrow WhatsApp (Digits)
              </label>
              <input
                type="text"
                value={draftConfig.whatsappNumber}
                onChange={(e) => setDraftConfig({ ...draftConfig, whatsappNumber: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-[#110e24] border border-purple-950/70 text-xs font-mono text-white"
              />
            </div>
          </div>

          {/* Checkout Mode Selector */}
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-white">
              Checkout Mode
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                {
                  id: 'both',
                  title: 'Online + WhatsApp (Recommended)',
                  desc: 'Buyers can Reserve & Pay online OR message Admin on WhatsApp.',
                },
                {
                  id: 'whatsapp_only',
                  title: 'WhatsApp Escrow Only',
                  desc: 'Catalog view with 1-click WhatsApp button; close all deals manually.',
                },
                {
                  id: 'online_only',
                  title: 'Online Reserve Only',
                  desc: 'Require online reservation checkout before WhatsApp handover.',
                },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDraftConfig({ ...draftConfig, checkoutMode: opt.id as AccountCheckoutMode })}
                  className={`p-3.5 rounded-xl border text-left transition-all ${
                    draftConfig.checkoutMode === opt.id
                      ? 'bg-purple-600/20 border-purple-400 text-white'
                      : 'bg-[#080711] border-white/[0.07] text-slate-400'
                  }`}
                >
                  <p className="text-xs font-bold text-white">{opt.title}</p>
                  <p className="text-[11px] text-slate-400 mt-1">{opt.desc}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Payment Methods Toggles */}
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-white">
              Enabled Online Payment Methods for Accounts
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                { key: 'shadow_wallet', label: 'Shadow Wallet', note: 'Safe • Instant atomic lock' },
                { key: 'bank_transfer', label: 'Direct Bank Transfer', note: 'Safe • Slip upload & manual verify' },
                { key: 'ez_cash', label: 'Dialog eZ Cash', note: 'Safe • Instant SMS RN verify' },
                {
                  key: 'dialog_pay',
                  label: 'Visa / Mastercard (Dialog Pay)',
                  note: 'CAUTION: Higher chargeback risk on game accounts (OFF recommended)',
                  warn: true,
                },
              ].map((pm) => (
                <label
                  key={pm.key}
                  className={`p-3.5 rounded-xl border flex items-start justify-between gap-3 cursor-pointer ${
                    pm.warn
                      ? 'bg-amber-500/5 border-amber-500/35'
                      : 'bg-[#080711] border-white/[0.08]'
                  }`}
                >
                  <div>
                    <p className="text-xs font-bold text-white">{pm.label}</p>
                    <p className={`text-[10px] mt-0.5 ${pm.warn ? 'text-amber-300' : 'text-slate-400'}`}>
                      {pm.note}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean((draftConfig.paymentMethods as any)[pm.key])}
                    onChange={(e) =>
                      setDraftConfig({
                        ...draftConfig,
                        paymentMethods: {
                          ...draftConfig.paymentMethods,
                          [pm.key]: e.target.checked,
                        },
                      })
                    }
                    className="w-4 h-4 mt-0.5 accent-purple-600"
                  />
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-white mb-1.5">
              Mandatory Checkout Disclaimer Text
            </label>
            <textarea
              rows={3}
              value={draftConfig.disclaimerText}
              onChange={(e) => setDraftConfig({ ...draftConfig, disclaimerText: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-white"
            />
          </div>

          <button
            onClick={handleSaveSettings}
            disabled={savingSettings}
            className="px-6 py-3 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black uppercase tracking-wider flex items-center gap-2 disabled:opacity-50"
          >
            {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Marketplace Rules
          </button>
        </div>
      )}

      {/* CREATE / EDIT LISTING MODAL */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveListing}
            className="w-full max-w-3xl rounded-2xl bg-[#121024] border border-purple-500/40 p-6 space-y-5 my-8 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-purple-950/50 pb-3">
              <h2 className="text-base font-black text-white uppercase">
                {form.id ? `Edit Listing ${form.listing_code}` : 'Add New Free Fire Account'}
              </h2>
              <button type="button" onClick={() => setShowModal(false)} className="text-slate-400 hover:text-white">
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Account Title *</label>
                <input
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="e.g. Lv.75 SG Account • 6 Max Evo Guns + Red Criminal"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-white"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Short Subtitle</label>
                <input
                  value={form.subtitle}
                  onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                  placeholder="e.g. Clean Google Bind • Full Access Recovery"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-white"
                />
              </div>

              <div>
                <label className="block text-[10px] font-mono uppercase text-emerald-400 mb-1">Selling Price (LKR) *</label>
                <input
                  required
                  type="number"
                  min={1}
                  value={form.price_lkr}
                  onChange={(e) => setForm({ ...form, price_lkr: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-emerald-500/40 font-mono text-emerald-300"
                />
              </div>

              <div>
                <label className="block text-[10px] font-mono uppercase text-amber-300 mb-1">
                  Admin Buying Cost (LKR — Hidden from Buyers)
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.buying_cost_lkr}
                  onChange={(e) => setForm({ ...form, buying_cost_lkr: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-amber-500/35 font-mono text-amber-200"
                />
              </div>

              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
                  Original / Strikethrough Price (Optional)
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.original_price_lkr}
                  onChange={(e) => setForm({ ...form, original_price_lkr: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 font-mono text-white"
                />
              </div>

              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Status</label>
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value as AccountListingStatus })}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-white"
                >
                  <option value="available">Available (Live)</option>
                  <option value="draft">Draft (Hidden)</option>
                  <option value="reserved">Reserved</option>
                  <option value="sold">Sold</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Server</label>
                <select
                  value={form.server_region}
                  onChange={(e) => setForm({ ...form, server_region: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-white"
                >
                  <option value="SG">SG</option>
                  <option value="MY">MY</option>
                  <option value="BD">BD</option>
                  <option value="IND">IND</option>
                  <option value="ME">ME</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Login Bind</label>
                <select
                  value={form.bind_type}
                  onChange={(e) => setForm({ ...form, bind_type: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-white"
                >
                  <option value="Google">Google</option>
                  <option value="Facebook">Facebook</option>
                  <option value="VK">VK</option>
                  <option value="Twitter/X">Twitter/X</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Level</label>
                <input
                  type="number"
                  value={form.account_level}
                  onChange={(e) => setForm({ ...form, account_level: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 font-mono text-white"
                />
              </div>

              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Evo Guns Count</label>
                <input
                  type="number"
                  value={form.evo_guns_count}
                  onChange={(e) => setForm({ ...form, evo_guns_count: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 font-mono text-white"
                />
              </div>

              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Masked UID</label>
                <input
                  value={form.masked_uid}
                  onChange={(e) => setForm({ ...form, masked_uid: e.target.value })}
                  placeholder="184****291"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 font-mono text-white"
                />
              </div>

              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Recovery Status</label>
                <input
                  value={form.recovery_email_status}
                  onChange={(e) => setForm({ ...form, recovery_email_status: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-white"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Evo Guns Details</label>
                <textarea
                  rows={2}
                  value={form.evo_guns_list}
                  onChange={(e) => setForm({ ...form, evo_guns_list: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#080711] border border-purple-950/70 text-white"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Rare Bundles &amp; Highlights</label>
                <textarea
                  rows={2}
                  value={form.bundles_highlights}
                  onChange={(e) => setForm({ ...form, bundles_highlights: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#080711] border border-purple-950/70 text-white"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">Vault Video URL (Optional)</label>
                <input
                  type="url"
                  value={form.video_url}
                  onChange={(e) => setForm({ ...form, video_url: e.target.value })}
                  placeholder="https://youtube.com/... or https://tiktok.com/..."
                  className="w-full px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 font-mono text-white"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_featured}
                    onChange={(e) => setForm({ ...form, is_featured: e.target.checked })}
                    className="accent-purple-600"
                  />
                  Mark as Featured / Hot Account
                </label>
              </div>
            </div>

            {/* Multi-photo uploader */}
            <div className="space-y-2 border-t border-purple-950/50 pt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-white flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5 text-cyan-400" /> Account Photos ({form.images.length}/10)
                </span>
                <label className="px-3 py-1.5 rounded-lg bg-cyan-600/25 border border-cyan-500/40 text-cyan-300 font-bold cursor-pointer">
                  {uploadingImg ? 'Uploading...' : '+ Upload Screenshots'}
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp"
                    disabled={uploadingImg}
                    onChange={(e) => handleUploadPhotos(e.target.files)}
                    className="hidden"
                  />
                </label>
              </div>
              {form.images.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {form.images.map((url, idx) => (
                    <div key={idx} className="relative rounded-lg overflow-hidden border border-white/10 aspect-video bg-[#080711]">
                      <img src={url} alt="" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setForm((p) => ({ ...p, images: p.images.filter((_, i) => i !== idx) }))}
                        className="absolute top-1 right-1 p-1 rounded bg-rose-600 text-white"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingListing || uploadingImg}
                className="px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black uppercase flex items-center gap-2 disabled:opacity-50"
              >
                {savingListing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Save Listing
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Image / Slip Preview Modal */}
      {slipModalUrl && (
        <div
          onClick={() => setSlipModalUrl(null)}
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
        >
          <img
            src={slipModalUrl}
            alt="Preview"
            className="max-w-full max-h-[88vh] rounded-xl border border-white/15 object-contain"
          />
        </div>
      )}
    </div>
  );
}
