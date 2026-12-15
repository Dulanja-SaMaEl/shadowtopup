import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { requireAdmin } from '@/lib/authGuard';
import { OFFICIAL_GARENA_PACKAGES } from '@/lib/garenaPackages';
import {
  computeRegionSummary,
  getEffectiveShellCost,
  isWeeklyLitePackage,
  loadEnrichedShellAccounts,
  loadMultiRegionPricingConfig,
  readPackageShellRoutingMap,
  resolvePackageRouting,
} from '@/lib/shellRouting';

export const dynamic = 'force-dynamic';

function getColomboDateKey(date: Date): string {
  return date.toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' }); // YYYY-MM-DD
}

function isValidYmd(val: string | null): val is string {
  return Boolean(val && /^\d{4}-\d{2}-\d{2}$/.test(val));
}

function shiftYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

export async function GET(request: NextRequest) {
  try {
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, message: 'Admin privileges required.' }, { status: 403 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !supabaseServiceKey) {
      return NextResponse.json({ success: false, message: 'Server keys missing.' }, { status: 500 });
    }

    const adminSupabase = createAdminClient(supabaseUrl, supabaseServiceKey);
    const range = String(request.nextUrl.searchParams.get('range') || 'all').toLowerCase();
    const rawStart = request.nextUrl.searchParams.get('startDate');
    const rawEnd = request.nextUrl.searchParams.get('endDate');

    const [{ data: dbPackages }, accounts, pricing, routingMap] = await Promise.all([
      adminSupabase.from('packages').select('*'),
      loadEnrichedShellAccounts(adminSupabase),
      loadMultiRegionPricingConfig(adminSupabase),
      readPackageShellRoutingMap(adminSupabase),
    ]);

    const catalog = dbPackages && dbPackages.length > 0 ? dbPackages : OFFICIAL_GARENA_PACKAGES;
    const regionSummary = computeRegionSummary(accounts, pricing);
    const myUnitCost = regionSummary.my.avgUnitCost;
    const sgUnitCost = regionSummary.sg.avgUnitCost;

    // Build lookup map by package_name (lowercase)
    const pkgByLowerName = new Map<string, any>();
    for (const p of catalog) {
      if (p.package_name) pkgByLowerName.set(String(p.package_name).trim().toLowerCase(), p);
    }

    // Determine date cutoff in Colombo time
    const now = new Date();
    const todayKey = getColomboDateKey(now);
    const yesterdayKey = shiftYmd(todayKey, -1);
    const monthPrefix = todayKey.slice(0, 7); // YYYY-MM
    let sinceIso: string | null = null;
    let untilIso: string | null = null;
    let customStartKey: string | null = null;
    let customEndKey: string | null = null;

    if (range === 'custom') {
      const validStart = isValidYmd(rawStart) ? rawStart : null;
      const validEnd = isValidYmd(rawEnd) ? rawEnd : null;
      let startKey = validStart || validEnd || todayKey;
      let endKey = validEnd || validStart || todayKey;
      if (startKey > endKey) {
        const tmp = startKey;
        startKey = endKey;
        endKey = tmp;
      }
      customStartKey = startKey;
      customEndKey = endKey;
      // Wide UTC buffer around Colombo day boundaries (UTC+05:30), exact match done in JS
      sinceIso = `${shiftYmd(startKey, -1)}T00:00:00.000Z`;
      untilIso = `${shiftYmd(endKey, 1)}T23:59:59.999Z`;
    } else if (range === '7d') {
      sinceIso = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
    } else if (range === '30d') {
      sinceIso = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
    } else if (range === 'today') {
      // Broad 36h query, exact Colombo day filter in JS
      sinceIso = new Date(now.getTime() - 36 * 60 * 60 * 1000).toISOString();
    } else if (range === 'yesterday') {
      sinceIso = `${shiftYmd(yesterdayKey, -1)}T00:00:00.000Z`;
      untilIso = `${shiftYmd(yesterdayKey, 1)}T23:59:59.999Z`;
    } else if (range === 'month') {
      sinceIso = new Date(now.getTime() - 33 * 24 * 60 * 60 * 1000).toISOString();
    }

    // Paginate ALL completed orders (never truncated at 1,000 rows!)
    const completedOrders: any[] = [];
    let from = 0;
    while (true) {
      let query = adminSupabase
        .from('orders')
        .select('id, package_name, total_amount, status, admin_note, created_at')
        .eq('status', 'completed')
        .order('created_at', { ascending: false })
        .range(from, from + 999);

      if (sinceIso) query = query.gte('created_at', sinceIso);
      if (untilIso) query = query.lte('created_at', untilIso);

      const { data, error } = await query;
      if (error) {
        console.error('[PackageAnalytics] orders query error:', error.message);
        break;
      }
      if (!data || data.length === 0) break;
      completedOrders.push(...data);
      if (data.length < 1000) break;
      from += 1000;
    }

    interface Bucket {
      packageName: string;
      packageId: string | null;
      packageType: string;
      imageUrl: string | null;
      activeRouteRegion: 'MY' | 'SG';
      activeShellCost: number;
      ordersCount: number;
      myOrdersCount: number;
      sgOrdersCount: number;
      totalSalesLkr: number;
      totalShells: number;
      totalCostLkr: number;
      totalProfitLkr: number;
    }

    const buckets = new Map<string, Bucket>();

    for (const o of completedOrders) {
      const createdDate = new Date(o.created_at);
      const colomboKey = getColomboDateKey(createdDate);
      if (range === 'today' && colomboKey !== todayKey) continue;
      if (range === 'yesterday' && colomboKey !== yesterdayKey) continue;
      if (range === 'month' && !colomboKey.startsWith(monthPrefix)) continue;
      if (range === 'custom' && customStartKey && customEndKey) {
        if (colomboKey < customStartKey || colomboKey > customEndKey) continue;
      }

      const rawName = String(o.package_name || 'Other Package').trim();
      const lowerName = rawName.toLowerCase();
      const matchedPkg =
        pkgByLowerName.get(lowerName) ||
        catalog.find((p: any) => {
          const pn = String(p.package_name || '').toLowerCase();
          if (isWeeklyLitePackage(rawName) && isWeeklyLitePackage(pn)) return true;
          if (!isWeeklyLitePackage(rawName) && lowerName.includes('weekly') && !isWeeklyLitePackage(pn) && pn.includes('weekly')) return true;
          if (lowerName.includes('monthly') && pn.includes('monthly')) return true;
          return false;
        }) ||
        null;

      const canonicalName = matchedPkg?.package_name || rawName;
      const bucketKey = canonicalName.toLowerCase();

      const adminNote = String(o.admin_note || '');
      const orderUsedSg = adminNote.includes('[SG:lksgshell]') || adminNote.includes('(SG:lksgshell)');
      const dbShellCost = Number(matchedPkg?.shell_cost || 0);

      // Exact historical shell cost: if order actually went through SG, use SG 14sh (or custom) × SG unit cost; else MY × MY unit cost
      let orderShells = 0;
      if (orderUsedSg) {
        orderShells = getEffectiveShellCost(canonicalName, dbShellCost, 'SG');
      } else if (dbShellCost > 0) {
        orderShells = dbShellCost;
      } else {
        orderShells = getEffectiveShellCost(canonicalName, 50, 'MY');
      }

      const saleAmt = Number(o.total_amount || 0);
      const orderCostLkr = orderShells * (orderUsedSg ? sgUnitCost : myUnitCost);
      const orderProfitLkr = saleAmt - orderCostLkr;

      let bucket = buckets.get(bucketKey);
      if (!bucket) {
        const currentRoute = resolvePackageRouting({
          packageId: matchedPkg?.id || null,
          packageName: canonicalName,
          dbShellCost: dbShellCost || orderShells,
          accounts,
          routingMap,
        });
        bucket = {
          packageName: canonicalName,
          packageId: matchedPkg?.id || null,
          packageType: matchedPkg?.package_type || 'diamond',
          imageUrl: matchedPkg?.image_url || null,
          activeRouteRegion: currentRoute.region,
          activeShellCost: currentRoute.shellCost,
          ordersCount: 0,
          myOrdersCount: 0,
          sgOrdersCount: 0,
          totalSalesLkr: 0,
          totalShells: 0,
          totalCostLkr: 0,
          totalProfitLkr: 0,
        };
        buckets.set(bucketKey, bucket);
      }

      bucket.ordersCount += 1;
      if (orderUsedSg) bucket.sgOrdersCount += 1;
      else bucket.myOrdersCount += 1;
      bucket.totalSalesLkr += saleAmt;
      bucket.totalShells += orderShells;
      bucket.totalCostLkr += orderCostLkr;
      bucket.totalProfitLkr += orderProfitLkr;
    }

    const rows = Array.from(buckets.values())
      .map((b) => ({
        ...b,
        totalSalesLkr: Math.round(b.totalSalesLkr * 100) / 100,
        totalCostLkr: Math.round(b.totalCostLkr * 100) / 100,
        totalProfitLkr: Math.round(b.totalProfitLkr * 100) / 100,
        marginPercent: b.totalSalesLkr > 0 ? Math.round((b.totalProfitLkr / b.totalSalesLkr) * 1000) / 10 : 0,
        avgOrderValueLkr: b.ordersCount > 0 ? Math.round((b.totalSalesLkr / b.ordersCount) * 100) / 100 : 0,
        avgProfitPerOrderLkr: b.ordersCount > 0 ? Math.round((b.totalProfitLkr / b.ordersCount) * 100) / 100 : 0,
      }))
      .sort((a, b) => b.totalProfitLkr - a.totalProfitLkr);

    const grandOrders = rows.reduce((s, r) => s + r.ordersCount, 0);
    const grandSalesLkr = Math.round(rows.reduce((s, r) => s + r.totalSalesLkr, 0) * 100) / 100;
    const grandShells = rows.reduce((s, r) => s + r.totalShells, 0);
    const grandCostLkr = Math.round(rows.reduce((s, r) => s + r.totalCostLkr, 0) * 100) / 100;
    const grandProfitLkr = Math.round(rows.reduce((s, r) => s + r.totalProfitLkr, 0) * 100) / 100;
    const grandMarginPercent = grandSalesLkr > 0 ? Math.round((grandProfitLkr / grandSalesLkr) * 1000) / 10 : 0;

    return NextResponse.json(
      {
        success: true,
        range,
        period: {
          range,
          startDate: customStartKey || (range === 'today' ? todayKey : range === 'yesterday' ? yesterdayKey : null),
          endDate: customEndKey || (range === 'today' ? todayKey : range === 'yesterday' ? yesterdayKey : null),
        },
        rates: {
          myUnitCost,
          sgUnitCost,
        },
        totals: {
          grandOrders,
          grandSalesLkr,
          grandShells,
          grandCostLkr,
          grandProfitLkr,
          grandMarginPercent,
        },
        packages: rows,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    console.error('[PackageAnalytics] Error:', err);
    return NextResponse.json({ success: false, message: err?.message || 'Analytics failed' }, { status: 500 });
  }
}
