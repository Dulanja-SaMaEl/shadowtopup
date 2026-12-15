import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';
import { requireAdmin } from '@/lib/authGuard';
import {
  computeRegionSummary,
  DEFAULT_MULTI_PRICING,
  loadEnrichedShellAccounts,
  loadMultiRegionPricingConfig,
  MultiRegionPricingConfig,
} from '@/lib/shellRouting';

export const dynamic = 'force-dynamic';

const CACHE_FILE_PATH = path.join(process.cwd(), '.pricing_rules_cache.json');
let inMemoryRules: MultiRegionPricingConfig = { ...DEFAULT_MULTI_PRICING };

function readDiskCache(): MultiRegionPricingConfig {
  try {
    if (fs.existsSync(CACHE_FILE_PATH)) {
      const content = fs.readFileSync(CACHE_FILE_PATH, 'utf8');
      const parsed = JSON.parse(content);
      if (parsed && (typeof parsed.myBasePrice === 'number' || typeof parsed.basePrice1300 === 'number')) {
        inMemoryRules = { ...DEFAULT_MULTI_PRICING, ...parsed };
        return inMemoryRules;
      }
    }
  } catch {}
  return inMemoryRules;
}

function writeDiskCache(rules: MultiRegionPricingConfig) {
  try {
    inMemoryRules = { ...rules, updatedAt: new Date().toISOString() };
    fs.writeFileSync(CACHE_FILE_PATH, JSON.stringify(inMemoryRules, null, 2), 'utf8');
  } catch {}
}

function getAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseServiceKey || supabaseUrl.includes('your-supabase-project')) {
    return null;
  }
  return createAdminClient(supabaseUrl, supabaseServiceKey);
}

// GET: Fetch multi-region pricing rules (MY & SG separate) + per-account pricing summary
export async function GET() {
  try {
    const adminSupabase = getAdminClient();
    const rules = adminSupabase ? await loadMultiRegionPricingConfig(adminSupabase) : readDiskCache();
    writeDiskCache(rules);

    const accounts = adminSupabase ? await loadEnrichedShellAccounts(adminSupabase) : [];
    const regionSummary = computeRegionSummary(accounts, rules);
    const sanitizedAccounts = accounts.map((a) => ({
      ...a,
      password: a.password ? '••••••••' : '',
    }));

    return NextResponse.json(
      {
        success: true,
        pricingRules: rules,
        shellAccounts: sanitizedAccounts,
        regionSummary,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    console.error('Error fetching pricing rules:', err);
    return NextResponse.json({ success: true, pricingRules: readDiskCache(), shellAccounts: [] });
  }
}

// POST: Save MY & SG separate base values and buying shell amounts
export async function POST(request: NextRequest) {
  try {
    const adminUser = await requireAdmin();
    if (!adminUser) {
      return NextResponse.json({ success: false, message: 'Unauthorized: Admin privileges required' }, { status: 403 });
    }

    const body = await request.json();
    const adminSupabase = getAdminClient();
    const current = adminSupabase ? await loadMultiRegionPricingConfig(adminSupabase) : readDiskCache();

    const myShellAmount = Math.max(1, Math.round(Number(body.myShellAmount ?? current.myShellAmount ?? 1300)));
    const myBasePrice = Math.max(
      1,
      Number(body.myBasePrice ?? body.basePrice1300 ?? current.myBasePrice ?? 3380)
    );
    const sgShellAmount = Math.max(1, Math.round(Number(body.sgShellAmount ?? current.sgShellAmount ?? 1000)));
    const sgBasePrice = Math.max(1, Number(body.sgBasePrice ?? current.sgBasePrice ?? 3000));

    const myUnitCost = myBasePrice / myShellAmount;
    const sgUnitCost = sgBasePrice / sgShellAmount;
    const normalizedBase1300 = Math.round(myUnitCost * 1300 * 100) / 100;

    const updatedRules: MultiRegionPricingConfig = {
      myShellAmount,
      myBasePrice,
      basePrice1300: normalizedBase1300,
      sgShellAmount,
      sgBasePrice,
      normalMarkup: Number(body.normalMarkup ?? current.normalMarkup ?? 35),
      silverMarkup: Number(body.silverMarkup ?? current.silverMarkup ?? 23),
      goldMarkup: Number(body.goldMarkup ?? current.goldMarkup ?? 15),
      markupType: body.markupType ?? current.markupType ?? 'Percentage (%)',
      updatedAt: new Date().toISOString(),
    };

    writeDiskCache(updatedRules);

    if (adminSupabase) {
      const nowIso = new Date().toISOString();

      // 1. Primary multi-region persistence in pricing_settings
      await adminSupabase.from('pricing_settings').upsert(
        {
          setting_key: 'multi_region_pricing_rules',
          setting_value: updatedRules,
          updated_at: nowIso,
        },
        { onConflict: 'setting_key' }
      );

      // 2. Keep legacy tables synced for backward compatibility
      try {
        await adminSupabase.from('pricing_rules').upsert(
          [
            {
              id: 'default',
              base_price_1300: normalizedBase1300,
              normal_markup: updatedRules.normalMarkup,
              silver_markup: updatedRules.silverMarkup,
              gold_markup: updatedRules.goldMarkup,
              markup_type: updatedRules.markupType,
              updated_at: nowIso,
            },
          ],
          { onConflict: 'id' }
        );
      } catch {}

      try {
        await adminSupabase.from('system_settings').upsert(
          [
            {
              key: 'pricing_rules',
              value: updatedRules,
              updated_at: nowIso,
            },
          ],
          { onConflict: 'key' }
        );
      } catch {}
    }

    return NextResponse.json({
      success: true,
      message: `Saved! MY: ${myShellAmount.toLocaleString()} sh @ LKR ${myBasePrice.toLocaleString()} (LKR ${myUnitCost.toFixed(2)}/sh) | SG: ${sgShellAmount.toLocaleString()} sh @ LKR ${sgBasePrice.toLocaleString()} (LKR ${sgUnitCost.toFixed(2)}/sh)`,
      unitShellCost: myUnitCost.toFixed(2),
      sgUnitShellCost: sgUnitCost.toFixed(2),
      pricingRules: updatedRules,
    });
  } catch (err: any) {
    console.error('Error saving base pricing rule:', err);
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}
