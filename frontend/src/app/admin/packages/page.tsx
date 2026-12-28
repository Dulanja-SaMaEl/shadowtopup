'use client';

import { useState, useEffect, useRef } from 'react';
import { Package } from '@/types/database';
import Pagination from '@/components/Pagination';
import {
  Plus,
  Edit2,
  Trash2,
  X,
  Sparkles,
  Check,
  Zap,
  CheckCircle2,
  AlertCircle,
  Upload,
  Loader2,
  Camera,
  Crown,
  Target,
  Diamond,
  Layers,
  BarChart3,
  Globe,
  RefreshCw,
  TrendingUp,
  ShoppingBag,
  Coins,
  ArrowUpDown,
  Search,
  SlidersHorizontal,
  Calendar,
} from 'lucide-react';

const DIAMOND_CDN = 'https://cdn-gop.garenanow.com/gop/app/0000/100/067/point.png';
const WEEKLY_PASS_CDN = 'https://cdn-gop.garenanow.com/gop/app/0000/100/067/rebate/0000/000/002/logo.png';
const WEEKLY_LITE_CDN = 'https://cdn-gop.garenanow.com/gop/app/0000/100/067/rebate/0000/004/010/logo.png';
const MONTHLY_PASS_CDN = 'https://cdn-gop.garenanow.com/gop/app/0000/100/067/rebate/0000/081/041/logo.png';

type ShellRegion = 'MY' | 'SG';

interface RoutingRule {
  shell_region: ShellRegion;
  shell_account_id?: string | null;
  shell_cost_override?: number | null;
}

interface ShellAccountSummary {
  id: string;
  account_username: string;
  available_balance: number;
  shell_region: ShellRegion;
  buying_shell_amount: number;
  buying_base_price: number;
  unit_shell_cost: number;
  is_main: boolean;
  is_active: boolean;
}

interface RegionSummary {
  my: { totalShells: number; accountsCount: number; totalValueLkr: number; avgUnitCost: number };
  sg: { totalShells: number; accountsCount: number; totalValueLkr: number; avgUnitCost: number };
}

interface PackageAnalyticsRow {
  packageName: string;
  packageId: string | null;
  packageType: string;
  imageUrl: string | null;
  activeRouteRegion: ShellRegion;
  activeShellCost: number;
  ordersCount: number;
  myOrdersCount: number;
  sgOrdersCount: number;
  totalSalesLkr: number;
  totalShells: number;
  totalCostLkr: number;
  totalProfitLkr: number;
  marginPercent: number;
  avgOrderValueLkr: number;
  avgProfitPerOrderLkr: number;
}

interface PackageAnalyticsResponse {
  success: boolean;
  range: string;
  rates: { myUnitCost: number; sgUnitCost: number };
  totals: {
    grandOrders: number;
    grandSalesLkr: number;
    grandShells: number;
    grandCostLkr: number;
    grandProfitLkr: number;
    grandMarginPercent: number;
  };
  packages: PackageAnalyticsRow[];
}

function isWeeklyLiteName(name?: string | null): boolean {
  return String(name || '').toLowerCase().includes('lite');
}

export default function AdminPackagesPage() {
  const [packages, setPackages] = useState<Package[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [selectedPkg, setSelectedPkg] = useState<Package | null>(null);

  // Main view switcher: Catalog & Shell Routing vs Sales & Profit by Package
  const [viewMode, setViewMode] = useState<'catalog' | 'analytics'>('catalog');

  // Quick Image Modal State
  const [isImageModalOpen, setIsImageModalOpen] = useState(false);
  const [imageModalPkg, setImageModalPkg] = useState<Package | null>(null);
  const [modalImageUrl, setModalImageUrl] = useState('');
  const [modalUploading, setModalUploading] = useState(false);
  const modalFileInputRef = useRef<HTMLInputElement | null>(null);

  // Form fields
  const [packageName, setPackageName] = useState('');
  const [packageType, setPackageType] = useState('diamond');
  const [diamondAmount, setDiamondAmount] = useState('100');
  const [shellCost, setShellCost] = useState('100');
  const [normalPrice, setNormalPrice] = useState('350.00');
  const [silverPrice, setSilverPrice] = useState('320.00');
  const [goldPrice, setGoldPrice] = useState('300.00');
  const [imageUrl, setImageUrl] = useState(DIAMOND_CDN);
  const [badge, setBadge] = useState('STARTER');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formUploading, setFormUploading] = useState(false);
  const formFileInputRef = useRef<HTMLInputElement | null>(null);

  // Filter tabs for admin view
  const [adminTab, setAdminTab] = useState<'all' | 'membership' | 'levelup' | 'diamond' | 'inactive'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [toastMsg, setToastMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Multi-region shell routing & pricing state
  const [basePrice1300, setBasePrice1300] = useState<number>(3380);
  const [routingMap, setRoutingMap] = useState<Record<string, RoutingRule>>({});
  const [shellAccounts, setShellAccounts] = useState<ShellAccountSummary[]>([]);
  const [regionSummary, setRegionSummary] = useState<RegionSummary>({
    my: { totalShells: 0, accountsCount: 0, totalValueLkr: 0, avgUnitCost: 3380 / 1300 },
    sg: { totalShells: 0, accountsCount: 0, totalValueLkr: 0, avgUnitCost: 3000 / 1000 },
  });
  const [savingRouteId, setSavingRouteId] = useState<string | null>(null);
  const [overrideEditPkgId, setOverrideEditPkgId] = useState<string | null>(null);
  const [overrideInputValue, setOverrideInputValue] = useState<string>('');

  // Package-wise sales & profit analytics state
  const todayColombo = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
  const [analyticsRange, setAnalyticsRange] = useState<'all' | 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'custom'>('all');
  const [customStartDate, setCustomStartDate] = useState<string>(todayColombo);
  const [customEndDate, setCustomEndDate] = useState<string>(todayColombo);
  const [analyticsSort, setAnalyticsSort] = useState<'profit' | 'sales' | 'orders' | 'margin'>('profit');
  const [analyticsSearch, setAnalyticsSearch] = useState('');
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsData, setAnalyticsData] = useState<PackageAnalyticsResponse | null>(null);

  const myUnitShellCost = regionSummary.my.avgUnitCost || (basePrice1300 || 3380) / 1300;
  const sgUnitShellCost = regionSummary.sg.avgUnitCost || 3000 / 1000;

  const resolvePackageCostInfo = (pkg: Package) => {
    const nameKey = String(pkg.package_name || '').trim().toLowerCase();
    const customRule = routingMap[pkg.id] || routingMap[nameKey] || null;
    const activeAccounts = shellAccounts.filter((a) => a.is_active !== false);
    const hasActiveSg = activeAccounts.some((a) => a.shell_region === 'SG');

    let region: ShellRegion = 'MY';
    let pinnedAccount: ShellAccountSummary | null = null;
    let shellCostOverride: number | null = null;

    if (customRule) {
      region = customRule.shell_region === 'SG' ? 'SG' : 'MY';
      if (customRule.shell_account_id) {
        const found = activeAccounts.find((a) => a.id === customRule.shell_account_id);
        if (found) {
          pinnedAccount = found;
          region = found.shell_region;
        }
      }
      if (customRule.shell_cost_override && customRule.shell_cost_override > 0) {
        shellCostOverride = Number(customRule.shell_cost_override);
      }
    } else if (isWeeklyLiteName(pkg.package_name) && hasActiveSg) {
      region = 'SG';
    }

    const effectiveShells =
      shellCostOverride && shellCostOverride > 0
        ? shellCostOverride
        : region === 'SG' && isWeeklyLiteName(pkg.package_name)
        ? 14
        : Number(pkg.shell_cost || 0);

    const effectiveUnitCost = pinnedAccount
      ? Number(pinnedAccount.unit_shell_cost || (region === 'SG' ? sgUnitShellCost : myUnitShellCost))
      : region === 'SG'
      ? sgUnitShellCost
      : myUnitShellCost;

    const effectiveBaseCostLkr = effectiveShells * effectiveUnitCost;
    const selectValue = pinnedAccount ? `acc:${pinnedAccount.id}` : `reg:${region}`;

    return {
      region,
      pinnedAccount,
      shellCostOverride,
      effectiveShells,
      effectiveUnitCost,
      effectiveBaseCostLkr,
      selectValue,
      isCustomRule: Boolean(customRule),
    };
  };

  const modalRouteInfo = selectedPkg ? resolvePackageCostInfo(selectedPkg) : null;
  const modalUnitShellCost = modalRouteInfo ? modalRouteInfo.effectiveUnitCost : myUnitShellCost;

  const showToast = (type: 'success' | 'error', text: string) => {
    setToastMsg({ type, text });
    setTimeout(() => setToastMsg(null), 5000);
  };

  const loadPackages = async () => {
    setLoading(true);
    try {
      const [pkgRes, routingRes] = await Promise.all([
        fetch('/api/admin/packages', { cache: 'no-store' }),
        fetch('/api/admin/packages/routing', { cache: 'no-store' }),
      ]);
      const data = await pkgRes.json();
      if (data.success && data.packages) {
        setPackages(data.packages);
      }
      const routeData = await routingRes.json();
      if (routeData.success) {
        if (routeData.routingMap) setRoutingMap(routeData.routingMap);
        if (Array.isArray(routeData.shellAccounts)) setShellAccounts(routeData.shellAccounts);
        if (routeData.regionSummary) setRegionSummary(routeData.regionSummary);
        if (routeData.pricingRules?.basePrice1300) {
          setBasePrice1300(Number(routeData.pricingRules.basePrice1300));
        }
      }
    } catch (e) {
      console.error('Error fetching admin packages or routing:', e);
    }
    setLoading(false);
  };

  const loadAnalytics = async (
    range = analyticsRange,
    startDate = customStartDate,
    endDate = customEndDate
  ) => {
    setAnalyticsLoading(true);
    try {
      const qs = new URLSearchParams({ range });
      if (range === 'custom') {
        if (startDate) qs.set('startDate', startDate);
        if (endDate) qs.set('endDate', endDate);
      }
      const res = await fetch(`/api/admin/packages/analytics?${qs.toString()}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (data.success) {
        setAnalyticsData(data);
      } else {
        showToast('error', data.message || 'Failed to load package analytics');
      }
    } catch (e) {
      console.error('Error loading package analytics:', e);
      showToast('error', 'Network error loading package analytics');
    } finally {
      setAnalyticsLoading(false);
    }
  };

  const handleSavePackageRoute = async (
    pkg: Package,
    params: {
      shellRegion: ShellRegion;
      shellAccountId: string | null;
      shellCostOverride: number | null;
    }
  ) => {
    setSavingRouteId(pkg.id);
    try {
      const res = await fetch('/api/admin/packages/routing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          packageId: pkg.id,
          packageName: pkg.package_name,
          shellRegion: params.shellRegion,
          shellAccountId: params.shellAccountId,
          shellCostOverride: params.shellCostOverride,
        }),
      });
      const data = await res.json();
      if (data.success && data.routingMap) {
        setRoutingMap(data.routingMap);
        setOverrideEditPkgId(null);
        showToast('success', data.message || `Updated shell routing for "${pkg.package_name}"`);
      } else {
        showToast('error', data.message || 'Failed to save routing');
      }
    } catch (err: any) {
      showToast('error', err?.message || 'Network error updating routing');
    } finally {
      setSavingRouteId(null);
    }
  };

  useEffect(() => {
    loadPackages();
  }, []);

  useEffect(() => {
    if (viewMode === 'analytics') {
      loadAnalytics(analyticsRange, customStartDate, customEndDate);
    }
  }, [viewMode, analyticsRange]);

  const autoCalculatePrices = () => {
    const shells = modalRouteInfo ? modalRouteInfo.effectiveShells : parseInt(shellCost) || 100;
    const baseCostLkr = shells * modalUnitShellCost;
    const recNormal = Math.round(baseCostLkr * 1.35);
    const recSilver = Math.round(baseCostLkr * 1.23);
    const recGold = Math.round(baseCostLkr * 1.15);

    setNormalPrice(recNormal.toFixed(2));
    setSilverPrice(recSilver.toFixed(2));
    setGoldPrice(recGold.toFixed(2));
  };

  // Upload image from file to API
  const handleUploadImageFile = async (
    file: File,
    onSuccess: (url: string) => void,
    setUploadState: (val: boolean) => void
  ) => {
    setUploadState(true);
    try {
      const formData = new FormData();
      formData.append('image', file);

      const res = await fetch('/api/admin/packages/upload', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (data.success && data.url) {
        onSuccess(data.url);
        showToast('success', 'Image uploaded successfully!');
      } else {
        showToast('error', data.message || 'Image upload failed');
      }
    } catch (err: any) {
      console.error('Error uploading image file:', err);
      showToast('error', err.message || 'Network error uploading image');
    } finally {
      setUploadState(false);
    }
  };

  const handleAddPackage = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);

    const payload = {
      package_name: packageName,
      package_type: packageType,
      diamond_amount: parseInt(diamondAmount) || 100,
      shell_cost: parseInt(shellCost) || 100,
      normal_price: parseFloat(normalPrice) || 350.0,
      silver_price: parseFloat(silverPrice) || 320.0,
      gold_price: parseFloat(goldPrice) || 300.0,
      image_url: imageUrl || DIAMOND_CDN,
      badge: badge || null,
      is_active: isActive,
    };

    try {
      const res = await fetch('/api/admin/packages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.success && data.package) {
        setPackages([...packages, data.package]);
        showToast('success', `Created package "${packageName}" successfully!`);
        setIsAddModalOpen(false);
        resetForm();
      } else {
        showToast('error', data.message || 'Failed to add package');
        await loadPackages();
      }
    } catch (err: any) {
      console.error('Error adding package:', err);
      showToast('error', 'Network error adding package');
    } finally {
      setSaving(false);
    }
  };

  const handleEditPackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPkg) return;
    setSaving(true);

    const payload = {
      id: selectedPkg.id,
      package_name: packageName,
      package_type: packageType,
      diamond_amount: parseInt(diamondAmount) || 100,
      shell_cost: parseInt(shellCost) || 100,
      normal_price: parseFloat(normalPrice) || 350.0,
      silver_price: parseFloat(silverPrice) || 320.0,
      gold_price: parseFloat(goldPrice) || 300.0,
      image_url: imageUrl || DIAMOND_CDN,
      badge: badge || null,
      is_active: isActive,
    };

    try {
      const res = await fetch('/api/admin/packages', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.success && data.package) {
        setPackages(packages.map((p) => (p.id === selectedPkg.id ? data.package : p)));
        showToast('success', `Package "${packageName}" updated successfully!`);
        setIsEditModalOpen(false);
        setSelectedPkg(null);
        resetForm();
      } else {
        showToast('error', data.message || 'Failed to update package');
        await loadPackages();
      }
    } catch (err: any) {
      console.error('Error updating package:', err);
      showToast('error', 'Network error updating package');
    } finally {
      setSaving(false);
    }
  };

  // 1-Click Save from Quick Image Modal
  const handleSaveModalImage = async () => {
    if (!imageModalPkg) return;
    setSaving(true);

    try {
      const res = await fetch('/api/admin/packages', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: imageModalPkg.id,
          image_url: modalImageUrl,
        }),
      });
      const data = await res.json();
      if (data.success && data.package) {
        setPackages(packages.map((p) => (p.id === imageModalPkg.id ? { ...p, image_url: modalImageUrl } : p)));
        showToast('success', `Image updated for "${imageModalPkg.package_name}"!`);
        setIsImageModalOpen(false);
        setImageModalPkg(null);
      } else {
        showToast('error', data.message || 'Failed to update image');
      }
    } catch (err: any) {
      showToast('error', err.message || 'Network error updating image');
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePackage = async (id: string) => {
    if (!confirm('Are you sure you want to delete this package from the database?')) return;
    try {
      const res = await fetch(`/api/admin/packages?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        setPackages(packages.filter((p) => p.id !== id));
        showToast('success', 'Package deleted successfully.');
      } else {
        showToast('error', data.message || 'Failed to delete package');
      }
    } catch (err) {
      console.error('Error deleting package:', err);
      showToast('error', 'Network error deleting package');
    }
  };

  const openAddModal = () => {
    setSelectedPkg(null);
    resetForm();
    setIsAddModalOpen(true);
  };

  const openEditModal = (pkg: Package) => {
    setSelectedPkg(pkg);
    setPackageName(pkg.package_name);
    setPackageType(pkg.package_type || 'diamond');
    setDiamondAmount(pkg.diamond_amount.toString());
    setShellCost(pkg.shell_cost.toString());
    setNormalPrice(pkg.normal_price.toString());
    setSilverPrice((pkg.silver_price || 0).toString());
    setGoldPrice((pkg.gold_price || 0).toString());
    setImageUrl(pkg.image_url || DIAMOND_CDN);
    setBadge(pkg.badge || '');
    setIsActive(pkg.is_active !== undefined ? pkg.is_active : true);
    setIsEditModalOpen(true);
  };

  const openQuickImageModal = (pkg: Package) => {
    setImageModalPkg(pkg);
    setModalImageUrl(pkg.image_url || DIAMOND_CDN);
    setIsImageModalOpen(true);
  };

  const resetForm = () => {
    setPackageName('100 Diamond');
    setPackageType('diamond');
    setDiamondAmount('100');
    setShellCost('50');
    setNormalPrice('350.00');
    setSilverPrice('320.00');
    setGoldPrice('300.00');
    setImageUrl(DIAMOND_CDN);
    setBadge('STARTER');
    setIsActive(true);
  };

  const [syncingOfficial, setSyncingOfficial] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  const handleSyncOfficial = async () => {
    setSyncingOfficial(true);
    setSyncMsg(null);
    try {
      const res = await fetch('/api/admin/packages/sync-official', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setSyncMsg(data.message);
        await loadPackages();
      } else {
        setSyncMsg(data.message || 'Error syncing packages');
      }
    } catch (err) {
      console.error('Error syncing official packages:', err);
      setSyncMsg('Network error syncing packages');
    } finally {
      setSyncingOfficial(false);
    }
  };

  // Group and sort packages: 1st Memberships, 2nd Level Up, 3rd Diamonds
  const getCategoryWeight = (pkg: Package) => {
    if (pkg.package_type === 'weekly_pass' || pkg.package_type === 'monthly_pass' || pkg.package_type === 'evo_access') {
      return 1;
    }
    if (pkg.package_type === 'levelup_pass') {
      return 2;
    }
    return 3;
  };

  const activePackages = packages.filter((p) => p.is_active);
  const inactivePackages = packages.filter((p) => !p.is_active);

  const displayedPackages = packages
    .filter((pkg) => {
      if (adminTab === 'inactive') return !pkg.is_active;
      if (!pkg.is_active) return false;
      if (adminTab === 'all') return true;
      if (adminTab === 'membership') {
        return pkg.package_type === 'weekly_pass' || pkg.package_type === 'monthly_pass' || pkg.package_type === 'evo_access';
      }
      if (adminTab === 'levelup') {
        return pkg.package_type === 'levelup_pass';
      }
      if (adminTab === 'diamond') {
        return pkg.package_type === 'diamond';
      }
      return true;
    })
    .sort((a, b) => {
      const weightA = getCategoryWeight(a);
      const weightB = getCategoryWeight(b);
      if (weightA !== weightB) return weightA - weightB;
      return (a.diamond_amount || 0) - (b.diamond_amount || 0) || (a.shell_cost || 0) - (b.shell_cost || 0);
    });

  const countMemberships = activePackages.filter(
    (p) => p.package_type === 'weekly_pass' || p.package_type === 'monthly_pass' || p.package_type === 'evo_access'
  ).length;
  const countLevelUp = activePackages.filter((p) => p.package_type === 'levelup_pass').length;
  const countDiamonds = activePackages.filter((p) => p.package_type === 'diamond').length;

  const activeShellAccounts = shellAccounts.filter((a) => a.is_active !== false);

  const sortedAnalyticsRows = (analyticsData?.packages || [])
    .filter((row) => {
      if (!analyticsSearch.trim()) return true;
      return row.packageName.toLowerCase().includes(analyticsSearch.trim().toLowerCase());
    })
    .slice()
    .sort((a, b) => {
      if (analyticsSort === 'sales') return b.totalSalesLkr - a.totalSalesLkr;
      if (analyticsSort === 'orders') return b.ordersCount - a.ordersCount;
      if (analyticsSort === 'margin') return b.marginPercent - a.marginPercent;
      return b.totalProfitLkr - a.totalProfitLkr;
    });

  const maxRowProfit = Math.max(1, ...sortedAnalyticsRows.map((r) => Math.max(0, r.totalProfitLkr)));
  const modalPreviewShells = modalRouteInfo ? modalRouteInfo.effectiveShells : parseInt(shellCost) || 0;
  const modalPreviewCostLkr = modalPreviewShells * modalUnitShellCost;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-black text-white uppercase tracking-wider">Free Fire Packages</h1>
          <p className="text-xs text-slate-400 mt-1">
            Manage packages, MY/SG shell routing, live cost &amp; profit margins, and package-wise sales analytics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={handleSyncOfficial}
            disabled={syncingOfficial}
            className="px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-bold text-xs uppercase tracking-wider flex items-center gap-2 shadow-lg shadow-cyan-600/30 transition-all"
          >
            <Sparkles className="w-4 h-4" />
            {syncingOfficial ? 'Syncing Official Garena Shells...' : 'Sync Official Packages'}
          </button>

          <button
            onClick={openAddModal}
            className="px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs uppercase tracking-wider flex items-center gap-2 shadow-lg shadow-purple-600/30 transition-all"
          >
            <Plus className="w-4 h-4" /> Add New Package
          </button>
        </div>
      </div>

      {/* Primary View Switcher & Live MY/SG Unit Cost Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div className="inline-flex p-1 rounded-2xl bg-[#0e0c1f] border border-purple-950/60">
          <button
            type="button"
            onClick={() => setViewMode('catalog')}
            className={`px-4 py-2 rounded-xl text-xs font-mono font-bold flex items-center gap-2 transition-all ${
              viewMode === 'catalog'
                ? 'bg-purple-600 text-white shadow-md shadow-purple-600/30'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Catalog &amp; Shell Routing
          </button>
          <button
            type="button"
            onClick={() => setViewMode('analytics')}
            className={`px-4 py-2 rounded-xl text-xs font-mono font-bold flex items-center gap-2 transition-all ${
              viewMode === 'analytics'
                ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Sales &amp; Profit by Package
          </button>
        </div>

        {/* Live MY / SG Unit Cost Strip */}
        <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-mono">
          <div className="px-3 py-1.5 rounded-xl bg-[#141229] border border-purple-900/50 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-purple-400" />
            <span className="text-slate-400">MY (lkshell):</span>
            <span className="text-white font-bold">LKR {myUnitShellCost.toFixed(2)}/sh</span>
            <span className="text-slate-500">· {(regionSummary.my?.totalShells ?? 0).toLocaleString()} sh</span>
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-[#141229] border border-cyan-900/50 flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${(regionSummary.sg?.accountsCount ?? 0) > 0 ? 'bg-cyan-400' : 'bg-amber-400'}`} />
            <span className="text-slate-400">SG (lksgshell):</span>
            <span className="text-cyan-300 font-bold">LKR {sgUnitShellCost.toFixed(2)}/sh</span>
            <span className="text-slate-500">
              {(regionSummary.sg?.accountsCount ?? 0) > 0
                ? `· ${(regionSummary.sg?.totalShells ?? 0).toLocaleString()} sh`
                : '· No SG account yet'}
            </span>
          </div>
        </div>
      </div>

      {syncMsg && (
        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-mono text-xs font-bold flex items-center justify-between">
          <span>{syncMsg}</span>
          <button onClick={() => setSyncMsg(null)} className="text-emerald-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {toastMsg && (
        <div
          className={`p-4 rounded-2xl border flex items-center justify-between font-mono text-xs font-bold animate-in fade-in slide-in-from-top-2 duration-200 ${
            toastMsg.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : 'bg-red-500/10 border-red-500/30 text-red-400'
          }`}
        >
          <div className="flex items-center gap-2">
            {toastMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            <span>{toastMsg.text}</span>
          </div>
          <button onClick={() => setToastMsg(null)} className="opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {viewMode === 'catalog' ? (
        <>
          {/* Admin Category Filter Tabs */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
            {[
              { id: 'all', label: `All Active (${activePackages.length})`, icon: null },
              { id: 'membership', label: `1. Memberships (${countMemberships})`, icon: Crown },
              { id: 'levelup', label: `2. Level Up (${countLevelUp})`, icon: Target },
              { id: 'diamond', label: `3. Diamonds (${countDiamonds})`, icon: Diamond },
              ...(inactivePackages.length > 0 ? [{ id: 'inactive', label: `Archived (${inactivePackages.length})`, icon: null }] : []),
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    setAdminTab(tab.id as any);
                    setCurrentPage(1);
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-mono font-bold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                    adminTab === tab.id
                      ? 'bg-purple-600 text-white shadow-md shadow-purple-600/30'
                      : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-white hover:border-slate-700'
                  }`}
                >
                  {Icon && <Icon className="w-3.5 h-3.5" />}
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Packages Table */}
          <div className="p-6 rounded-3xl bg-[#141229] border border-purple-950/40 space-y-6 shadow-2xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0e0c1f] text-[10px] font-mono uppercase text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="p-4">Package</th>
                    <th className="p-4">Shell Routing</th>
                    <th className="p-4">Effective Shell Cost</th>
                    <th className="p-4">Calculated Prices (N / S / G)</th>
                    <th className="p-4">Est. Profit</th>
                    <th className="p-4">Status</th>
                    <th className="p-4">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-slate-400 font-mono">
                        Loading database packages...
                      </td>
                    </tr>
                  ) : displayedPackages.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-slate-400 font-mono">
                        No packages found in this category.
                      </td>
                    </tr>
                  ) : (
                    displayedPackages.slice((currentPage - 1) * pageSize, currentPage * pageSize).map((pkg) => {
                      const routeInfo = resolvePackageCostInfo(pkg);
                      const baseCost = routeInfo.effectiveBaseCostLkr;
                      const normalProfit = Number(pkg.normal_price) - baseCost;
                      const silverProfit = Number(pkg.silver_price || 0) - baseCost;
                      const goldProfit = Number(pkg.gold_price || 0) - baseCost;
                      const margin = Number(pkg.normal_price) > 0 ? (normalProfit / Number(pkg.normal_price)) * 100 : 0;
                      const isSavingThisRoute = savingRouteId === pkg.id;
                      const isEditingOverride = overrideEditPkgId === pkg.id;

                      return (
                        <tr key={pkg.id} className="hover:bg-slate-900/40 transition-colors">
                          <td className="p-4">
                            <div className="flex items-center gap-3">
                              {/* Image with quick Change Image button */}
                              <div
                                onClick={() => openQuickImageModal(pkg)}
                                className="relative group cursor-pointer w-10 h-10 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center p-1 shrink-0 overflow-hidden hover:border-cyan-500 transition-all"
                                title="Click to change package image"
                              >
                                {pkg.image_url ? (
                                  <img src={pkg.image_url} alt="" className="w-full h-full object-contain" />
                                ) : (
                                  <Zap className="w-4 h-4 text-purple-400" />
                                )}
                                <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                  <Camera className="w-3.5 h-3.5 text-white" />
                                </div>
                              </div>

                              <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h5 className="font-bold text-white text-xs">{pkg.package_name}</h5>
                                  {pkg.badge && (
                                    <span className="px-1.5 py-0.5 rounded bg-purple-600/80 text-[8px] font-mono font-extrabold uppercase text-white">
                                      {pkg.badge}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                  <span className="text-[10px] text-cyan-400 font-mono">
                                    {pkg.diamond_amount > 0 ? `${pkg.diamond_amount} Diamonds` : 'Subscription Pass'}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-[8px] font-mono uppercase text-slate-400">
                                    {pkg.package_type || 'DIAMOND'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => openQuickImageModal(pkg)}
                                    className="text-[9px] text-slate-500 hover:text-cyan-400 underline font-mono"
                                  >
                                    Edit Image
                                  </button>
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Per-Package Shell Account / Region Toggle */}
                          <td className="p-4">
                            <div className="space-y-1.5 min-w-[205px]">
                              <div className="flex items-center gap-1.5">
                                <select
                                  value={routeInfo.selectValue}
                                  disabled={isSavingThisRoute}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    if (val.startsWith('acc:')) {
                                      const accId = val.slice(4);
                                      const acc = activeShellAccounts.find((a) => a.id === accId);
                                      if (acc) {
                                        handleSavePackageRoute(pkg, {
                                          shellRegion: acc.shell_region,
                                          shellAccountId: acc.id,
                                          shellCostOverride: routeInfo.shellCostOverride,
                                        });
                                      }
                                    } else {
                                      const nextRegion: ShellRegion = val === 'reg:SG' ? 'SG' : 'MY';
                                      handleSavePackageRoute(pkg, {
                                        shellRegion: nextRegion,
                                        shellAccountId: null,
                                        shellCostOverride: routeInfo.shellCostOverride,
                                      });
                                    }
                                  }}
                                  aria-label={`Shell account routing for ${pkg.package_name}`}
                                  className={`w-full px-2.5 py-1.5 rounded-xl text-[11px] font-mono font-bold border bg-[#0e0c1f] focus:outline-none transition-colors ${
                                    routeInfo.region === 'SG'
                                      ? 'border-cyan-500/50 text-cyan-300 focus:border-cyan-400'
                                      : 'border-purple-800/60 text-purple-200 focus:border-purple-500'
                                  }`}
                                >
                                  <optgroup label="Auto Region Pool">
                                    <option value="reg:MY">MY Pool · lkshell (Auto)</option>
                                    <option value="reg:SG">SG Pool · lksgshell (Auto)</option>
                                  </optgroup>
                                  {activeShellAccounts.length > 0 && (
                                    <optgroup label="Pin Specific Shell Account">
                                      {activeShellAccounts.map((acc) => (
                                        <option key={acc.id} value={`acc:${acc.id}`}>
                                          [{acc.shell_region}] {acc.account_username} ({acc.available_balance} sh · LKR{' '}
                                          {acc.unit_shell_cost.toFixed(2)})
                                        </option>
                                      ))}
                                    </optgroup>
                                  )}
                                </select>
                                {isSavingThisRoute && <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400 shrink-0" />}
                              </div>

                              {/* Optional custom shell cost override editor */}
                              {isEditingOverride ? (
                                <div className="flex items-center gap-1">
                                  <input
                                    type="number"
                                    min={1}
                                    value={overrideInputValue}
                                    onChange={(e) => setOverrideInputValue(e.target.value)}
                                    placeholder={String(routeInfo.effectiveShells)}
                                    className="w-20 px-2 py-1 rounded-lg bg-slate-950 border border-cyan-500/50 text-[10px] font-mono text-white focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    disabled={isSavingThisRoute}
                                    onClick={() =>
                                      handleSavePackageRoute(pkg, {
                                        shellRegion: routeInfo.region,
                                        shellAccountId: routeInfo.pinnedAccount?.id || null,
                                        shellCostOverride: overrideInputValue.trim() ? Number(overrideInputValue) : null,
                                      })
                                    }
                                    className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[9px] font-mono font-bold"
                                  >
                                    Save
                                  </button>
                                  {routeInfo.shellCostOverride && (
                                    <button
                                      type="button"
                                      disabled={isSavingThisRoute}
                                      onClick={() =>
                                        handleSavePackageRoute(pkg, {
                                          shellRegion: routeInfo.region,
                                          shellAccountId: routeInfo.pinnedAccount?.id || null,
                                          shellCostOverride: null,
                                        })
                                      }
                                      className="px-1.5 py-1 rounded-lg bg-amber-600/20 border border-amber-500/40 text-amber-300 text-[9px] font-mono"
                                      title="Reset to default shell count"
                                    >
                                      Reset
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setOverrideEditPkgId(null)}
                                    className="px-1.5 py-1 rounded-lg bg-slate-800 text-slate-400 hover:text-white text-[9px] font-mono"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center justify-between text-[9px] font-mono text-slate-400">
                                  <span className="flex items-center gap-1 truncate max-w-[140px]">
                                    <Globe className="w-2.5 h-2.5 text-slate-500 shrink-0" />
                                    {routeInfo.region === 'SG' ? 'lksgshell' : 'lkshell'}
                                    {routeInfo.pinnedAccount ? ` · ${routeInfo.pinnedAccount.account_username}` : ''}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOverrideEditPkgId(pkg.id);
                                      setOverrideInputValue(
                                        routeInfo.shellCostOverride
                                          ? String(routeInfo.shellCostOverride)
                                          : String(routeInfo.effectiveShells)
                                      );
                                    }}
                                    className="text-slate-500 hover:text-cyan-400 flex items-center gap-0.5 transition-colors shrink-0"
                                    title="Override shells for this route (keeps DB MY base intact)"
                                  >
                                    <SlidersHorizontal className="w-2.5 h-2.5" />
                                    {routeInfo.shellCostOverride ? 'Custom sh' : 'Shells'}
                                  </button>
                                </div>
                              )}
                            </div>
                          </td>

                          {/* Effective Shell Cost & Exact LKR Base Cost */}
                          <td className="p-4 font-mono">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`font-bold text-xs ${
                                  routeInfo.region === 'SG' ? 'text-cyan-300' : 'text-purple-300'
                                }`}
                              >
                                {routeInfo.effectiveShells} Shells
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[8px] font-extrabold uppercase ${
                                  routeInfo.region === 'SG'
                                    ? 'bg-cyan-500/15 border border-cyan-500/30 text-cyan-300'
                                    : 'bg-purple-500/15 border border-purple-500/30 text-purple-300'
                                }`}
                              >
                                {routeInfo.region}
                              </span>
                            </div>
                            <span className="block text-[10px] text-slate-300 font-semibold mt-0.5">
                              ~LKR {baseCost.toFixed(2)} cost
                            </span>
                            <span className="block text-[9px] text-slate-500">
                              @ LKR {routeInfo.effectiveUnitCost.toFixed(2)}/sh
                              {routeInfo.effectiveShells !== Number(pkg.shell_cost) ? ` (MY base: ${pkg.shell_cost} sh)` : ''}
                            </span>
                          </td>

                          <td className="p-4 font-mono text-[11px] space-y-0.5">
                            <div>
                              <span className="text-slate-400 font-bold">Normal:</span>{' '}
                              <span className="text-emerald-400 font-bold">LKR {Number(pkg.normal_price).toFixed(2)}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 font-bold">Standard:</span>{' '}
                              <span className="text-cyan-300 font-bold">LKR {Number(pkg.silver_price || 0).toFixed(2)}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 font-bold">Elite:</span>{' '}
                              <span className="text-amber-300 font-bold">LKR {Number(pkg.gold_price || 0).toFixed(2)}</span>
                            </div>
                          </td>

                          <td className="p-4 font-mono text-[11px] space-y-0.5">
                            <div>
                              <span className="text-slate-400 font-bold">Customer:</span>{' '}
                              <span className={`font-bold ${normalProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                {normalProfit >= 0 ? '+' : ''}LKR {normalProfit.toFixed(2)}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-400 font-bold">Standard:</span>{' '}
                              <span className={`font-bold ${silverProfit >= 0 ? 'text-cyan-300' : 'text-rose-400'}`}>
                                {silverProfit >= 0 ? '+' : ''}LKR {silverProfit.toFixed(2)}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-400 font-bold">Elite:</span>{' '}
                              <span className={`font-bold ${goldProfit >= 0 ? 'text-amber-300' : 'text-rose-400'}`}>
                                {goldProfit >= 0 ? '+' : ''}LKR {goldProfit.toFixed(2)}
                              </span>
                            </div>
                            <span
                              className={`text-[9px] font-bold block ${
                                margin >= 0 ? 'text-emerald-400/80' : 'text-rose-400'
                              }`}
                            >
                              {margin >= 0 ? '+' : ''}
                              {margin.toFixed(1)}% customer margin
                            </span>
                          </td>

                          <td className="p-4">
                            <span
                              className={`px-2.5 py-1 rounded-full text-[9px] font-bold uppercase tracking-wider ${
                                pkg.is_active
                                  ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400'
                                  : 'bg-slate-800 border border-slate-700 text-slate-400'
                              }`}
                            >
                              {pkg.is_active ? 'ACTIVE' : 'INACTIVE'}
                            </span>
                          </td>

                          <td className="p-4">
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => openQuickImageModal(pkg)}
                                className="p-2 rounded-xl bg-[#121024] border border-cyan-950/60 text-cyan-400 hover:text-white hover:bg-cyan-900/50 transition-colors"
                                title="Update Image"
                              >
                                <Camera className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => openEditModal(pkg)}
                                className="p-2 rounded-xl bg-[#121024] border border-purple-950/60 text-purple-300 hover:text-white hover:bg-purple-900/50 transition-colors"
                                title="Edit Package Details"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleDeletePackage(pkg.id)}
                                className="p-2 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 hover:bg-red-500/20 transition-colors"
                                title="Delete Package"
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
            <Pagination
              currentPage={currentPage}
              totalPages={Math.ceil(displayedPackages.length / pageSize)}
              totalItems={displayedPackages.length}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
              pageSizeOptions={[10, 20, 30]}
            />
          </div>
        </>
      ) : (
        /* PACKAGE-WISE SALES & PROFIT ANALYTICS VIEW */
        <div className="space-y-6">
          {/* Controls Bar: Range Pills, Custom Date Selector, Search, Sort, Refresh */}
          <div className="p-4 rounded-2xl bg-[#141229] border border-purple-950/50 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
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
                    onClick={() => setAnalyticsRange(opt.id as any)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold transition-all ${
                      analyticsRange === opt.id
                        ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                        : 'bg-[#0e0c1f] border border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={analyticsSearch}
                    onChange={(e) => setAnalyticsSearch(e.target.value)}
                    placeholder="Filter package..."
                    className="pl-8 pr-3 py-1.5 rounded-xl bg-[#0e0c1f] border border-slate-800 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-purple-500 w-44"
                  />
                </div>

                <div className="flex items-center gap-1.5 bg-[#0e0c1f] border border-slate-800 rounded-xl px-2.5 py-1.5">
                  <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                  <select
                    value={analyticsSort}
                    onChange={(e) => setAnalyticsSort(e.target.value as any)}
                    aria-label="Sort package analytics"
                    className="bg-transparent text-xs font-mono font-bold text-slate-200 focus:outline-none"
                  >
                    <option value="profit" className="bg-[#0e0c1f]">
                      Sort: Net Profit
                    </option>
                    <option value="sales" className="bg-[#0e0c1f]">
                      Sort: Total Sales
                    </option>
                    <option value="orders" className="bg-[#0e0c1f]">
                      Sort: Orders Count
                    </option>
                    <option value="margin" className="bg-[#0e0c1f]">
                      Sort: Margin %
                    </option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => loadAnalytics(analyticsRange, customStartDate, customEndDate)}
                  disabled={analyticsLoading}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-mono font-bold flex items-center gap-1.5 transition-all disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${analyticsLoading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>
            </div>

            {/* Custom Date / Range Selector Row */}
            <div className="pt-3 border-t border-slate-800/70 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <Calendar className="w-3.5 h-3.5 text-cyan-400" />
                  Custom Date:
                </span>

                <label className="inline-flex items-center gap-1.5 bg-[#0e0c1f] border border-slate-800 rounded-xl px-2.5 py-1.5">
                  <span className="text-[10px] text-slate-500 uppercase">From</span>
                  <input
                    type="date"
                    value={customStartDate}
                    max={todayColombo}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setCustomStartDate(nextStart);
                      if (nextStart && customEndDate && nextStart > customEndDate) {
                        setCustomEndDate(nextStart);
                      }
                    }}
                    className="bg-transparent text-white text-xs font-mono focus:outline-none [color-scheme:dark]"
                  />
                </label>

                <span className="text-slate-500">→</span>

                <label className="inline-flex items-center gap-1.5 bg-[#0e0c1f] border border-slate-800 rounded-xl px-2.5 py-1.5">
                  <span className="text-[10px] text-slate-500 uppercase">To</span>
                  <input
                    type="date"
                    value={customEndDate}
                    max={todayColombo}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                    className="bg-transparent text-white text-xs font-mono focus:outline-none [color-scheme:dark]"
                  />
                </label>

                <button
                  type="button"
                  disabled={analyticsLoading || (!customStartDate && !customEndDate)}
                  onClick={() => {
                    const s = customStartDate || customEndDate || todayColombo;
                    const e = customEndDate || customStartDate || todayColombo;
                    setAnalyticsRange('custom');
                    loadAnalytics('custom', s, e);
                  }}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-mono font-bold transition-all disabled:opacity-50 ${
                    analyticsRange === 'custom'
                      ? 'bg-cyan-600 text-white shadow-md shadow-cyan-600/30'
                      : 'bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/40 text-cyan-300'
                  }`}
                >
                  Apply Date
                </button>

                {analyticsRange === 'custom' && (
                  <button
                    type="button"
                    onClick={() => setAnalyticsRange('all')}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-400 hover:text-white text-[11px] font-mono"
                  >
                    Clear
                  </button>
                )}
              </div>

              {analyticsRange === 'custom' && (
                <span className="px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-[11px] font-mono font-bold">
                  {customStartDate === customEndDate
                    ? `Date: ${customStartDate} (Colombo)`
                    : `Range: ${customStartDate} → ${customEndDate} (Colombo)`}
                </span>
              )}
            </div>
          </div>

          {/* 4 KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 rounded-2xl bg-[#141229] border border-purple-950/60 space-y-2">
              <div className="flex items-center justify-between text-[10px] font-mono uppercase text-slate-400">
                <span>Completed Orders</span>
                <ShoppingBag className="w-4 h-4 text-purple-400" />
              </div>
              <div className="text-2xl font-black text-white font-mono">
                {(analyticsData?.totals.grandOrders ?? 0).toLocaleString()}
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                Across {sortedAnalyticsRows.length} package{sortedAnalyticsRows.length === 1 ? '' : 's'}
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-[#141229] border border-cyan-950/60 space-y-2">
              <div className="flex items-center justify-between text-[10px] font-mono uppercase text-slate-400">
                <span>Total Package Sales</span>
                <TrendingUp className="w-4 h-4 text-cyan-400" />
              </div>
              <div className="text-2xl font-black text-cyan-300 font-mono">
                LKR{' '}
                {(analyticsData?.totals.grandSalesLkr ?? 0).toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                Avg order: LKR{' '}
                {analyticsData && analyticsData.totals.grandOrders > 0
                  ? (analyticsData.totals.grandSalesLkr / analyticsData.totals.grandOrders).toFixed(2)
                  : '0.00'}
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-[#141229] border border-slate-800/80 space-y-2">
              <div className="flex items-center justify-between text-[10px] font-mono uppercase text-slate-400">
                <span>Total Shell Base Cost</span>
                <Coins className="w-4 h-4 text-amber-400" />
              </div>
              <div className="text-2xl font-black text-amber-300 font-mono">
                LKR{' '}
                {(analyticsData?.totals.grandCostLkr ?? 0).toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                {(analyticsData?.totals.grandShells ?? 0).toLocaleString()} shells consumed
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-[#141229] border border-emerald-900/50 space-y-2">
              <div className="flex items-center justify-between text-[10px] font-mono uppercase text-slate-400">
                <span>Net Profit</span>
                <BarChart3 className="w-4 h-4 text-emerald-400" />
              </div>
              <div
                className={`text-2xl font-black font-mono ${
                  (analyticsData?.totals.grandProfitLkr ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {(analyticsData?.totals.grandProfitLkr ?? 0) >= 0 ? '+' : ''}LKR{' '}
                {(analyticsData?.totals.grandProfitLkr ?? 0).toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </div>
              <div className="text-[11px] font-mono text-emerald-400/90 font-bold">
                {(analyticsData?.totals.grandMarginPercent ?? 0).toFixed(1)}% overall net margin
              </div>
            </div>
          </div>

          {/* Package-Wise Breakdown Table */}
          <div className="p-6 rounded-3xl bg-[#141229] border border-purple-950/40 shadow-2xl space-y-4">
            <div>
              <h2 className="text-sm font-black text-white uppercase tracking-wider">
                Sales &amp; Profit Breakdown by Package
              </h2>
              <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                Historical MY orders use MY unit rate (LKR {(analyticsData?.rates.myUnitCost ?? myUnitShellCost).toFixed(2)}/sh)
                and SG orders use SG unit rate (LKR {(analyticsData?.rates.sgUnitCost ?? sgUnitShellCost).toFixed(2)}/sh).
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0e0c1f] text-[10px] font-mono uppercase text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="p-4">Package</th>
                    <th className="p-4">Completed Orders</th>
                    <th className="p-4">Shells Used</th>
                    <th className="p-4">Total Sales</th>
                    <th className="p-4">Base Cost</th>
                    <th className="p-4">Net Profit</th>
                    <th className="p-4">Margin %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {analyticsLoading ? (
                    <tr>
                      <td colSpan={7} className="p-10 text-center text-slate-400 font-mono">
                        <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-emerald-400" />
                        Calculating package-wise sales &amp; profit...
                      </td>
                    </tr>
                  ) : sortedAnalyticsRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-10 text-center text-slate-400 font-mono">
                        No completed orders found for this period.
                      </td>
                    </tr>
                  ) : (
                    sortedAnalyticsRows.map((row) => {
                      const sharePct =
                        row.totalProfitLkr > 0 ? Math.min(100, Math.round((row.totalProfitLkr / maxRowProfit) * 100)) : 0;

                      return (
                        <tr key={row.packageName} className="hover:bg-slate-900/40 transition-colors">
                          <td className="p-4">
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center p-1 shrink-0 overflow-hidden">
                                {row.imageUrl ? (
                                  <img src={row.imageUrl} alt="" className="w-full h-full object-contain" />
                                ) : (
                                  <Zap className="w-4 h-4 text-purple-400" />
                                )}
                              </div>
                              <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-bold text-white text-xs">{row.packageName}</span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[8px] font-mono font-extrabold uppercase ${
                                      row.activeRouteRegion === 'SG'
                                        ? 'bg-cyan-500/15 border border-cyan-500/30 text-cyan-300'
                                        : 'bg-purple-500/15 border border-purple-500/30 text-purple-300'
                                    }`}
                                  >
                                    {row.activeRouteRegion} · {row.activeShellCost}sh
                                  </span>
                                </div>
                                <span className="text-[10px] font-mono text-slate-500 uppercase">{row.packageType}</span>
                              </div>
                            </div>
                          </td>

                          <td className="p-4 font-mono">
                            <div className="font-bold text-white text-xs">{row.ordersCount.toLocaleString()}</div>
                            <div className="text-[10px] text-slate-400 flex items-center gap-1.5 mt-0.5">
                              <span className="text-purple-300">MY: {row.myOrdersCount}</span>
                              {row.sgOrdersCount > 0 && <span className="text-cyan-300">· SG: {row.sgOrdersCount}</span>}
                            </div>
                          </td>

                          <td className="p-4 font-mono text-purple-300 font-bold">{row.totalShells.toLocaleString()} sh</td>

                          <td className="p-4 font-mono">
                            <div className="font-bold text-cyan-300">
                              LKR{' '}
                              {row.totalSalesLkr.toLocaleString(undefined, {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}
                            </div>
                            <div className="text-[10px] text-slate-500">avg LKR {row.avgOrderValueLkr.toFixed(2)}/ord</div>
                          </td>

                          <td className="p-4 font-mono text-slate-300">
                            LKR{' '}
                            {row.totalCostLkr.toLocaleString(undefined, {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </td>

                          <td className="p-4 font-mono min-w-[165px]">
                            <div className={`font-bold ${row.totalProfitLkr >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {row.totalProfitLkr >= 0 ? '+' : ''}LKR{' '}
                              {row.totalProfitLkr.toLocaleString(undefined, {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}
                            </div>
                            <div className="text-[10px] text-slate-500 mb-1">
                              {row.avgProfitPerOrderLkr >= 0 ? '+' : ''}LKR {row.avgProfitPerOrderLkr.toFixed(2)}/ord
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-900 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all duration-300"
                                style={{ width: `${sharePct}%` }}
                              />
                            </div>
                          </td>

                          <td className="p-4 font-mono">
                            <span
                              className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                                row.marginPercent >= 15
                                  ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-400'
                                  : row.marginPercent >= 5
                                  ? 'bg-amber-500/15 border border-amber-500/30 text-amber-300'
                                  : 'bg-rose-500/15 border border-rose-500/30 text-rose-400'
                              }`}
                            >
                              {row.marginPercent >= 0 ? '+' : ''}
                              {row.marginPercent.toFixed(1)}%
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* QUICK IMAGE UPDATE MODAL */}
      {isImageModalOpen && imageModalPkg && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-md bg-[#141229] border border-purple-950/80 rounded-3xl p-5 sm:p-7 space-y-5 max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex justify-between items-center border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                  <Camera className="w-4 h-4 text-cyan-400" />
                  Update Package Image
                </h3>
                <p className="text-xs text-slate-400 font-mono mt-0.5">{imageModalPkg.package_name}</p>
              </div>
              <button
                onClick={() => {
                  setIsImageModalOpen(false);
                  setImageModalPkg(null);
                }}
                className="text-slate-400 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Current & Preview */}
            <div className="flex items-center gap-4 p-4 rounded-2xl bg-[#0e0c1f] border border-slate-800">
              <div className="w-16 h-16 rounded-xl bg-slate-950 border border-slate-700 flex items-center justify-center p-2 shrink-0 overflow-hidden">
                <img
                  src={modalImageUrl}
                  alt="Preview"
                  className="max-w-full max-h-full object-contain"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = DIAMOND_CDN;
                  }}
                />
              </div>
              <div className="space-y-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase font-mono block">Image Preview</span>
                <p className="text-xs text-emerald-400 font-mono font-bold">Ready to apply</p>
                <p className="text-[10px] text-slate-500 truncate max-w-[200px]">{modalImageUrl}</p>
              </div>
            </div>

            {/* Upload from Device */}
            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1.5">
                Option 1: Upload Image from Computer
              </label>
              <input
                ref={modalFileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    handleUploadImageFile(file, (url) => setModalImageUrl(url), setModalUploading);
                  }
                }}
              />
              <button
                type="button"
                disabled={modalUploading}
                onClick={() => modalFileInputRef.current?.click()}
                className="w-full py-2.5 px-4 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/40 text-cyan-300 font-mono font-bold text-xs flex items-center justify-center gap-2 transition-all"
              >
                {modalUploading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Uploading Image...
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" /> Browse &amp; Upload Image File (.png, .webp, .jpg)
                  </>
                )}
              </button>
            </div>

            {/* Presets */}
            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1.5">
                Option 2: Official Garena Free Fire Presets
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setModalImageUrl(DIAMOND_CDN)}
                  className={`p-2 rounded-xl border text-[11px] font-mono flex items-center gap-2 ${
                    modalImageUrl === DIAMOND_CDN
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  <img src={DIAMOND_CDN} className="w-5 h-5 object-contain" alt="" />
                  <span>Diamond Pack</span>
                </button>

                <button
                  type="button"
                  onClick={() => setModalImageUrl(WEEKLY_PASS_CDN)}
                  className={`p-2 rounded-xl border text-[11px] font-mono flex items-center gap-2 ${
                    modalImageUrl === WEEKLY_PASS_CDN
                      ? 'bg-purple-500/20 border-purple-400 text-purple-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  <img src={WEEKLY_PASS_CDN} className="w-5 h-5 object-contain" alt="" />
                  <span>Weekly Membership</span>
                </button>

                <button
                  type="button"
                  onClick={() => setModalImageUrl(WEEKLY_LITE_CDN)}
                  className={`p-2 rounded-xl border text-[11px] font-mono flex items-center gap-2 ${
                    modalImageUrl === WEEKLY_LITE_CDN
                      ? 'bg-purple-500/20 border-purple-400 text-purple-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  <img src={WEEKLY_LITE_CDN} className="w-5 h-5 object-contain" alt="" />
                  <span>Weekly Lite</span>
                </button>

                <button
                  type="button"
                  onClick={() => setModalImageUrl(MONTHLY_PASS_CDN)}
                  className={`p-2 rounded-xl border text-[11px] font-mono flex items-center gap-2 ${
                    modalImageUrl === MONTHLY_PASS_CDN
                      ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  <img src={MONTHLY_PASS_CDN} className="w-5 h-5 object-contain" alt="" />
                  <span>Monthly Membership</span>
                </button>

                <button
                  type="button"
                  onClick={() => setModalImageUrl('/uploads/packages/levelup-pass.svg')}
                  className={`p-2 rounded-xl border text-[11px] font-mono flex items-center gap-2 ${
                    modalImageUrl === '/uploads/packages/levelup-pass.svg'
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  <img src="/uploads/packages/levelup-pass.svg" className="w-5 h-5 object-contain" alt="" />
                  <span>Level Up Pass</span>
                </button>

                <button
                  type="button"
                  onClick={() => setModalImageUrl('/uploads/packages/evo-pass.svg')}
                  className={`p-2 rounded-xl border text-[11px] font-mono flex items-center gap-2 ${
                    modalImageUrl === '/uploads/packages/evo-pass.svg'
                      ? 'bg-orange-500/20 border-orange-400 text-orange-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  <img src="/uploads/packages/evo-pass.svg" className="w-5 h-5 object-contain" alt="" />
                  <span>EVO Access</span>
                </button>
              </div>
            </div>

            {/* Custom URL Input */}
            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                Option 3: Or Enter Direct Image URL
              </label>
              <input
                type="text"
                value={modalImageUrl}
                onChange={(e) => setModalImageUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 bg-[#0e0c1f] border border-slate-800 rounded-xl text-slate-200 font-mono text-xs focus:outline-none focus:border-cyan-500"
              />
            </div>

            {/* Modal Actions */}
            <div className="flex justify-end gap-3 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setIsImageModalOpen(false);
                  setImageModalPkg(null);
                }}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-400 text-xs font-mono"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving || modalUploading}
                onClick={handleSaveModalImage}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 text-white text-xs font-bold font-mono shadow-lg shadow-cyan-500/25 flex items-center gap-2"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                Save New Image
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Package Modal */}
      {(isAddModalOpen || isEditModalOpen) && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-lg bg-[#141229] border border-purple-950/80 rounded-3xl p-5 sm:p-8 space-y-6 max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex justify-between items-center border-b border-slate-800/80 pb-4">
              <h3 className="text-base font-black text-white uppercase tracking-wider flex items-center gap-2">
                <Zap className="w-5 h-5 text-purple-400" />
                {isEditModalOpen ? 'Edit Free Fire Package' : 'Add New Free Fire Package'}
              </h3>
              <button
                onClick={() => {
                  setIsAddModalOpen(false);
                  setIsEditModalOpen(false);
                }}
                className="text-slate-400 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={isEditModalOpen ? handleEditPackage : handleAddPackage} className="space-y-4 text-xs">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Package Name</label>
                <input
                  type="text"
                  required
                  value={packageName}
                  onChange={(e) => setPackageName(e.target.value)}
                  placeholder="e.g. 100 Diamond"
                  className="w-full px-4 py-2.5 bg-[#0e0c1f] border border-slate-800 rounded-xl text-white font-mono focus:outline-none focus:border-purple-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Type</label>
                  <select
                    value={packageType}
                    onChange={(e) => setPackageType(e.target.value)}
                    className="w-full px-3 py-2.5 bg-[#0e0c1f] border border-slate-800 rounded-xl text-white font-mono focus:outline-none"
                  >
                    <option value="weekly_pass">weekly_pass (Weekly Membership)</option>
                    <option value="monthly_pass">monthly_pass (Monthly Membership)</option>
                    <option value="evo_access">evo_access (EVO Access)</option>
                    <option value="levelup_pass">levelup_pass (Level Up)</option>
                    <option value="diamond">diamond (Diamonds)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Diamond Amount</label>
                  <input
                    type="number"
                    required
                    value={diamondAmount}
                    onChange={(e) => setDiamondAmount(e.target.value)}
                    className="w-full px-3 py-2.5 bg-[#0e0c1f] border border-slate-800 rounded-xl text-white font-mono focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">MY Base Shell Cost</label>
                  <input
                    type="number"
                    required
                    value={shellCost}
                    onChange={(e) => setShellCost(e.target.value)}
                    className="w-full px-3 py-2.5 bg-[#0e0c1f] border border-slate-800 rounded-xl text-white font-mono focus:outline-none"
                  />
                </div>
              </div>

              {/* Auto Calculate Button */}
              <div className="flex justify-between items-center p-3 rounded-xl bg-purple-950/30 border border-purple-900/40 gap-2 flex-wrap">
                <span className="text-[10px] text-purple-300 font-mono">
                  Active Route Cost ({modalRouteInfo?.region || 'MY'} · {modalPreviewShells} sh):{' '}
                  <strong className="text-white">LKR {modalPreviewCostLkr.toFixed(2)}</strong> (LKR {modalUnitShellCost.toFixed(2)}
                  /sh)
                </span>
                <button
                  type="button"
                  onClick={autoCalculatePrices}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-mono font-bold text-[10px] uppercase flex items-center gap-1.5 shadow-md shadow-emerald-600/20"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Auto Recommend Prices
                </button>
              </div>

              {/* Prices Breakdown */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[9px] font-bold text-emerald-400 uppercase mb-1">Normal Price (LKR)</label>
                  <input
                    type="text"
                    required
                    value={normalPrice}
                    onChange={(e) => setNormalPrice(e.target.value)}
                    className="w-full px-3 py-2.5 bg-[#0e0c1f] border border-slate-800 rounded-xl text-emerald-400 font-mono font-bold focus:outline-none"
                  />
                  <span className="text-[10px] text-emerald-400 font-mono block mt-1 font-semibold">
                    Customer Profit: +LKR {((parseFloat(normalPrice) || 0) - modalPreviewCostLkr).toFixed(2)}
                  </span>
                </div>
                <div>
                  <label className="block text-[9px] font-bold text-cyan-400 uppercase mb-1">Standard Reseller (Silver)</label>
                  <input
                    type="text"
                    required
                    value={silverPrice}
                    onChange={(e) => setSilverPrice(e.target.value)}
                    className="w-full px-3 py-2.5 bg-[#0e0c1f] border border-slate-800 rounded-xl text-cyan-300 font-mono font-bold focus:outline-none"
                  />
                  <span className="text-[10px] text-cyan-300 font-mono block mt-1 font-semibold">
                    Standard Profit: +LKR {((parseFloat(silverPrice) || 0) - modalPreviewCostLkr).toFixed(2)}
                  </span>
                </div>
                <div>
                  <label className="block text-[9px] font-bold text-amber-400 uppercase mb-1">Elite Reseller (Gold)</label>
                  <input
                    type="text"
                    required
                    value={goldPrice}
                    onChange={(e) => setGoldPrice(e.target.value)}
                    className="w-full px-3 py-2.5 bg-[#0e0c1f] border border-slate-800 rounded-xl text-amber-300 font-mono font-bold focus:outline-none"
                  />
                  <span className="text-[10px] text-amber-300 font-mono block mt-1 font-semibold">
                    Elite Profit: +LKR {((parseFloat(goldPrice) || 0) - modalPreviewCostLkr).toFixed(2)}
                  </span>
                </div>
              </div>

              {/* Image Upload & Management */}
              <div className="space-y-2 p-3.5 rounded-2xl bg-[#0e0c1f] border border-slate-800">
                <div className="flex items-center justify-between">
                  <label className="block text-[10px] font-bold text-slate-300 uppercase">Package Image</label>
                  <button
                    type="button"
                    disabled={formUploading}
                    onClick={() => formFileInputRef.current?.click()}
                    className="text-[10px] font-mono text-cyan-400 hover:underline flex items-center gap-1"
                  >
                    {formUploading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                    Upload File
                  </button>
                </div>

                <input
                  ref={formFileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      handleUploadImageFile(file, (url) => setImageUrl(url), setFormUploading);
                    }
                  }}
                />

                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-slate-950 border border-slate-700 flex items-center justify-center p-1.5 shrink-0 overflow-hidden">
                    <img src={imageUrl} alt="" className="max-w-full max-h-full object-contain" />
                  </div>
                  <input
                    type="text"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="Image URL or upload file"
                    className="flex-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 font-mono text-xs focus:outline-none focus:border-purple-500"
                  />
                </div>

                {/* Presets */}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setImageUrl(DIAMOND_CDN)}
                    className={`px-2 py-1 rounded-lg border text-[9px] font-mono flex items-center gap-1 ${
                      imageUrl === DIAMOND_CDN
                        ? 'bg-cyan-500/20 border-cyan-500 text-cyan-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    <img src={DIAMOND_CDN} className="w-3.5 h-3.5 object-contain" alt="" /> Diamond
                  </button>
                  <button
                    type="button"
                    onClick={() => setImageUrl(WEEKLY_PASS_CDN)}
                    className={`px-2 py-1 rounded-lg border text-[9px] font-mono flex items-center gap-1 ${
                      imageUrl === WEEKLY_PASS_CDN
                        ? 'bg-purple-500/20 border-purple-500 text-purple-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    <img src={WEEKLY_PASS_CDN} className="w-3.5 h-3.5 object-contain" alt="" /> Weekly Membership
                  </button>
                  <button
                    type="button"
                    onClick={() => setImageUrl(WEEKLY_LITE_CDN)}
                    className={`px-2 py-1 rounded-lg border text-[9px] font-mono flex items-center gap-1 ${
                      imageUrl === WEEKLY_LITE_CDN
                        ? 'bg-purple-500/20 border-purple-500 text-purple-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    <img src={WEEKLY_LITE_CDN} className="w-3.5 h-3.5 object-contain" alt="" /> Weekly Lite
                  </button>
                  <button
                    type="button"
                    onClick={() => setImageUrl(MONTHLY_PASS_CDN)}
                    className={`px-2 py-1 rounded-lg border text-[9px] font-mono flex items-center gap-1 ${
                      imageUrl === MONTHLY_PASS_CDN
                        ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    <img src={MONTHLY_PASS_CDN} className="w-3.5 h-3.5 object-contain" alt="" /> Monthly Membership
                  </button>
                  <button
                    type="button"
                    onClick={() => setImageUrl('/uploads/packages/levelup-pass.svg')}
                    className={`px-2 py-1 rounded-lg border text-[9px] font-mono flex items-center gap-1 ${
                      imageUrl === '/uploads/packages/levelup-pass.svg'
                        ? 'bg-cyan-500/20 border-cyan-500 text-cyan-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    <img src="/uploads/packages/levelup-pass.svg" className="w-3.5 h-3.5 object-contain" alt="" /> Level Up Pass
                  </button>
                  <button
                    type="button"
                    onClick={() => setImageUrl('/uploads/packages/evo-pass.svg')}
                    className={`px-2 py-1 rounded-lg border text-[9px] font-mono flex items-center gap-1 ${
                      imageUrl === '/uploads/packages/evo-pass.svg'
                        ? 'bg-orange-500/20 border-orange-500 text-orange-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    <img src="/uploads/packages/evo-pass.svg" className="w-3.5 h-3.5 object-contain" alt="" /> EVO Access
                  </button>
                </div>
              </div>

              {/* Badge & Active State */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Badge (Optional)</label>
                  <input
                    type="text"
                    value={badge}
                    onChange={(e) => setBadge(e.target.value)}
                    placeholder="e.g. STARTER, HOT DEAL"
                    className="w-full px-3 py-2.5 bg-[#0e0c1f] border border-slate-800 rounded-xl text-white font-mono focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-3 pt-4">
                  <label className="relative flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => setIsActive(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                  </label>
                  <span className="text-xs font-mono font-bold text-white">
                    {isActive ? 'Active Package' : 'Inactive / Hidden'}
                  </span>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-800/80">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddModalOpen(false);
                    setIsEditModalOpen(false);
                  }}
                  className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs uppercase tracking-wider transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || formUploading}
                  className="px-6 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-bold text-xs uppercase tracking-wider flex items-center gap-2 shadow-lg shadow-purple-600/30 transition-all"
                >
                  {saving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Saving...
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" /> {isEditModalOpen ? 'Update Package' : 'Create Package'}
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
