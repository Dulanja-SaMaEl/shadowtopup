'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import {
  LayoutDashboard,
  ShoppingBag,
  Gamepad2,
  Package,
  Award,
  Users,
  Database,
  Sliders,
  Receipt,
  ExternalLink,
  LogOut,
  Menu,
  X,
  Wallet,
  Landmark,
  Snowflake,
  ThumbsUp,
  KeyRound,
  Trophy,
  UserCheck,
  Smartphone,
} from 'lucide-react';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [userName, setUserName] = useState('Admin User');
  const [userEmail, setUserEmail] = useState('admin@shadowstore.com');
  const [status, setStatus] = useState({ server: 'online', db: 'online', api: 'online' });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [playerApiQuota, setPlayerApiQuota] = useState<{ remaining: number; limit: number } | null>(null);

  // Lock background scroll & allow Escape key when mobile drawer is open
  useEffect(() => {
    if (!mobileSidebarOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileSidebarOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileSidebarOpen]);

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [pathname]);

  useEffect(() => {
    async function loadUser() {
      try {
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (!user) {
          if (typeof window !== 'undefined') {
            localStorage.removeItem('active_session_email');
            localStorage.removeItem('active_session_role');
            localStorage.removeItem('active_session_name');
            window.location.href = '/login';
          }
          return;
        }

        setUserEmail(user.email || 'admin@shadowstore.com');
        const { data: prof } = await supabase
          .from('profiles')
          .select('name, role')
          .eq('id', user.id)
          .single();

        if (prof?.name) setUserName(prof.name);

        const isUserAdmin =
          prof?.role === 'admin' ||
          user.email === 'admin@shadowstorelk.com' ||
          user.email === 'admin@shadowtopup.com' ||
          user.email === 'adminshadowstorelk.com@gmail.com' ||
          (user.email && user.email.includes('admin'));
        if (!isUserAdmin) {
          window.location.href = '/dashboard';
          return;
        }
      } catch (err) {
        console.error('Error loading admin profile:', err);
      }
    }
    loadUser();

    async function checkHealth() {
      try {
        const res = await fetch('/api/admin/health');
        if (res.ok) {
          const json = await res.json();
          if (json.services) {
            setStatus({
              server: json.services.database?.status === 'online' ? 'online' : 'offline',
              db: json.services.database?.status === 'online' ? 'online' : 'offline',
              api:
                json.services.renderScraper?.status === 'online' ||
                json.services.renderScraper?.status === 'standby'
                  ? 'online'
                  : 'offline',
            });
          }
        }
      } catch {}
    }
    checkHealth();

    async function loadQuota() {
      try {
        const res = await fetch('/api/admin/hlgaming-quota');
        if (res.ok) {
          const json = await res.json();
          if (json.quota) {
            setPlayerApiQuota({
              remaining: json.quota.remainingToday,
              limit: json.quota.dailyLimit,
            });
          }
        }
      } catch {}
    }
    loadQuota();
  }, []);

  const handleSignOut = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    window.location.href = '/login';
  };

  const navGroups = [
    {
      title: 'CORE OVERVIEW',
      items: [
        { label: 'Dashboard', href: '/admin/dashboard', icon: LayoutDashboard },
        { label: 'Orders', href: '/admin/orders', icon: ShoppingBag },
        { label: 'Games', href: '/admin/games', icon: Gamepad2 },
        { label: 'Products', href: '/admin/products', icon: Package },
        { label: 'Resellers', href: '/admin/resellers', icon: Award },
        { label: 'Users', href: '/admin/users', icon: Users },
        { label: 'FF Likes', href: '/admin/likes', icon: ThumbsUp },
        { label: 'FF Glory', href: '/admin/glory', icon: Trophy },
        { label: 'FF Accounts', href: '/admin/accounts', icon: UserCheck },
        { label: 'Seasonal Promo', href: '/admin/promotions', icon: Snowflake },
      ],
    },
    {
      title: 'PAYMENT & TOP-UP',
      items: [
        { label: 'Bank Details', href: '/admin/bank-details', icon: Landmark },
        { label: 'Shell Accounts', href: '/admin/shell-accounts', icon: Database },
        { label: 'Packages', href: '/admin/packages', icon: Package },
        { label: 'Pricing Rules', href: '/admin/pricing-rules', icon: Sliders },
        { label: 'Transactions', href: '/admin/transactions', icon: Receipt },
        { label: 'Shadow Wallet', href: '/admin/wallet', icon: Wallet },
        { label: 'eZ Cash API', href: '/admin/ezcash-api', icon: KeyRound },
        { label: 'ShadowPay App', href: '/admin/shadowpay', icon: Smartphone },
      ],
    },
  ];

  const mobileQuickTabs = [
    { label: 'Home', href: '/admin/dashboard', icon: LayoutDashboard },
    { label: 'Orders', href: '/admin/orders', icon: ShoppingBag },
    { label: 'Packages', href: '/admin/packages', icon: Package },
    { label: 'Wallet', href: '/admin/wallet', icon: Wallet },
  ];

  const sidebarContent = (
    <div className="flex flex-col h-full min-h-0">
      {/* Logo Brand (Pinned Top) */}
      <div className="px-5 py-4 flex items-center justify-between border-b border-purple-950/30 shrink-0">
        <Link href="/admin/dashboard" className="flex items-center gap-3 min-w-0">
          <Image
            src="/logo.png"
            alt="Shadow Admin Control Hub"
            width={160}
            height={48}
            className="h-8 sm:h-9 w-auto object-contain"
            priority
          />
        </Link>
        <button
          type="button"
          onClick={() => setMobileSidebarOpen(false)}
          aria-label="Close navigation menu"
          className="md:hidden text-slate-400 hover:text-white p-2 rounded-xl hover:bg-slate-900 min-w-[40px] min-h-[40px] flex items-center justify-center"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Scrollable Nav Items (Always reachable on every mobile height!) */}
      <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-5">
        {navGroups.map((group) => (
          <div key={group.title} className="space-y-1.5">
            <span className="px-3 text-[10px] font-extrabold uppercase tracking-widest text-slate-400">
              {group.title}
            </span>
            <nav className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileSidebarOpen(false)}
                    className={`flex items-center gap-3 px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-bold transition-all ${
                      isActive
                        ? 'bg-purple-600/20 border border-purple-500/40 text-purple-300 shadow-lg shadow-purple-950/50'
                        : 'text-slate-400 hover:text-white hover:bg-slate-900/60'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-purple-400' : 'text-slate-400'}`} />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>
        ))}
      </div>

      {/* User Card & Sign Out (Pinned Bottom) */}
      <div className="p-4 border-t border-purple-950/30 space-y-2.5 shrink-0 bg-[#121024]">
        <div className="flex items-center gap-3 p-2.5 rounded-2xl bg-slate-900/80 border border-slate-800">
          <div className="w-8 h-8 rounded-xl bg-purple-600/30 text-purple-300 font-bold text-xs flex items-center justify-center border border-purple-500/30 shrink-0">
            {userName.charAt(0).toUpperCase()}
          </div>
          <div className="overflow-hidden min-w-0">
            <h4 className="text-xs font-bold text-white truncate">{userName}</h4>
            <p className="text-[10px] font-mono text-slate-400 truncate">{userEmail}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSignOut}
          className="w-full py-2.5 min-h-[42px] rounded-xl bg-purple-950/40 hover:bg-purple-900/60 border border-purple-900/50 text-purple-300 text-xs font-bold flex items-center justify-center gap-2 transition-all"
        >
          <LogOut className="w-3.5 h-3.5" /> Sign Out
        </button>
      </div>
    </div>
  );

  const currentSectionTitle = pathname.replace('/admin/', '').replaceAll('-', ' ');

  return (
    <div className="admin-shell min-h-[100dvh] w-full max-w-full overflow-x-clip bg-[#0b0a14] text-slate-100 flex font-sans">
      {/* Desktop Sticky Sidebar Navigation */}
      <aside className="hidden md:flex md:sticky md:top-0 md:h-[100dvh] w-64 bg-[#121024] border-r border-purple-950/40 flex-col shrink-0">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex" role="dialog" aria-modal="true" aria-label="Admin navigation">
          <div
            className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-[#121024] border-r border-purple-950/40 z-10 flex flex-col h-[100dvh] shadow-2xl">
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Admin Area */}
      <div className="flex-1 flex flex-col min-w-0 w-full">
        {/* Sticky Top Header */}
        <header className="sticky top-0 z-30 h-14 sm:h-16 bg-[#121024]/95 backdrop-blur-md border-b border-purple-950/30 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white min-w-[40px] min-h-[40px] flex items-center justify-center shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-1.5 sm:gap-2 text-xs text-slate-400 font-medium min-w-0">
              <span className="hidden xs:inline shrink-0">Admin</span>
              <span className="hidden xs:inline shrink-0">›</span>
              <span className="text-slate-100 uppercase font-mono font-bold truncate max-w-[140px] sm:max-w-none">
                {currentSectionTitle || 'dashboard'}
              </span>
            </div>
          </div>

          {/* Status Indicators & View Store */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="hidden lg:flex items-center gap-3 px-3 py-1.5 rounded-full bg-slate-900/90 border border-slate-800 text-xs font-mono">
              <span className="flex items-center gap-1.5 text-emerald-400 font-bold">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                Server: {status.server === 'online' ? 'Online' : 'Offline'}
              </span>
              <span className="text-slate-700">|</span>
              <span className="flex items-center gap-1.5 text-emerald-400 font-bold">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                DB: {status.db === 'online' ? 'Online' : 'Offline'}
              </span>
              {playerApiQuota && (
                <>
                  <span className="text-slate-700">|</span>
                  <Link
                    href="/admin/dashboard"
                    className={`flex items-center gap-1.5 font-bold hover:underline transition-colors ${
                      playerApiQuota.remaining > 10
                        ? 'text-emerald-400'
                        : playerApiQuota.remaining > 3
                        ? 'text-amber-400'
                        : 'text-red-400'
                    }`}
                    title={`HL Gaming Player Verification: ${playerApiQuota.remaining}/${playerApiQuota.limit} requests left today`}
                  >
                    <span className="relative flex h-2 w-2">
                      <span
                        className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                          playerApiQuota.remaining > 10
                            ? 'bg-emerald-400'
                            : playerApiQuota.remaining > 3
                            ? 'bg-amber-400'
                            : 'bg-red-400'
                        }`}
                      />
                      <span
                        className={`relative inline-flex rounded-full h-2 w-2 ${
                          playerApiQuota.remaining > 10
                            ? 'bg-emerald-500'
                            : playerApiQuota.remaining > 3
                            ? 'bg-amber-500'
                            : 'bg-red-500'
                        }`}
                      />
                    </span>
                    Player API: {playerApiQuota.remaining}/{playerApiQuota.limit}
                  </Link>
                </>
              )}
            </div>

            {playerApiQuota && (
              <Link
                href="/admin/dashboard"
                className={`lg:hidden px-2 py-1.5 rounded-lg text-[10px] font-mono font-extrabold border uppercase flex items-center gap-1 ${
                  playerApiQuota.remaining > 10
                    ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                    : playerApiQuota.remaining > 3
                    ? 'bg-amber-950/40 border-amber-500/40 text-amber-300'
                    : 'bg-red-950/40 border-red-500/40 text-red-300'
                }`}
                title="HL Gaming Quota"
              >
                <span>API</span>
                <span>
                  {playerApiQuota.remaining}/{playerApiQuota.limit}
                </span>
              </Link>
            )}

            <Link
              href="/"
              target="_blank"
              className="px-2.5 sm:px-4 py-2 min-h-[38px] rounded-xl bg-purple-950/50 hover:bg-purple-900/60 border border-purple-800/50 text-xs font-bold text-purple-300 flex items-center gap-1.5 transition-all"
              title="Open Storefront"
            >
              <ExternalLink className="w-3.5 h-3.5" /> <span className="hidden sm:inline">View Store</span>
            </Link>
          </div>
        </header>

        {/* Content Body (extra bottom padding on mobile so sticky quick-nav never covers buttons) */}
        <main className="flex-1 p-3 sm:p-6 lg:p-8 pb-24 md:pb-8 min-w-0 w-full max-w-full overflow-x-clip">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Quick-Nav Bar (Thumb-friendly navigation on phones) */}
      <nav
        aria-label="Mobile admin quick navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#121024]/95 backdrop-blur-md border-t border-purple-950/60 px-2 pt-1.5 pb-[max(0.4rem,env(safe-area-inset-bottom))] grid grid-cols-5 gap-1 shadow-[0_-8px_24px_rgba(0,0,0,0.45)]"
      >
        {mobileQuickTabs.map((tab) => {
          const Icon = tab.icon;
          const active = pathname === tab.href;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[10px] font-bold transition-colors min-h-[44px] ${
                active
                  ? 'bg-purple-600/25 text-purple-200 border border-purple-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? 'text-purple-300' : 'text-slate-400'}`} />
              <span className="truncate max-w-full">{tab.label}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setMobileSidebarOpen(true)}
          className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[10px] font-bold transition-colors min-h-[44px] ${
            mobileSidebarOpen
              ? 'bg-purple-600/25 text-purple-200 border border-purple-500/40'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Menu className="w-4 h-4" />
          <span>All Menu</span>
        </button>
      </nav>
    </div>
  );
}
