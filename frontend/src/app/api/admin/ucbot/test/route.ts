import { NextRequest, NextResponse } from 'next/server';
import { executeUCBotTopup, verifyUCBotPlayer, resolveUCBotPackId } from '@/lib/ucbotService';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { requireAdmin } from '@/lib/authGuard';
import {
  getTargetShellRegionForPackage,
  getUCBotCodeForRegion,
  loadEnrichedShellAccounts,
  normalizeShellRegion,
  resolveShellAutocode,
  selectShellAccountForRegion,
  ShellRegion,
} from '@/lib/shellRouting';

export async function POST(request: NextRequest) {
  try {
    const adminUser = await requireAdmin();
    if (!adminUser) {
      return NextResponse.json({ success: false, message: 'Unauthorized: Admin privileges required' }, { status: 403 });
    }

    const body = await request.json();
    const {
      playerId = '8718615060',
      packageName = '25 Diamonds',
      username,
      password,
      autocode,
      accountId,
      shellRegion,
      region = 'sg',
    } = body;

    const targetUid = String(playerId || '8718615060').trim();
    const targetPackage = String(packageName || '25 Diamonds').trim();

    // 1. Verify Free Fire Player first
    const playerInfo = await verifyUCBotPlayer(targetUid, region);

    // 2. Fetch enriched shell accounts & resolve target account + region
    let shellUser = username;
    let shellPass = password;
    let shellAuto = autocode;
    let resolvedRegion: ShellRegion = shellRegion ? normalizeShellRegion(shellRegion) : 'MY';
    let selectedAccId: string | null = null;

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const adminSupabase = supabaseUrl && supabaseServiceKey ? createAdminClient(supabaseUrl, supabaseServiceKey) : null;

    if (adminSupabase && (!shellUser || !shellPass || !shellAuto)) {
      const accounts = await loadEnrichedShellAccounts(adminSupabase);
      let chosen = accountId ? accounts.find((a) => a.id === accountId) || null : null;

      if (!chosen) {
        resolvedRegion = shellRegion
          ? normalizeShellRegion(shellRegion)
          : getTargetShellRegionForPackage(targetPackage, accounts);
        chosen = selectShellAccountForRegion(accounts, resolvedRegion, 1).account;
      } else {
        resolvedRegion = chosen.shell_region;
      }

      if (chosen) {
        selectedAccId = chosen.id;
        shellUser = shellUser || chosen.account_username;
        shellPass = shellPass || chosen.password;
        shellAuto = shellAuto || resolveShellAutocode(chosen);
      }
    }

    if (resolvedRegion === 'MY') {
      shellUser = shellUser || process.env.GARENA_SHELL_USERNAME || '';
      shellPass = shellPass || process.env.GARENA_SHELL_PASSWORD || '';
      shellAuto = shellAuto || process.env.GARENA_SHELL_AUTOCODE || '';
    }

    const shellCode = getUCBotCodeForRegion(resolvedRegion);

    const result = await executeUCBotTopup(
      targetUid,
      targetPackage,
      region,
      shellUser,
      shellPass,
      shellAuto,
      shellCode
    );

    // Sync live post_balance back to the tested account if returned
    if (adminSupabase && selectedAccId && typeof result.postBalance === 'number') {
      const nowIso = new Date().toISOString();
      await adminSupabase
        .from('shell_accounts')
        .update({ available_balance: result.postBalance, last_synced_at: nowIso, updated_at: nowIso })
        .eq('id', selectedAccId);
    }

    return NextResponse.json({
      success: result.success,
      message: result.message,
      transactionId: result.transactionId,
      playerNickname: result.playerNickname,
      balanceUsed: result.balanceUsed,
      postBalance: result.postBalance,
      playerInfo,
      resolvedPackId: resolveUCBotPackId(targetPackage),
      usedRegion: resolvedRegion,
      usedShellCode: shellCode,
      usedAccount: {
        username: shellUser,
        region: resolvedRegion,
        shellCode,
        autocodeConfigured: Boolean(shellAuto),
        autocodeMasked: shellAuto ? `${shellAuto.slice(0, 4)}••••${shellAuto.slice(-4)}` : 'None',
      },
      rawResponse: result.rawResponse,
    });
  } catch (err: any) {
    console.error('[UC Bot Test Error]:', err);
    return NextResponse.json(
      {
        success: false,
        message: `Test execution failed: ${err.message}`,
      },
      { status: 500 }
    );
  }
}
