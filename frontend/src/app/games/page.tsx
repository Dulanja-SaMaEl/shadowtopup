import type { Metadata } from 'next';
import Link from 'next/link';
import { Gamepad2, Zap, Clock, Lock, Sparkles, ChevronRight, Home, RefreshCw, ThumbsUp, Trophy } from 'lucide-react';
import { createClient } from '@supabase/supabase-js';
import { getRestockAlert } from '@/lib/restockAlertService';
import { getFFLikesConfig } from '@/lib/ffLikesStore';
import { getFFGloryConfig } from '@/lib/ffGloryStore';
import {
  SITE_NAME,
  createCanonicalUrl,
  generateBreadcrumbSchema,
} from '@/lib/seo';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface GameItem {
  id: string;
  title: string;
  slug: string;
  category: string;
  image_path?: string | null;
  description?: string | null;
  is_active: boolean;
}

const fallbackGames: GameItem[] = [
  {
    id: '1',
    title: 'Garena Free Fire ( SG / MY )',
    slug: 'free-fire',
    category: 'Battle Royale',
    image_path: 'https://images.unsplash.com/photo-1542751371-adc38448a05e?q=80&w=1000',
    description: 'Instant Garena Shell top-up for Free Fire diamonds with automated player UID verification.',
    is_active: true,
  },
  {
    id: '2',
    title: 'Mobile Legends: Bang Bang',
    slug: 'mobile-legends',
    category: 'MOBA',
    image_path: 'https://images.unsplash.com/photo-1511512578047-dfb367046420?q=80&w=1000',
    description: 'Direct top-up for Mobile Legends Diamonds and Weekly Diamond Pass.',
    is_active: false,
  },
  {
    id: '3',
    title: 'PUBG Mobile',
    slug: 'pubg-mobile',
    category: 'Battle Royale',
    image_path: 'https://images.unsplash.com/photo-1538481199705-c710c4e965fc?q=80&w=1000',
    description: 'Instant Unknown Cash (UC) top-up via Character ID.',
    is_active: false,
  },
  {
    id: '4',
    title: 'Call of Duty: Mobile',
    slug: 'codm',
    category: 'FPS',
    image_path: null,
    description: 'Fast CP top-ups with instant UID delivery.',
    is_active: false,
  },
];

export const metadata: Metadata = {
  title: 'Games Catalog | Instant Top-Up & Diamond Recharge | Shadow Store',
  description:
    'Browse supported gaming top-up titles on Shadow Store Sri Lanka. Recharge Free Fire diamonds, passes, and upcoming mobile titles with instant UID delivery.',
  alternates: {
    canonical: createCanonicalUrl('/games'),
  },
  openGraph: {
    title: `Games Catalog | ${SITE_NAME}`,
    description:
      'Browse supported gaming top-up titles on Shadow Store Sri Lanka. Recharge Free Fire diamonds, passes, and upcoming mobile titles.',
    url: createCanonicalUrl('/games'),
    type: 'website',
    siteName: SITE_NAME,
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
        alt: `${SITE_NAME} Games Catalog`,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: `Games Catalog | ${SITE_NAME}`,
    description: 'Browse supported gaming top-up titles on Shadow Store Sri Lanka.',
    images: ['/og-image.png'],
  },
};

async function getGamesCatalog(): Promise<GameItem[]> {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (supabaseUrl && supabaseKey) {
      const supabase = createClient(supabaseUrl, supabaseKey);
      const { data } = await supabase
        .from('games')
        .select('*')
        .order('is_active', { ascending: false })
        .order('created_at', { ascending: true });

      if (data && data.length > 0) {
        const sorted = [...data].sort((a: any, b: any) => {
          if (a.slug === 'free-fire') return -1;
          if (b.slug === 'free-fire') return 1;
          if (a.is_active && !b.is_active) return -1;
          if (!a.is_active && b.is_active) return 1;
          return 0;
        });
        return sorted as GameItem[];
      }
    }
  } catch (e) {
    // Fall back to defaults
  }
  return fallbackGames;
}

export default async function GamesCatalogPage() {
  const [games, restockAlert, likesConfig, gloryConfig] = await Promise.all([
    getGamesCatalog(),
    getRestockAlert(),
    getFFLikesConfig(),
    getFFGloryConfig(),
  ]);

  const breadcrumbSchema = generateBreadcrumbSchema([
    { name: 'Home', path: '/' },
    { name: 'Games Catalog', path: '/games' },
  ]);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-10">
        {/* Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="flex items-center gap-2 text-xs font-mono text-slate-400 border-b border-purple-950/30 pb-4"
        >
          <Link href="/" className="hover:text-cyan-400 flex items-center gap-1 transition-colors">
            <Home className="w-3.5 h-3.5" /> Home
          </Link>
          <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
          <span className="text-cyan-400 font-bold">Games Catalog</span>
        </nav>

        {/* Header with Cyber Grid */}
        <div className="relative overflow-hidden bg-[#110e24] border border-purple-950/60 rounded-xl p-6 sm:p-8 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 shadow-xl">
          <div className="absolute inset-0 cyber-grid opacity-30 pointer-events-none [mask-image:radial-gradient(ellipse_at_center,black_40%,transparent_80%)]" />
          <div className="laser-line w-full absolute top-0 left-0" />

          <div className="relative z-10 space-y-1">
            <div className="flex items-center gap-2 text-cyan-400 text-xs font-mono font-bold uppercase tracking-wider mb-1">
              <Gamepad2 className="w-4 h-4" /> RECHARGE CATALOG
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">Supported Games Catalog</h1>
            <p className="text-slate-300 text-xs sm:text-sm max-w-xl leading-relaxed">
              Select an active game to check available diamond packages, membership bundles, and live reseller prices in Sri Lanka.
            </p>
          </div>
        </div>

        {/* Games Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
          {/* Free Fire Profile Likes Service Card (Visible as Coming Soon until enabled in Admin) */}
          <Link
            href="/games/free-fire-likes"
            className={`group rounded-xl bg-[#110e24] border transition-all shadow-sm flex flex-col justify-between overflow-hidden ${
              likesConfig.customerEnabled
                ? 'border-cyan-500/50 hover:border-cyan-400 hover:shadow-[0_0_24px_rgba(6,182,212,0.22)]'
                : 'border-amber-500/35 hover:border-amber-400/60 hover:shadow-[0_0_20px_rgba(245,158,11,0.16)]'
            }`}
          >
            <div>
              <div className="relative h-44 bg-gradient-to-br from-[#0e1629] via-[#120d26] to-[#080711] overflow-hidden border-b border-white/[0.08] flex items-center justify-center">
                <div className="absolute inset-0 cyber-grid opacity-30 pointer-events-none" />
                <div className="relative z-10 flex flex-col items-center gap-2">
                  <div className="w-14 h-14 rounded-2xl bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center text-cyan-300 shadow-[0_0_24px_rgba(6,182,212,0.2)] group-hover:scale-105 transition-transform">
                    <ThumbsUp className="w-7 h-7" />
                  </div>
                  <span className="text-[11px] font-mono font-bold uppercase tracking-widest text-cyan-300/90">
                    100 / 200 • Daily Subs
                  </span>
                </div>
                {likesConfig.customerEnabled ? (
                  <span className="absolute top-3 left-3 px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono font-semibold uppercase tracking-wide">
                    Available Now
                  </span>
                ) : (
                  <span className="absolute top-3 left-3 px-2.5 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/45 text-amber-300 text-[10px] font-mono font-bold uppercase tracking-wide flex items-center gap-1">
                    <Clock className="w-3 h-3" /> Coming Soon
                  </span>
                )}
              </div>

              <div className="p-5">
                <span className="text-[11px] font-mono uppercase text-cyan-400 font-medium block mb-1">
                  Profile Boost Service
                </span>
                <h2 className="text-base font-bold text-white group-hover:text-cyan-300 transition-colors">
                  Free Fire Profile Likes
                </h2>
                <p className="text-xs text-slate-400 mt-2 line-clamp-2 leading-relaxed">
                  {likesConfig.customerEnabled
                    ? 'Instant 100 / 200 Free Fire profile likes & automated 7-day / 30-day daily subscriptions via UID.'
                    : 'Automated 100 / 200 profile likes & daily subscriptions launching soon with all Shadow Store payment methods.'}
                </p>
              </div>
            </div>

            <div className="p-5 pt-0">
              <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between">
                {likesConfig.customerEnabled ? (
                  <span className="text-xs text-cyan-300 font-medium flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-cyan-400" /> Instant UID Likes
                  </span>
                ) : (
                  <span className="text-xs text-amber-300 font-mono flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" /> Preview Packages
                  </span>
                )}
                <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-cyan-300 transition-colors" />
              </div>
            </div>
          </Link>

          {/* Free Fire Guild Glory Service Card (Visible as Coming Soon until enabled in Admin) */}
          <Link
            href="/games/free-fire-glory"
            className={`group rounded-xl bg-[#110e24] border transition-all shadow-sm flex flex-col justify-between overflow-hidden ${
              gloryConfig.customerEnabled
                ? 'border-amber-500/50 hover:border-amber-400 hover:shadow-[0_0_24px_rgba(245,158,11,0.22)]'
                : 'border-amber-500/35 hover:border-amber-400/60 hover:shadow-[0_0_20px_rgba(245,158,11,0.16)]'
            }`}
          >
            <div>
              <div className="relative h-44 bg-gradient-to-br from-[#23160a] via-[#120d26] to-[#080711] overflow-hidden border-b border-white/[0.08] flex items-center justify-center">
                <div className="absolute inset-0 cyber-grid opacity-30 pointer-events-none" />
                <div className="relative z-10 flex flex-col items-center gap-2">
                  <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300 shadow-[0_0_24px_rgba(245,158,11,0.2)] group-hover:scale-105 transition-transform">
                    <Trophy className="w-7 h-7" />
                  </div>
                  <span className="text-[11px] font-mono font-bold uppercase tracking-widest text-amber-300/90">
                    Auto Bot Groups • Live Tracker
                  </span>
                </div>
                {gloryConfig.customerEnabled ? (
                  <span className="absolute top-3 left-3 px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono font-semibold uppercase tracking-wide">
                    Available Now
                  </span>
                ) : (
                  <span className="absolute top-3 left-3 px-2.5 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/45 text-amber-300 text-[10px] font-mono font-bold uppercase tracking-wide flex items-center gap-1">
                    <Clock className="w-3 h-3" /> Coming Soon
                  </span>
                )}
              </div>

              <div className="p-5">
                <span className="text-[11px] font-mono uppercase text-amber-400 font-medium block mb-1">
                  Guild Boost Service
                </span>
                <h2 className="text-base font-bold text-white group-hover:text-amber-300 transition-colors">
                  Free Fire Guild Glory
                </h2>
                <p className="text-xs text-slate-400 mt-2 line-clamp-2 leading-relaxed">
                  {gloryConfig.customerEnabled
                    ? 'Automated multi-region Guild Glory bot groups with real-time progress bar and automatic target stop.'
                    : 'Automated Free Fire Guild Glory bot groups with live progress tracking launching soon.'}
                </p>
              </div>
            </div>

            <div className="p-5 pt-0">
              <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between">
                {gloryConfig.customerEnabled ? (
                  <span className="text-xs text-amber-300 font-medium flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-amber-400" /> Auto Guild Boost
                  </span>
                ) : (
                  <span className="text-xs text-amber-300 font-mono flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" /> Preview Packages
                  </span>
                )}
                <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-amber-300 transition-colors" />
              </div>
            </div>
          </Link>

          {games.map((game) => {
            const isPlayable = game.is_active || game.slug === 'free-fire';

            if (isPlayable) {
              return (
                <Link
                  key={game.slug}
                  href={`/games/${game.slug}`}
                  className="group rounded-xl bg-[#110e24] border border-purple-950/60 hover:border-purple-500/60 hover:shadow-[0_0_22px_rgba(168,85,247,0.25)] transition-all shadow-sm flex flex-col justify-between overflow-hidden"
                >
                  <div>
                    {/* Game Image Banner */}
                    <div className="relative h-44 bg-[#080711] overflow-hidden border-b border-white/[0.08]">
                      {game.image_path ? (
                        <img
                          src={game.image_path}
                          alt={`${game.title} Top Up`}
                          className="w-full h-full object-cover group-hover:scale-102 transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-[#080711] text-purple-400">
                          <Gamepad2 className="w-10 h-10" />
                        </div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-[#110e24] via-transparent to-transparent opacity-80" />
                      <span className="absolute top-3 left-3 px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono font-semibold uppercase tracking-wide">
                        Available Now
                      </span>

                      {restockAlert?.enabled && game.slug === 'free-fire' && (
                        <span className="absolute top-3 right-3 px-2 py-0.5 rounded-md bg-amber-500/25 border border-amber-500/60 text-amber-300 text-[10px] font-mono font-bold flex items-center gap-1 animate-pulse shadow-[0_0_10px_rgba(245,158,11,0.35)]">
                          <RefreshCw className="w-3 h-3 text-amber-400 animate-spin" />
                          <span>Restocking</span>
                        </span>
                      )}
                    </div>

                    <div className="p-5">
                      <span className="text-[11px] font-mono uppercase text-purple-400 font-medium block mb-1">
                        {game.category}
                      </span>
                      <h2 className="text-base font-bold text-white group-hover:text-purple-300 transition-colors flex items-center gap-2 flex-wrap">
                        <span>{game.title}</span>
                        {restockAlert?.enabled && game.slug === 'free-fire' && (
                          <span className="text-[10px] text-amber-400 font-mono font-bold flex items-center gap-1 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/30">
                            <RefreshCw className="w-3 h-3 animate-spin" /> Restocking Now
                          </span>
                        )}
                      </h2>
                      {game.description && (
                        <p className="text-xs text-slate-400 mt-2 line-clamp-2 leading-relaxed">
                          {game.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="p-5 pt-0">
                    <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between">
                      <span className="text-xs text-purple-300 font-medium flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-purple-400" /> Instant UID Delivery
                      </span>
                    </div>
                  </div>
                </Link>
              );
            }

            return (
              <div
                key={game.slug}
                className="relative rounded-xl bg-[#110e24]/40 border border-white/[0.04] opacity-75 flex flex-col justify-between select-none overflow-hidden"
              >
                <div className="relative h-44 bg-[#080711] overflow-hidden border-b border-white/[0.04] grayscale opacity-50">
                  {game.image_path ? (
                    <img
                      src={game.image_path}
                      alt={`${game.title} - Coming Soon`}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-[#080711] text-slate-600">
                      <Lock className="w-8 h-8" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#110e24] via-transparent to-transparent" />
                  <div className="absolute top-3 right-3 px-2 py-0.5 rounded-md bg-white/[0.05] border border-white/10 text-slate-400 text-[10px] font-mono font-medium uppercase tracking-wide flex items-center gap-1">
                    <Clock className="w-3 h-3" /> Coming Soon
                  </div>
                </div>

                <div className="p-5">
                  <span className="text-[11px] font-mono uppercase text-slate-500 block mb-1">
                    {game.category}
                  </span>
                  <h2 className="text-base font-semibold text-slate-400">
                    {game.title}
                  </h2>
                  {game.description && (
                    <p className="text-xs text-slate-500 mt-2 line-clamp-2 leading-relaxed">
                      {game.description}
                    </p>
                  )}
                </div>

                <div className="p-5 pt-0">
                  <div className="pt-3 border-t border-white/[0.04] flex items-center justify-between">
                    <span className="text-xs text-slate-500 font-mono flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" /> Under Development
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
