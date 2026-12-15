import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { requireAdmin } from '@/lib/authGuard';
import {
  computeRegionSummary,
  loadEnrichedShellAccounts,
  loadMultiRegionPricingConfig,
  normalizeShellRegion,
  readPackageShellRoutingMap,
  savePackageShellRouteRule,
} from '@/lib/shellRouting';

export const dynamic = 'force-dynamic';

function getAdminSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createAdminClient(url, key);
}

export async function GET() {
  try {
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, message: 'Admin privileges required.' }, { status: 403 });
    }

    const adminSupabase = getAdminSupabase();
    if (!adminSupabase) {
      return NextResponse.json({ success: false, message: 'Server keys missing.' }, { status: 500 });
    }

    const [routingMap, accounts, pricing] = await Promise.all([
      readPackageShellRoutingMap(adminSupabase),
      loadEnrichedShellAccounts(adminSupabase),
      loadMultiRegionPricingConfig(adminSupabase),
    ]);

    const regionSummary = computeRegionSummary(accounts, pricing);
    const sanitizedAccounts = accounts.map((a) => ({
      ...a,
      password: a.password ? '••••••••' : '',
    }));

    return NextResponse.json(
      {
        success: true,
        routingMap,
        shellAccounts: sanitizedAccounts,
        regionSummary,
        pricingRules: pricing,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err?.message || 'Failed to load routing' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, message: 'Admin privileges required.' }, { status: 403 });
    }

    const adminSupabase = getAdminSupabase();
    if (!adminSupabase) {
      return NextResponse.json({ success: false, message: 'Server keys missing.' }, { status: 500 });
    }

    const body = await request.json().catch(() => ({}));
    const packageId = body.packageId ? String(body.packageId).trim() : null;
    const packageName = body.packageName ? String(body.packageName).trim() : null;

    if (!packageId && !packageName) {
      return NextResponse.json({ success: false, message: 'packageId or packageName is required.' }, { status: 400 });
    }

    const shellRegion = normalizeShellRegion(body.shellRegion);
    const shellAccountId = body.shellAccountId ? String(body.shellAccountId).trim() : null;
    const shellCostOverride =
      body.shellCostOverride !== undefined && body.shellCostOverride !== null && body.shellCostOverride !== ''
        ? Math.max(1, Math.round(Number(body.shellCostOverride)))
        : null;

    const routingMap = await savePackageShellRouteRule(adminSupabase, {
      packageId,
      packageName,
      shellRegion,
      shellAccountId,
      shellCostOverride,
    });

    return NextResponse.json({
      success: true,
      message: `Updated shell routing for "${packageName || packageId}" → ${shellRegion}${shellCostOverride ? ` (${shellCostOverride} shells)` : ''}`,
      routingMap,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err?.message || 'Failed to save routing' }, { status: 500 });
  }
}
