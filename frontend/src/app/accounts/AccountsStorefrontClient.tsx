'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import {
  ShieldCheck,
  Search,
  Home,
  ChevronRight,
  Flame,
  Sparkles,
  Image as ImageIcon,
  PlayCircle,
  MessageCircle,
  PlusCircle,
  CheckCircle2,
  Clock,
  Lock,
  SlidersHorizontal,
  ArrowRight,
} from 'lucide-react';
import type { AccountsMarketplaceConfig, PublicAccountListing } from '@/lib/accountsStore';

interface Props {
  initialConfig: AccountsMarketplaceConfig;
  initialListings: PublicAccountListing[];
}

export default function AccountsStorefrontClient({ initialConfig, initialListings }: Props) {
  const [search, setSearch] = useState('');
  const [serverFilter, setServerFilter] = useState('ALL');
  const [bindFilter, setBindFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'all' | 'available' | 'reserved' | 'sold'>('all');
  const [sortBy, setSortBy] = useState<'featured' | 'price_asc' | 'price_desc' | 'level_desc'>('featured');

  const filtered = useMemo(() => {
    let items = [...initialListings];
    if (serverFilter !== 'ALL') {
      items = items.filter((l) => l.server_region.toUpperCase() === serverFilter);
    }
    if (bindFilter !== 'ALL') {
      items = items.filter((l) => l.bind_type.toLowerCase().includes(bindFilter.toLowerCase()));
    }
    if (statusFilter !== 'all') {
      items = items.filter((l) => l.status === statusFilter);
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      items = items.filter(
        (l) =>
          l.title.toLowerCase().includes(q) ||
          l.listing_code.toLowerCase().includes(q) ||
          (l.evo_guns_list || '').toLowerCase().includes(q) ||
          (l.bundles_highlights || '').toLowerCase().includes(q) ||
          (l.subtitle || '').toLowerCase().includes(q)
      );
    }

    if (sortBy === 'price_asc') items.sort((a, b) => a.price_lkr - b.price_lkr);
    else if (sortBy === 'price_desc') items.sort((a, b) => b.price_lkr - a.price_lkr);
    else if (sortBy === 'level_desc') items.sort((a, b) => b.account_level - a.account_level);
    else {
      items.sort((a, b) => {
        if (a.status === 'available' && b.status !== 'available') return -1;
        if (a.status !== 'available' && b.status === 'available') return 1;
        if (a.is_featured !== b.is_featured) return a.is_featured ? -1 : 1;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
    }
    return items;
  }, [initialListings, serverFilter, bindFilter, statusFilter, search, sortBy]);

  const availableCount = initialListings.filter((l) => l.status === 'available').length;
  const waHref = `https://wa.me/${initialConfig.whatsappNumber}?text=${encodeURIComponent(
    'Hi Shadow Store Admin, I am interested in buying a Free Fire account from shadowstorelk.com/accounts'
  )}`;

  if (!initialConfig.storefrontEnabled) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-6">
        <div className="rounded-2xl bg-[#110e24] border border-amber-500/40 p-8 sm:p-10 text-center space-y-4">
          <Clock className="w-10 h-10 text-amber-400 mx-auto" />
          <h1 className="text-2xl sm:text-3xl font-black text-white">
            Free Fire Accounts Store — Updating Inventory
          </h1>
          <p className="text-sm text-slate-300 max-w-xl mx-auto">
            Our Accounts Marketplace is temporarily paused while Admin refreshes verified stock. Reach us directly on WhatsApp for available accounts.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2"
            >
              <MessageCircle className="w-4 h-4" /> Ask on WhatsApp
            </a>
            <Link
              href="/games/free-fire"
              className="px-5 py-3 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2"
            >
              Free Fire Diamonds <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Breadcrumb */}
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-2 text-xs font-mono text-slate-400 border-b border-purple-950/30 pb-4"
      >
        <Link href="/" className="hover:text-cyan-400 flex items-center gap-1 transition-colors">
          <Home className="w-3.5 h-3.5" /> Home
        </Link>
        <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
        <span className="text-purple-300 font-bold">Free Fire Accounts</span>
      </nav>

      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-2xl bg-[#110e24] border border-purple-500/35 p-6 sm:p-8 shadow-2xl">
        <div className="absolute inset-0 cyber-grid opacity-25 pointer-events-none [mask-image:radial-gradient(ellipse_at_center,black_35%,transparent_80%)]" />
        <div className="laser-line w-full absolute top-0 left-0" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-mono font-bold uppercase tracking-wider">
              <ShieldCheck className="w-3.5 h-3.5" /> Admin Escrow Handover • {availableCount} Available Now
            </div>
            <h1 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
              Verified Free Fire Accounts Store
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Every listed account is checked by Shadow Store Admin before listing. Reserve securely online or via WhatsApp escrow, with guided email &amp; 2FA handover.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {initialConfig.allowSellSubmissions && (
              <Link
                href="/accounts/sell"
                className="px-5 py-3 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black uppercase tracking-wider inline-flex items-center gap-2 shadow-lg shadow-purple-900/40 transition-all min-h-[44px]"
              >
                <PlusCircle className="w-4 h-4" /> Sell Your Account
              </Link>
            )}
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="px-5 py-3 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/45 text-emerald-300 text-xs font-black uppercase tracking-wider inline-flex items-center gap-2 transition-all min-h-[44px]"
            >
              <MessageCircle className="w-4 h-4" /> WhatsApp Escrow
            </a>
          </div>
        </div>
      </section>

      {/* Filter & Search Bar */}
      <section className="p-4 rounded-2xl bg-[#110e24] border border-purple-950/60 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Evo guns, bundles, listing code (ACC-1024)..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400 mr-1">
            <SlidersHorizontal className="w-3.5 h-3.5 text-purple-400" /> Filters:
          </div>

          <select
            value={serverFilter}
            onChange={(e) => setServerFilter(e.target.value)}
            className="px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-slate-200 focus:outline-none focus:border-purple-500"
          >
            <option value="ALL">All Servers</option>
            <option value="SG">SG Server</option>
            <option value="MY">MY Server</option>
            <option value="BD">BD Server</option>
            <option value="IND">IND Server</option>
            <option value="ME">ME Server</option>
          </select>

          <select
            value={bindFilter}
            onChange={(e) => setBindFilter(e.target.value)}
            className="px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-slate-200 focus:outline-none focus:border-purple-500"
          >
            <option value="ALL">All Binds</option>
            <option value="Google">Google</option>
            <option value="Facebook">Facebook</option>
            <option value="VK">VK</option>
            <option value="Twitter">Twitter/X</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-slate-200 focus:outline-none focus:border-purple-500"
          >
            <option value="all">All Statuses</option>
            <option value="available">Available Only</option>
            <option value="reserved">Reserved</option>
            <option value="sold">Sold</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="px-3 py-2.5 rounded-xl bg-[#080711] border border-purple-950/70 text-xs text-slate-200 focus:outline-none focus:border-purple-500"
          >
            <option value="featured">Sort: Featured</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
            <option value="level_desc">Level: Highest First</option>
          </select>
        </div>
      </section>

      {/* Listings Grid */}
      {filtered.length === 0 ? (
        <div className="p-14 rounded-2xl bg-[#110e24] border border-purple-950/60 text-center space-y-3">
          <Sparkles className="w-10 h-10 text-purple-400/70 mx-auto" />
          <h2 className="text-lg font-bold text-white">No Matching Free Fire Accounts Yet</h2>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            {initialListings.length === 0
              ? 'New verified accounts are being added soon. Want to sell your own account or request a specific budget?'
              : 'Try clearing your filters or searching a different keyword.'}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            {initialConfig.allowSellSubmissions && (
              <Link
                href="/accounts/sell"
                className="px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5"
              >
                <PlusCircle className="w-4 h-4" /> Submit Account to Sell
              </Link>
            )}
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2.5 rounded-xl bg-[#080711] border border-emerald-500/40 text-emerald-300 text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5"
            >
              <MessageCircle className="w-4 h-4" /> Request Custom Budget
            </a>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((acc) => {
            const cover = acc.images[0] || null;
            const discountPct =
              acc.original_price_lkr && acc.original_price_lkr > acc.price_lkr
                ? Math.round(((acc.original_price_lkr - acc.price_lkr) / acc.original_price_lkr) * 100)
                : 0;

            return (
              <Link
                key={acc.id}
                href={`/accounts/${acc.id}`}
                className={`group rounded-2xl bg-[#110e24] border overflow-hidden flex flex-col justify-between transition-all ${
                  acc.status === 'available'
                    ? 'border-purple-950/70 hover:border-purple-500/70 hover:shadow-[0_0_28px_rgba(168,85,247,0.22)]'
                    : 'border-white/[0.06] opacity-80'
                }`}
              >
                <div>
                  {/* Cover Photo */}
                  <div className="relative h-52 bg-[#080711] overflow-hidden border-b border-white/[0.06]">
                    {cover ? (
                      <img
                        src={cover}
                        alt={acc.title}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-slate-600 gap-2">
                        <ImageIcon className="w-9 h-9" />
                        <span className="text-[11px] font-mono">Verified Account</span>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#110e24] via-transparent to-black/30" />

                    {/* Top Left Status Pill */}
                    <div className="absolute top-3 left-3 flex items-center gap-1.5">
                      {acc.status === 'available' && (
                        <span className="px-2.5 py-1 rounded-md bg-emerald-500/20 backdrop-blur-md border border-emerald-400/50 text-emerald-200 text-[10px] font-mono font-bold uppercase flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> Available
                        </span>
                      )}
                      {acc.status === 'reserved' && (
                        <span className="px-2.5 py-1 rounded-md bg-amber-500/25 backdrop-blur-md border border-amber-400/50 text-amber-200 text-[10px] font-mono font-bold uppercase flex items-center gap-1">
                          <Clock className="w-3 h-3" /> Reserved
                        </span>
                      )}
                      {acc.status === 'sold' && (
                        <span className="px-2.5 py-1 rounded-md bg-rose-500/25 backdrop-blur-md border border-rose-400/50 text-rose-200 text-[10px] font-mono font-bold uppercase flex items-center gap-1">
                          <Lock className="w-3 h-3" /> Sold
                        </span>
                      )}
                      {acc.is_featured && acc.status === 'available' && (
                        <span className="px-2 py-1 rounded-md bg-purple-600/80 backdrop-blur-md text-white text-[10px] font-mono font-bold uppercase flex items-center gap-1">
                          <Flame className="w-3 h-3" /> Hot
                        </span>
                      )}
                    </div>

                    {/* Top Right Code */}
                    <span className="absolute top-3 right-3 px-2 py-0.5 rounded bg-black/70 border border-white/10 text-[10px] font-mono font-bold text-cyan-300">
                      {acc.listing_code}
                    </span>

                    {/* Bottom Media Badges */}
                    <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-[10px] font-mono">
                      <span className="px-2 py-0.5 rounded bg-black/70 border border-white/10 text-slate-200 flex items-center gap-1">
                        <ImageIcon className="w-3 h-3 text-cyan-400" /> {acc.images.length} Photo{acc.images.length === 1 ? '' : 's'}
                      </span>
                      {acc.video_url && (
                        <span className="px-2 py-0.5 rounded bg-purple-600/80 text-white flex items-center gap-1 font-bold">
                          <PlayCircle className="w-3 h-3" /> Vault Video
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Specs Content */}
                  <div className="p-5 space-y-3">
                    <div>
                      <h2 className="text-base font-black text-white group-hover:text-purple-300 transition-colors line-clamp-1">
                        {acc.title}
                      </h2>
                      {acc.subtitle && (
                        <p className="text-xs text-slate-400 line-clamp-1 mt-0.5">{acc.subtitle}</p>
                      )}
                    </div>

                    {/* Quick Spec Chips */}
                    <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
                      <span className="px-2 py-1 rounded-lg bg-[#080711] border border-purple-950/80 text-cyan-300 font-bold">
                        Lv.{acc.account_level}
                      </span>
                      <span className="px-2 py-1 rounded-lg bg-[#080711] border border-purple-950/80 text-slate-200">
                        {acc.server_region} Server
                      </span>
                      <span className="px-2 py-1 rounded-lg bg-[#080711] border border-purple-950/80 text-purple-300">
                        {acc.bind_type} Bind
                      </span>
                      {acc.evo_guns_count > 0 && (
                        <span className="px-2 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 font-bold">
                          {acc.evo_guns_count} Evo Guns
                        </span>
                      )}
                    </div>

                    {acc.evo_guns_list && (
                      <p className="text-[11px] text-slate-400 line-clamp-2 leading-relaxed">
                        <span className="text-slate-300 font-semibold">Highlights:</span> {acc.evo_guns_list}
                      </p>
                    )}
                  </div>
                </div>

                {/* Price Footer */}
                <div className="px-5 pb-5 pt-3 border-t border-white/[0.06] flex items-end justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-mono uppercase text-slate-500 block">Price</span>
                    <div className="flex items-baseline gap-2">
                      <span className="text-lg font-black font-mono text-emerald-400">
                        LKR {acc.price_lkr.toLocaleString()}
                      </span>
                      {acc.original_price_lkr && acc.original_price_lkr > acc.price_lkr && (
                        <span className="text-xs font-mono text-slate-500 line-through">
                          LKR {acc.original_price_lkr.toLocaleString()}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {discountPct > 0 && (
                      <span className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-300 text-[10px] font-mono font-bold">
                        -{discountPct}%
                      </span>
                    )}
                    <span className="px-3 py-1.5 rounded-lg bg-purple-600/20 border border-purple-500/40 text-purple-200 text-xs font-bold group-hover:bg-purple-600 group-hover:text-white transition-all">
                      Inspect →
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {/* Independent Marketplace Notice */}
      <div className="p-4 rounded-xl bg-[#0e0c1f] border border-white/[0.06] text-[11px] text-slate-400 leading-relaxed flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
        <p>
          Shadow Store is an independent third-party gaming marketplace in Sri Lanka and is not affiliated with or endorsed by Garena. All account credentials are handed over privately via Admin escrow — never stored publicly on this website.
        </p>
      </div>
    </div>
  );
}
