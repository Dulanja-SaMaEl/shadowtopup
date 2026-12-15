import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { fetchLiveGarenaShellBalance } from '@/lib/garenaService';
import { requireAdmin } from '@/lib/authGuard';
import {
  computeRegionSummary,
  deleteShellAccountMetaEntry,
  loadEnrichedShellAccounts,
  loadMultiRegionPricingConfig,
  normalizeShellRegion,
  upsertShellAccountMetaEntry,
} from '@/lib/shellRouting';

export const dynamic = 'force-dynamic';

function isMissingShellColError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('shell_region') ||
    msg.includes('buying_shell_amount') ||
    msg.includes('buying_base_price')
  );
}

export async function GET() {
  try {
    const adminUser = await requireAdmin();
    if (!adminUser) {
      return NextResponse.json({ success: false, message: 'Unauthorized: Admin privileges required' }, { status: 403 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    if (!supabaseUrl || !supabaseServiceKey) {
      return NextResponse.json({ success: false, message: 'Missing server keys' }, { status: 500 });
    }

    const adminSupabase = createAdminClient(supabaseUrl, supabaseServiceKey);
    const [accounts, pricing] = await Promise.all([
      loadEnrichedShellAccounts(adminSupabase),
      loadMultiRegionPricingConfig(adminSupabase),
    ]);

    const regionSummary = computeRegionSummary(accounts, pricing);
    const sanitizedAccounts = accounts.map((acc) => ({
      ...acc,
      password: acc.password ? '••••••••' : '',
    }));

    return NextResponse.json(
      {
        success: true,
        accounts: sanitizedAccounts,
        regionSummary,
        pricingDefaults: pricing,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const adminUser = await requireAdmin();
    if (!adminUser) {
      return NextResponse.json({ success: false, message: 'Unauthorized: Admin privileges required' }, { status: 403 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    if (!supabaseUrl || !supabaseServiceKey) {
      return NextResponse.json({ success: false, message: 'Missing server environment keys' }, { status: 500 });
    }

    const body = await request.json();
    const {
      account_username,
      password,
      autocode,
      is_main = false,
      shell_region = 'MY',
      available_balance,
      buying_shell_amount,
      buying_base_price,
      notes,
    } = body;

    const usernameStr = String(account_username || '').trim();
    const passwordStr = String(password || '').trim();
    const region = normalizeShellRegion(shell_region);
    const autocodeStr = String(
      autocode || (region === 'MY' ? process.env.GARENA_SHELL_AUTOCODE || '' : '')
    )
      .replace(/[\s-]+/g, '')
      .trim();

    if (!usernameStr || !passwordStr) {
      return NextResponse.json({ success: false, message: 'Username and password are required' }, { status: 400 });
    }

    const adminSupabase = createAdminClient(supabaseUrl, supabaseServiceKey);
    const pricingDefaults = await loadMultiRegionPricingConfig(adminSupabase);

    const parsedBuyAmt = Math.max(
      1,
      Math.round(
        Number(buying_shell_amount) ||
          (region === 'SG' ? pricingDefaults.sgShellAmount : pricingDefaults.myShellAmount)
      )
    );
    const parsedBuyPrice = Math.max(
      0,
      Number(
        buying_base_price !== undefined && buying_base_price !== ''
          ? buying_base_price
          : region === 'SG'
          ? pricingDefaults.sgBasePrice
          : pricingDefaults.myBasePrice
      )
    );

    // Attempt live sync for MY accounts; for SG accounts or when manual initial balance is provided, use it cleanly
    let initialBalance =
      available_balance !== undefined && available_balance !== null && available_balance !== ''
        ? Math.max(0, Math.round(Number(available_balance) || 0))
        : 0;
    let syncMessage = `Added ${region} shell account "${usernameStr}" successfully!`;
    let lastSyncedAt = new Date().toISOString();

    if (region === 'MY' && (available_balance === undefined || available_balance === null || available_balance === '')) {
      try {
        const syncRes = await fetchLiveGarenaShellBalance(usernameStr, passwordStr, autocodeStr);
        if (syncRes.balance && syncRes.balance > 0) initialBalance = syncRes.balance;
        if (syncRes.message) syncMessage = syncRes.message;
        if (syncRes.lastSyncedAt) lastSyncedAt = syncRes.lastSyncedAt;
      } catch {}
    }

    // Scope is_main = false strictly to accounts in the SAME region (so Primary SG never unsets Primary MY!)
    if (is_main) {
      const existingAll = await loadEnrichedShellAccounts(adminSupabase);
      const sameRegionIds = existingAll.filter((a) => a.shell_region === region).map((a) => a.id);
      if (sameRegionIds.length > 0) {
        await adminSupabase.from('shell_accounts').update({ is_main: false }).in('id', sameRegionIds);
      }
    }

    const nowIso = new Date().toISOString();
    const fullRow: any = {
      account_username: usernameStr,
      password: passwordStr,
      autocode: autocodeStr,
      available_balance: initialBalance,
      shell_region: region,
      buying_shell_amount: parsedBuyAmt,
      buying_base_price: parsedBuyPrice,
      is_main: Boolean(is_main),
      notes: notes ? String(notes).trim().slice(0, 300) : null,
      last_synced_at: lastSyncedAt,
      updated_at: nowIso,
    };

    let insertedData: any = null;
    let insertErr: any = null;

    const first = await adminSupabase.from('shell_accounts').insert([fullRow]).select().single();
    insertedData = first.data;
    insertErr = first.error;

    // Graceful fallback if SQL migration 010 columns haven't been added yet
    if (insertErr && isMissingShellColError(insertErr)) {
      const { shell_region: _r, buying_shell_amount: _a, buying_base_price: _p, ...legacyRow } = fullRow;
      const retry = await adminSupabase.from('shell_accounts').insert([legacyRow]).select().single();
      insertedData = retry.data;
      insertErr = retry.error;
    }

    if (insertErr || !insertedData) {
      return NextResponse.json(
        { success: false, message: insertErr?.message || 'Failed to insert shell account' },
        { status: 400 }
      );
    }

    // Always mirror into fallback metadata store so region & per-account pricing persist even pre-migration
    await upsertShellAccountMetaEntry(adminSupabase, insertedData.id, {
      shell_region: region,
      buying_shell_amount: parsedBuyAmt,
      buying_base_price: parsedBuyPrice,
    });

    const unitCost = Math.round((parsedBuyPrice / parsedBuyAmt) * 10000) / 10000;

    return NextResponse.json({
      success: true,
      account: {
        ...insertedData,
        password: '••••••••',
        shell_region: region,
        buying_shell_amount: parsedBuyAmt,
        buying_base_price: parsedBuyPrice,
        unit_shell_cost: unitCost,
      },
      message: syncMessage,
      liveBalance: initialBalance,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const adminUser = await requireAdmin();
    if (!adminUser) {
      return NextResponse.json({ success: false, message: 'Unauthorized: Admin privileges required' }, { status: 403 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    if (!supabaseUrl || !supabaseServiceKey) {
      return NextResponse.json({ success: false, message: 'Missing server environment keys' }, { status: 500 });
    }

    const body = await request.json();
    const {
      id,
      available_balance,
      account_username,
      autocode,
      password,
      shell_region,
      buying_shell_amount,
      buying_base_price,
      is_main,
      notes,
    } = body;

    const adminSupabase = createAdminClient(supabaseUrl, supabaseServiceKey);
    const allAccounts = await loadEnrichedShellAccounts(adminSupabase);
    const existing = allAccounts.find(
      (a) => (id && a.id === id) || (!id && account_username && a.account_username === account_username)
    );

    if (!existing) {
      return NextResponse.json({ success: false, message: 'Shell account not found' }, { status: 404 });
    }

    const nowIso = new Date().toISOString();
    const updateFields: Record<string, any> = { updated_at: nowIso };

    if (available_balance !== undefined && available_balance !== null && available_balance !== '') {
      const parsedBalance = parseFloat(String(available_balance));
      if (isNaN(parsedBalance) || parsedBalance < 0) {
        return NextResponse.json({ success: false, message: 'Invalid balance amount' }, { status: 400 });
      }
      updateFields.available_balance = Math.round(parsedBalance);
      updateFields.last_synced_at = nowIso;
    }

    if (autocode !== undefined && autocode !== null) {
      const cleanAuto = String(autocode).replace(/[\s-]+/g, '').trim();
      if (!cleanAuto.includes('•') && !cleanAuto.includes('*') && cleanAuto.length >= 8) {
        updateFields.autocode = cleanAuto;
      }
    }

    if (password !== undefined && password !== null) {
      const cleanPass = String(password).trim();
      if (!cleanPass.includes('•') && !cleanPass.includes('*') && cleanPass.length > 0) {
        updateFields.password = cleanPass;
      }
    }

    if (notes !== undefined) {
      updateFields.notes = notes ? String(notes).trim().slice(0, 300) : null;
    }

    const nextRegion = shell_region !== undefined ? normalizeShellRegion(shell_region) : existing.shell_region;
    const nextBuyAmt =
      buying_shell_amount !== undefined && buying_shell_amount !== ''
        ? Math.max(1, Math.round(Number(buying_shell_amount) || existing.buying_shell_amount))
        : existing.buying_shell_amount;
    const nextBuyPrice =
      buying_base_price !== undefined && buying_base_price !== ''
        ? Math.max(0, Number(buying_base_price) || 0)
        : existing.buying_base_price;

    updateFields.shell_region = nextRegion;
    updateFields.buying_shell_amount = nextBuyAmt;
    updateFields.buying_base_price = nextBuyPrice;

    if (typeof is_main === 'boolean') {
      updateFields.is_main = is_main;
      if (is_main) {
        const sameRegionOtherIds = allAccounts
          .filter((a) => a.shell_region === nextRegion && a.id !== existing.id)
          .map((a) => a.id);
        if (sameRegionOtherIds.length > 0) {
          await adminSupabase.from('shell_accounts').update({ is_main: false }).in('id', sameRegionOtherIds);
        }
      }
    }

    let { error: updErr } = await adminSupabase
      .from('shell_accounts')
      .update(updateFields)
      .eq('id', existing.id);

    if (updErr && isMissingShellColError(updErr)) {
      const { shell_region: _r, buying_shell_amount: _a, buying_base_price: _p, ...legacyPatch } = updateFields;
      const retry = await adminSupabase.from('shell_accounts').update(legacyPatch).eq('id', existing.id);
      updErr = retry.error;
    }

    if (updErr) {
      return NextResponse.json({ success: false, message: updErr.message }, { status: 400 });
    }

    await upsertShellAccountMetaEntry(adminSupabase, existing.id, {
      shell_region: nextRegion,
      buying_shell_amount: nextBuyAmt,
      buying_base_price: nextBuyPrice,
    });

    const unitCost = Math.round((nextBuyPrice / nextBuyAmt) * 10000) / 10000;

    return NextResponse.json({
      success: true,
      message: `Updated ${existing.account_username} (${nextRegion} · ${nextBuyAmt.toLocaleString()} sh @ LKR ${nextBuyPrice.toLocaleString()} = LKR ${unitCost.toFixed(2)}/sh)`,
      updatedFields: {
        ...updateFields,
        unit_shell_cost: unitCost,
      },
      lastSyncedAt: nowIso,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const adminUser = await requireAdmin();
    if (!adminUser) {
      return NextResponse.json({ success: false, message: 'Unauthorized: Admin privileges required' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ success: false, message: 'Account id required' }, { status: 400 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    const adminSupabase = createAdminClient(supabaseUrl, supabaseServiceKey);

    await adminSupabase.from('shell_accounts').delete().eq('id', id);
    await deleteShellAccountMetaEntry(adminSupabase, id);

    return NextResponse.json({ success: true, message: 'Shell account deleted successfully' });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}
