import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { executeUCBotTopup } from '@/lib/ucbotService';
import { getAuthenticatedUser } from '@/lib/authGuard';
import { verifyEZCashTransaction } from '@/lib/ezcashService';
import { OFFICIAL_GARENA_PACKAGES } from '@/lib/garenaPackages';
import { sendPurchaseReceiptEmail } from '@/lib/emailService';
import { checkAndNotifyLowStock } from '@/lib/stockMonitor';
import { getRestockAlert } from '@/lib/restockAlertService';
import { SHADOW_MASTER_MERCHANT_ID } from '@/lib/ezcashPartnerStore';
import { verifyAndClaimBankReceipt } from '@/lib/shadowPayStore';
import {
  EnrichedShellAccount,
  getUCBotCodeForRegion,
  isWeeklyLitePackage,
  isWeeklyLiteUnderMaintenance,
  loadEnrichedShellAccounts,
  readPackageShellRoutingMap,
  resolvePackageRouting,
  resolveShellAutocode,
  selectShellAccountForRoute,
  ShellRegion,
  WEEKLY_LITE_MAINTENANCE_MESSAGE,
} from '@/lib/shellRouting';

// Max packages sent in a single UC Bot request. Bundles never contain the same package code
// twice (duplicates go to the next request) so a provider-side de-dupe can't silently drop items.
const MAX_PACKS_PER_UCBOT_REQUEST = 5;

interface CartDispatchItem {
  dbPackage: any;
  packageName: string;
  playerUid: string;
  shellCost: number;
  shellRegion?: ShellRegion;
  shellAccount?: EnrichedShellAccount | null;
}

type CartItemOutcome = 'delivered' | 'failed' | 'review';

interface CartDispatchResult<T> {
  item: T;
  outcome: CartItemOutcome;
  reason: string;
  transactionId?: string;
  playerNickname?: string;
  bundleNote: string;
  shellRegion: ShellRegion;
}

function getPackageIdentifier(it: CartDispatchItem): string {
  return it.dbPackage?.package_code && String(it.dbPackage.package_code).trim()
    ? String(it.dbPackage.package_code).trim()
    : it.packageName;
}

/**
 * Delivers cart items through UC Bot with automatic MY (lkshell) / SG (lksgshell) routing.
 * Items for the same Player UID AND same shell region are bundled into ONE request,
 * while SG-routed Weekly Lite (14 shells) and MY-routed packs run cleanly on their own accounts.
 */
async function dispatchCartTopups<T extends CartDispatchItem>(
  items: T[],
  fallbackMyAccount: EnrichedShellAccount | null
): Promise<{
  results: CartDispatchResult<T>[];
  accountUpdates: Map<string, { account: EnrichedShellAccount; postBalance?: number; shellsUsed: number }>;
}> {
  // 1. Group by Player UID + Shell Region + Target Shell Account (keeps cart order)
  const groups = new Map<
    string,
    { uid: string; region: ShellRegion; account: EnrichedShellAccount | null; items: T[] }
  >();
  for (const it of items) {
    const region: ShellRegion = it.shellRegion || 'MY';
    const account = it.shellAccount || (region === 'MY' ? fallbackMyAccount : null);
    const accKey = account?.id || `default_${region}`;
    const key = `${it.playerUid}::${region}::${accKey}`;
    const existing = groups.get(key) || { uid: it.playerUid, region, account, items: [] };
    existing.items.push(it);
    groups.set(key, existing);
  }

  // 2. Split each group into bundles of unique package codes
  const bundles: { uid: string; region: ShellRegion; account: EnrichedShellAccount | null; items: T[] }[] = [];
  for (const grp of groups.values()) {
    const uidBundles: T[][] = [];
    for (const it of grp.items) {
      const code = getPackageIdentifier(it).toUpperCase();
      const target = uidBundles.find(
        (b) => b.length < MAX_PACKS_PER_UCBOT_REQUEST && !b.some((x) => getPackageIdentifier(x).toUpperCase() === code)
      );
      if (target) target.push(it);
      else uidBundles.push([it]);
    }
    uidBundles.forEach((b) => bundles.push({ uid: grp.uid, region: grp.region, account: grp.account, items: b }));
  }

  // 3. One UC Bot request per bundle using that item's resolved shell account & code
  const results: CartDispatchResult<T>[] = [];
  const accountUpdates = new Map<string, { account: EnrichedShellAccount; postBalance?: number; shellsUsed: number }>();

  for (const bundle of bundles) {
    const shellAcc = bundle.account || (bundle.region === 'MY' ? fallbackMyAccount : null);
    const shellAutocode = resolveShellAutocode(shellAcc);
    const shellCode = getUCBotCodeForRegion(bundle.region);
    const codes = bundle.items.map(getPackageIdentifier);
    const isMulti = codes.length > 1;
    const expectedShells = bundle.items.reduce((sum, i) => sum + (Number(i.shellCost) || 0), 0);

    let res: any;
    try {
      res = await executeUCBotTopup(
        bundle.uid,
        isMulti ? codes : codes[0],
        'sg',
        shellAcc?.account_username || (bundle.region === 'MY' ? process.env.GARENA_SHELL_USERNAME || '' : ''),
        shellAcc?.password || (bundle.region === 'MY' ? process.env.GARENA_SHELL_PASSWORD || '' : ''),
        shellAutocode,
        shellCode
      );
    } catch (e: any) {
      res = { success: false, message: e?.message || 'Topup delivery failed' };
    }

    const ensureUpdateEntry = () => {
      if (!shellAcc?.id) return null;
      let entry = accountUpdates.get(shellAcc.id);
      if (!entry) {
        entry = { account: shellAcc, shellsUsed: 0 };
        accountUpdates.set(shellAcc.id, entry);
      }
      return entry;
    };

    if (typeof res?.postBalance === 'number') {
      const entry = ensureUpdateEntry();
      if (entry) entry.postBalance = res.postBalance;
    }

    const usedNote = typeof res?.balanceUsed === 'number' ? ` | balance_used=${res.balanceUsed} (expected ${expectedShells})` : '';
    const regionTag = `[${bundle.region}:${shellCode}]`;
    const bundleNote = isMulti
      ? `${regionTag} Bundled ${codes.length} packs in 1 UCBot request [${codes.join(',')}]${usedNote}`
      : `${regionTag}${usedNote}`;
    let reason = typeof res?.message === 'string' ? res.message : JSON.stringify(res?.message ?? 'Topup delivery failed');

    let outcome: CartItemOutcome;
    const reportedBalanceUsed = typeof res?.balanceUsed === 'number' ? res.balanceUsed : undefined;

    if (res?.success) {
      if (typeof reportedBalanceUsed === 'number' && reportedBalanceUsed <= 0) {
        outcome = 'failed';
        reason = `No shells deducted (balance_used=0, expected ${expectedShells}) — insufficient Garena Shell stock or package unavailable.`;
      } else if (isMulti && typeof reportedBalanceUsed === 'number' && reportedBalanceUsed < expectedShells) {
        outcome = 'review';
        reason = `Partial bundle delivery detected: UC Bot consumed ${reportedBalanceUsed} of ${expectedShells} expected shells. Verify which packs landed in-game before completing or refunding.`;
      } else {
        outcome = 'delivered';
        const entry = ensureUpdateEntry();
        if (entry) {
          entry.shellsUsed += typeof reportedBalanceUsed === 'number' ? reportedBalanceUsed : expectedShells;
        }
      }
    } else {
      const raw = res?.rawResponse || {};
      const definitelyNothingSpent = typeof reportedBalanceUsed === 'number' && reportedBalanceUsed <= 0;
      const maybePartlyDelivered =
        !definitelyNothingSpent &&
        (Boolean(raw.trx_id) || (typeof reportedBalanceUsed === 'number' && reportedBalanceUsed > 0));
      outcome = isMulti && maybePartlyDelivered ? 'review' : 'failed';
    }

    for (const it of bundle.items) {
      results.push({
        item: it,
        outcome,
        reason,
        transactionId: res?.transactionId,
        playerNickname: res?.playerNickname,
        bundleNote,
        shellRegion: bundle.region,
      });
    }
  }

  return { results, accountUpdates };
}

/**
 * Inserts a wallet refund audit transaction. Tries 'WALLET_REFUND' first; if the live DB
 * check constraint blocks it, falls back to 'ADMIN_ADJUSTMENT' so refunds are always visible
 * in the customer's wallet history.
 */
async function insertWalletRefundTx(
  adminSupabase: any,
  row: { user_id: string; amount: number; balance_after: number; description: string; created_at?: string }
) {
  const payload = {
    ...row,
    created_at: row.created_at || new Date().toISOString(),
  };
  const first = await adminSupabase.from('wallet_transactions').insert([{ ...payload, type: 'WALLET_REFUND' }]);
  if (!first.error) return;

  const fallback = await adminSupabase.from('wallet_transactions').insert([{ ...payload, type: 'ADMIN_ADJUSTMENT' }]);
  if (fallback.error) {
    console.error('[Order Flow] Failed to record wallet refund transaction:', fallback.error);
  }
}

/**
 * Syncs shell_accounts.available_balance with UC Bot's live post_balance whenever returned
 * (even when an order fails due to low stock!) so DB inventory stays accurate in real time.
 */
async function syncShellAccountBalance(
  adminSupabase: any,
  targetShellAcc: any,
  lastPostBalance: number | undefined,
  shellsUsedFallback: number
) {
  if (!targetShellAcc?.id || String(targetShellAcc.id).startsWith('shell_fallback')) return;
  if (typeof lastPostBalance !== 'number' && shellsUsedFallback <= 0) return;

  const nowIso = new Date().toISOString();
  await adminSupabase
    .from('shell_accounts')
    .update({
      available_balance:
        typeof lastPostBalance === 'number'
          ? lastPostBalance
          : Math.max(0, (targetShellAcc.available_balance || 0) - shellsUsedFallback),
      last_synced_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', targetShellAcc.id);
}

/**
 * Inserts a refunded cart order. Tries status 'refunded' (what the dashboards display as
 * "REFUNDED TO WALLET"); if the live DB check constraint doesn't allow it yet, falls back to
 * 'rejected' so the failed item is never silently missing from the customer's order history.
 */
async function insertRefundedOrder(adminSupabase: any, row: Record<string, any>) {
  const first = await adminSupabase.from('orders').insert([{ ...row, status: 'refunded' }]).select();
  if (!first.error) return first.data?.[0] || null;

  const fallback = await adminSupabase.from('orders').insert([{ ...row, status: 'rejected' }]).select();
  if (fallback.error) {
    console.error('[Order Flow] Failed to record refunded cart order:', fallback.error);
    return null;
  }
  return fallback.data?.[0] || null;
}

export async function POST(request: NextRequest) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

    if (!supabaseUrl || !supabaseServiceKey) {
      return NextResponse.json({ success: false, message: 'Missing server environment keys' }, { status: 500 });
    }

    // 1. Enforce strict server-side session authentication
    const authUser = await getAuthenticatedUser();
    if (!authUser) {
      return NextResponse.json(
        { success: false, message: 'Authentication required. Please log in to complete your order.' },
        { status: 401 }
      );
    }

    const body = await request.json();
    const {
      packageId,
      packageName,
      playerUid,
      paymentMethod = 'bank_transfer',
      receiptUrl = null,
      ezCashTrxId = null,
      bankReferenceCode = null,
      bankExpectedAmount = null,
      items,
    } = body;

    const adminSupabase = createAdminClient(supabaseUrl, supabaseServiceKey);

    // 1.B Batch Cart Checkout Handler (when items array is provided from Shopping Cart)
    if (items && Array.isArray(items) && items.length > 0) {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const uid = String(it.playerUid || '').replace(/[^a-zA-Z0-9_-]/g, '').trim();
        if (!uid || uid.length < 5) {
          return NextResponse.json({
            success: false,
            message: `Item #${i + 1} (${it.packageName || 'Top-up'}) requires a valid Free Fire Player UID (min 5 digits).`,
          }, { status: 400 });
        }
      }

      // Check if inventory restock is active
      const restockAlert = await getRestockAlert();
      if (restockAlert?.enabled) {
        return NextResponse.json({
          success: false,
          message: restockAlert.message || 'Free Fire SG/MY is currently restocking! Checkout is paused — please check back shortly.',
        }, { status: 400 });
      }

      const { data: allDbPackages, error: pkgFetchErr } = await adminSupabase
        .from('packages')
        .select('*')
        .eq('is_active', true);

      if (pkgFetchErr || !allDbPackages || allDbPackages.length === 0) {
        return NextResponse.json(
          { success: false, message: 'Unable to load active package catalog. Please refresh and try again.' },
          { status: 503 }
        );
      }
      const catalog = allDbPackages;

      const userRole = authUser.role || 'normal';
      const normalizedRole = userRole.toLowerCase();

      interface ExpandedItem {
        dbPackage: any;
        packageName: string;
        packageId: string;
        playerUid: string;
        unitPrice: number;
        shellCost: number;
      }

      const expandedItems: ExpandedItem[] = [];
      let totalAmount = 0;
      let totalShells = 0;

      for (const it of items) {
        const sanitizedUid = String(it.playerUid || '').replace(/[^a-zA-Z0-9_-]/g, '').trim();
        let dbPkg = catalog.find((p: any) => p.id === it.packageId) ||
          catalog.find((p: any) => p.package_name.toLowerCase() === (it.packageName || '').toLowerCase());

        if (!dbPkg || dbPkg.is_active === false) {
          return NextResponse.json({
            success: false,
            message: `Package "${it.packageName || it.packageId}" is no longer available. Please refresh the page.`,
          }, { status: 400 });
        }

        let unitPrice: number;
        if (normalizedRole === 'gold' || normalizedRole === 'admin') {
          unitPrice = Number(dbPkg.gold_price || dbPkg.silver_price || dbPkg.normal_price || dbPkg.price);
        } else if (normalizedRole === 'silver') {
          unitPrice = Number(dbPkg.silver_price || dbPkg.normal_price || dbPkg.price);
        } else {
          unitPrice = Number(dbPkg.normal_price || dbPkg.price);
        }

        const shellCost = Number(dbPkg.shell_cost) || 50;
        const qty = Math.max(1, Number(it.quantity) || 1);

        for (let q = 0; q < qty; q++) {
          expandedItems.push({
            dbPackage: dbPkg,
            packageName: dbPkg.package_name || it.packageName,
            packageId: dbPkg.id || it.packageId,
            playerUid: sanitizedUid,
            unitPrice,
            shellCost,
          });
          totalAmount += unitPrice;
          totalShells += shellCost;
        }
      }

      // Shell account retrieval for automated top-up (Multi-Region MY lkshell + SG lksgshell + Per-Package Routing)
      const [enrichedShellAccounts, pkgRoutingMap] = await Promise.all([
        loadEnrichedShellAccounts(adminSupabase),
        readPackageShellRoutingMap(adminSupabase),
      ]);

      // Block Weekly Lite Pack while its active route is SG and no SG shell account is configured (Under Maintenance)
      if (
        isWeeklyLiteUnderMaintenance(enrichedShellAccounts, pkgRoutingMap) &&
        expandedItems.some((it) => isWeeklyLitePackage(it.packageName))
      ) {
        return NextResponse.json(
          { success: false, message: WEEKLY_LITE_MAINTENANCE_MESSAGE },
          { status: 400 }
        );
      }

      const fallbackMyAccount: EnrichedShellAccount = {
        id: 'shell_fallback_1',
        account_username: process.env.GARENA_SHELL_USERNAME || '',
        password: process.env.GARENA_SHELL_PASSWORD || '',
        autocode: process.env.GARENA_SHELL_AUTOCODE || '',
        available_balance: 6508,
        shell_region: 'MY',
        buying_shell_amount: 1300,
        buying_base_price: 3380,
        unit_shell_cost: 3380 / 1300,
        is_main: true,
        is_active: true,
      };

      // Resolve each item's exact shell route (region, shell cost, optional pinned shell account)
      const prelimRouted = expandedItems.map((it) => {
        const route = resolvePackageRouting({
          packageId: it.packageId,
          packageName: it.packageName,
          dbShellCost: it.shellCost,
          accounts: enrichedShellAccounts,
          routingMap: pkgRoutingMap,
        });
        return { ...it, route };
      });

      // Sum required shells per target bucket (either a pinned account ID or region pool)
      const requiredByKey = new Map<string, number>();
      for (const item of prelimRouted) {
        const key = item.route.pinnedAccountId ? `acc:${item.route.pinnedAccountId}` : `reg:${item.route.region}`;
        requiredByKey.set(key, (requiredByKey.get(key) || 0) + item.route.shellCost);
      }

      const accountByKey = new Map<string, EnrichedShellAccount | null>();
      let stockDeficitMessage: string | null = null;

      if (paymentMethod === 'shadow_wallet' || paymentMethod === 'ez_cash') {
        for (const item of prelimRouted) {
          const key = item.route.pinnedAccountId ? `acc:${item.route.pinnedAccountId}` : `reg:${item.route.region}`;
          if (accountByKey.has(key)) continue;

          const needed = requiredByKey.get(key) || item.route.shellCost;
          const pick = selectShellAccountForRoute(enrichedShellAccounts, item.route, needed);
          const chosen = pick.account || (item.route.region === 'MY' && !item.route.pinnedAccountId ? fallbackMyAccount : null);
          accountByKey.set(key, chosen);

          const avail = Number(chosen?.available_balance ?? 0);
          if (!chosen || avail < needed) {
            stockDeficitMessage = `Insufficient ${item.route.region} Garena Shell stock for ${item.packageName} (${needed} ${item.route.region} Shells required, ${avail} available).`;
            break;
          }
        }
      }

      const routedExpandedItems = prelimRouted.map((item) => {
        const key = item.route.pinnedAccountId ? `acc:${item.route.pinnedAccountId}` : `reg:${item.route.region}`;
        return {
          ...item,
          shellRegion: item.route.region,
          shellCost: item.route.shellCost,
          shellAccount: accountByKey.get(key) || null,
        };
      });

      // 1. SHADOW WALLET BATCH CHECKOUT
      if (paymentMethod === 'shadow_wallet') {
        // Pre-checkout Shell Stock Guard: never charge wallet or fire UCBot if Garena stock is insufficient
        if (stockDeficitMessage) {
          checkAndNotifyLowStock(adminSupabase).catch((e) => console.warn('[StockMonitor] Wallet batch guard error:', e));
          return NextResponse.json({
            success: false,
            message: `Topup temporarily unavailable: ${stockDeficitMessage} Your Shadow Wallet was NOT charged. Please try again shortly.`,
          }, { status: 400 });
        }

        const { data: userProfile, error: profErr } = await adminSupabase
          .from('profiles')
          .select('*')
          .eq('id', authUser.id)
          .single();

        if (profErr || !userProfile) {
          return NextResponse.json({ success: false, message: 'User profile not found.' }, { status: 400 });
        }

        const currentWalletBalance = parseFloat(userProfile.wallet_balance || 0);
        if (currentWalletBalance < totalAmount) {
          return NextResponse.json({
            success: false,
            message: `Insufficient Shadow Wallet balance. Required: LKR ${totalAmount.toLocaleString()}, Available: LKR ${currentWalletBalance.toLocaleString()}`,
          }, { status: 400 });
        }

        const newWalletBalance = currentWalletBalance - totalAmount;
        const { data: updatedProfileRows, error: updateBalErr } = await adminSupabase
          .from('profiles')
          .update({
            wallet_balance: newWalletBalance,
            updated_at: new Date().toISOString(),
          })
          .eq('id', authUser.id)
          .eq('wallet_balance', currentWalletBalance)
          .gte('wallet_balance', totalAmount)
          .select();

        if (updateBalErr || !updatedProfileRows || updatedProfileRows.length === 0) {
          return NextResponse.json({
            success: false,
            message: 'Wallet payment failed: Concurrent transaction or insufficient balance.',
          }, { status: 400 });
        }

        await adminSupabase.from('wallet_transactions').insert([{
          user_id: authUser.id,
          type: 'PACKAGE_PURCHASE',
          amount: -totalAmount,
          balance_after: newWalletBalance,
          description: `Cart Checkout: ${expandedItems.length} items purchased via Shadow Wallet`,
          created_at: new Date().toISOString(),
        }]);

        const createdOrders = [];
        let lastTxId = '';
        let lastPlayerNickname = '';
        let shellsUsedTotal = 0;
        const deliveredItems: any[] = [];
        const failedItems: { item: any; reason: string }[] = [];
        const reviewItems: { item: any; reason: string }[] = [];
        let failedRefundTotal = 0;

        const { results: dispatchResults, accountUpdates } = await dispatchCartTopups(routedExpandedItems, fallbackMyAccount);

        for (const r of dispatchResults) {
          const it = r.item;
          const bundleSuffix = r.bundleNote ? ` | ${r.bundleNote}` : '';

          if (r.outcome === 'delivered') {
            shellsUsedTotal += it.shellCost;
            if (r.transactionId) lastTxId = r.transactionId;
            if (r.playerNickname) lastPlayerNickname = r.playerNickname;
            deliveredItems.push(it);

            const { data: ord } = await adminSupabase.from('orders').insert([{
              user_id: authUser.id,
              total_amount: it.unitPrice,
              status: 'completed',
              free_fire_player_id: it.playerUid,
              package_name: it.packageName,
              payment_method: 'shadow_wallet',
              admin_note: `Delivered via UCBot TxID: ${r.transactionId || ''}${bundleSuffix}`,
            }]).select();

            if (ord && ord[0]) createdOrders.push(ord[0]);

            await adminSupabase.from('purchase_transactions').insert([{
              user_id: authUser.id,
              package_id: it.packageId,
              package_name: it.packageName,
              free_fire_player_id: it.playerUid,
              shells_deducted: it.shellCost,
              price_paid: it.unitPrice,
              price_tier: userRole,
              status: 'completed',
              payment_method: 'shadow_wallet',
            }]);
          } else if (r.outcome === 'review') {
            // Bundle failed but UC Bot reported activity -> some packs may be in-game. Keep the payment, flag for admin.
            reviewItems.push({ item: it, reason: r.reason });

            const { data: ord } = await adminSupabase.from('orders').insert([{
              user_id: authUser.id,
              total_amount: it.unitPrice,
              status: 'pending',
              free_fire_player_id: it.playerUid,
              package_name: it.packageName,
              payment_method: 'shadow_wallet',
              admin_note: `MANUAL REVIEW: bundled UCBot request returned an error but may have partly delivered. Check in-game, then Complete or Refund. Reason: ${r.reason} | UCBot ref: ${r.transactionId || ''}${bundleSuffix}`,
            }]).select();

            if (ord && ord[0]) createdOrders.push(ord[0]);
          } else {
            failedItems.push({ item: it, reason: r.reason });
            failedRefundTotal += it.unitPrice;

            const ord = await insertRefundedOrder(adminSupabase, {
              user_id: authUser.id,
              total_amount: it.unitPrice,
              free_fire_player_id: it.playerUid,
              package_name: it.packageName,
              payment_method: 'shadow_wallet',
              admin_note: `Delivery failed & LKR ${it.unitPrice} auto-refunded to Shadow Wallet: ${r.reason}${bundleSuffix}`,
            });

            if (ord) createdOrders.push(ord);

            await adminSupabase.from('purchase_transactions').insert([{
              user_id: authUser.id,
              package_id: it.packageId,
              package_name: it.packageName,
              free_fire_player_id: it.playerUid,
              shells_deducted: 0,
              price_paid: it.unitPrice,
              price_tier: userRole,
              status: 'refunded',
              payment_method: 'shadow_wallet',
            }]);
          }
        }

        // 1. Instant Wallet Refund for any failed items
        if (failedRefundTotal > 0) {
          const refundedBalance = newWalletBalance + failedRefundTotal;
          await adminSupabase
            .from('profiles')
            .update({
              wallet_balance: refundedBalance,
              updated_at: new Date().toISOString(),
            })
            .eq('id', authUser.id);

          await insertWalletRefundTx(adminSupabase, {
            user_id: authUser.id,
            amount: failedRefundTotal,
            balance_after: refundedBalance,
            description: `Auto-refund for failed item(s): ${failedItems.map((f) => `${f.item.packageName} (${f.reason})`).join(', ')}. Refunded to Shadow Wallet.`,
          });
        }

        // 2. Sync shell balances per used shell account (prefer UC Bot's live post-balance, even if delivery failed!)
        for (const upd of accountUpdates.values()) {
          if (typeof upd.postBalance === 'number' || upd.shellsUsed > 0) {
            await syncShellAccountBalance(adminSupabase, upd.account, upd.postBalance, upd.shellsUsed);
          }
        }

        const reviewTotal = reviewItems.reduce((sum, r) => sum + r.item.unitPrice, 0);

        // 3. If ALL items failed delivery (and nothing is under review) -> Fail clearly, NO completed receipt
        if (deliveredItems.length === 0 && reviewItems.length === 0) {
          const firstErr = failedItems[0]?.reason || 'Provider delivery failed';
          return NextResponse.json({
            success: false,
            refunded_to_wallet: true,
            message: `Topup delivery failed (${firstErr}). Your payment of LKR ${failedRefundTotal.toLocaleString()} has been safely refunded to your Shadow Wallet balance!`,
            orders: createdOrders,
          }, { status: 400 });
        }

        // 4. If PARTIAL delivery (some refunded and/or some held for review)
        if (failedItems.length > 0 || reviewItems.length > 0) {
          const msgParts: string[] = [];
          if (deliveredItems.length > 0) msgParts.push(`${deliveredItems.length} package(s) delivered instantly.`);
          if (failedItems.length > 0) msgParts.push(`${failedItems.length} item(s) failed and LKR ${failedRefundTotal.toLocaleString()} was automatically refunded to your Shadow Wallet.`);
          if (reviewItems.length > 0) msgParts.push(`${reviewItems.length} item(s) (LKR ${reviewTotal.toLocaleString()}) are being checked by our team and will be delivered or refunded shortly.`);

          if (authUser.email && deliveredItems.length > 0) {
            sendPurchaseReceiptEmail(authUser.email, {
              orderId: createdOrders[0]?.id ? String(createdOrders[0].id).slice(0, 8).toUpperCase() : `W_${Date.now().toString().slice(-8)}`,
              transactionId: lastTxId || `W_${Date.now().toString().slice(-8)}`,
              packageName: `Partial Delivery (${deliveredItems.length} Delivered, ${failedItems.length} Refunded${reviewItems.length ? `, ${reviewItems.length} Under Review` : ''})`,
              itemsDelivered: deliveredItems.map((i) => i.packageName).join(', '),
              playerUid: deliveredItems[0]?.playerUid,
              playerNickname: lastPlayerNickname,
              amount: totalAmount - failedRefundTotal - reviewTotal,
              paymentMethod: 'Shadow Wallet',
              status: 'PARTIAL COMPLETED',
              resellerRole: userRole,
            }).catch((e) => console.warn('[EmailReceipt] Wallet batch partial error:', e));
          }

          checkAndNotifyLowStock(adminSupabase).catch((e) => console.warn('[StockMonitor] Wallet check error:', e));

          return NextResponse.json({
            success: true,
            status: 'partial',
            message: `⚡ Partial Top-Up: ${msgParts.join(' ')}`,
            orders: createdOrders,
            transactionId: lastTxId || `W_${Date.now().toString().slice(-8)}`,
            playerNickname: lastPlayerNickname,
            // Amount still charged (delivered + under review). Refunded items are excluded.
            totalAmount: totalAmount - failedRefundTotal,
            deliveredAmount: totalAmount - failedRefundTotal - reviewTotal,
            refundedAmount: failedRefundTotal,
            reviewAmount: reviewTotal,
            deliveredItems: deliveredItems.map((i) => i.packageName),
            refundedItems: failedItems.map((f) => f.item.packageName),
            reviewItems: reviewItems.map((r) => r.item.packageName),
          });
        }

        // 5. ALL items delivered successfully
        if (authUser.email) {
          sendPurchaseReceiptEmail(authUser.email, {
            orderId: createdOrders[0]?.id ? String(createdOrders[0].id).slice(0, 8).toUpperCase() : `W_${Date.now().toString().slice(-8)}`,
            transactionId: lastTxId || `W_${Date.now().toString().slice(-8)}`,
            packageName: expandedItems.length === 1 ? expandedItems[0].packageName : `Batch Top-Up (${expandedItems.length} Items)`,
            itemsDelivered: expandedItems.map((i) => i.packageName).join(', '),
            playerUid: expandedItems[0]?.playerUid,
            playerNickname: lastPlayerNickname,
            amount: totalAmount,
            paymentMethod: 'Shadow Wallet',
            status: 'COMPLETED & DELIVERED',
            resellerRole: userRole,
          }).catch((e) => console.warn('[EmailReceipt] Wallet batch error:', e));
        }

        checkAndNotifyLowStock(adminSupabase).catch((e) => console.warn('[StockMonitor] Wallet check error:', e));

        return NextResponse.json({
          success: true,
          status: 'completed',
          message: `⚡ Batch Top-Up Delivered! ${expandedItems.length} package(s) delivered instantly.`,
          orders: createdOrders,
          transactionId: lastTxId || `W_${Date.now().toString().slice(-8)}`,
          playerNickname: lastPlayerNickname,
          totalAmount,
        });
      }

      // 2. DIALOG EZ CASH BATCH CHECKOUT
      if (paymentMethod === 'ez_cash') {
        const cleanEzTrxId = String(ezCashTrxId || '').trim();
        if (!cleanEzTrxId) {
          return NextResponse.json({
            success: false,
            message: 'Dialog eZ Cash RN number is required. Please check your SMS receipt.',
          }, { status: 400 });
        }

        const { data: existingLocalOrders } = await adminSupabase
          .from('orders')
          .select('id')
          .ilike('admin_note', `%${cleanEzTrxId}%`)
          .limit(1);

        const { data: existingLocalWalletTx } = await adminSupabase
          .from('wallet_transactions')
          .select('id')
          .ilike('description', `%${cleanEzTrxId}%`)
          .limit(1);

        let existingEzTx: any = null;
        try {
          const { data } = await adminSupabase
            .from('ezcash_transactions')
            .select('id')
            .eq('trx_id', cleanEzTrxId)
            .limit(1);
          existingEzTx = data;
        } catch {}

        if (
          (existingLocalOrders && existingLocalOrders.length > 0) ||
          (existingLocalWalletTx && existingLocalWalletTx.length > 0) ||
          (existingEzTx && existingEzTx.length > 0)
        ) {
          return NextResponse.json({
            success: false,
            message: 'This eZ Cash transaction ID has already been claimed for an order or wallet deposit.',
          }, { status: 400 });
        }

        const verifyRes = await verifyEZCashTransaction(cleanEzTrxId);
        if (!verifyRes.success || !verifyRes.transaction) {
          return NextResponse.json({
            success: false,
            message: verifyRes.message || 'eZ Cash transaction verification failed.',
          }, { status: 400 });
        }

        const paidAmount = parseFloat(String(verifyRes.transaction.amount || 0));
        if (paidAmount < totalAmount) {
          return NextResponse.json({
            success: false,
            message: `Underpayment: Cart requires LKR ${totalAmount.toLocaleString()}, but received LKR ${paidAmount.toLocaleString()}.`,
          }, { status: 400 });
        }

        // Pre-dispatch Shell Stock Guard for verified eZ Cash batch checkout:
        // If Garena Shell stock is insufficient, safely credit verified funds to Shadow Wallet without firing empty UCBot calls
        if (stockDeficitMessage) {
          const { data: profData } = await adminSupabase
            .from('profiles')
            .select('wallet_balance')
            .eq('id', authUser.id)
            .single();
          const curBal = parseFloat(profData?.wallet_balance || 0);
          const newBal = curBal + paidAmount;

          await adminSupabase.from('profiles').update({
            wallet_balance: newBal,
            updated_at: new Date().toISOString(),
          }).eq('id', authUser.id);

          await insertWalletRefundTx(adminSupabase, {
            user_id: authUser.id,
            amount: paidAmount,
            balance_after: newBal,
            description: `eZ Cash TxID: ${cleanEzTrxId} credited to Shadow Wallet: ${stockDeficitMessage}`,
          });

          try {
            await adminSupabase.from('ezcash_transactions').insert([{
              trx_id: cleanEzTrxId,
              user_id: authUser.id,
              amount: paidAmount,
              sender_phone: verifyRes.transaction?.sender || null,
              provider: verifyRes.transaction?.provider || 'eZ Cash',
              purpose: 'cart_checkout',
              status: 'claimed',
              raw_response: verifyRes.raw || null,
              created_at: new Date().toISOString(),
            }]);
          } catch {}

          checkAndNotifyLowStock(adminSupabase).catch(() => {});

          return NextResponse.json({
            success: false,
            refunded_to_wallet: true,
            message: `eZ Cash verified (LKR ${paidAmount.toLocaleString()}), but Garena Shell stock is currently insufficient (${stockDeficitMessage}). Your full payment has been safely credited to your Shadow Wallet balance!`,
          }, { status: 400 });
        }

        const createdOrders = [];
        let lastTxId = cleanEzTrxId;
        let lastPlayerNickname = '';
        let shellsUsedTotal = 0;
        const deliveredItems: any[] = [];
        const failedItems: { item: any; reason: string }[] = [];
        const reviewItems: { item: any; reason: string }[] = [];
        let failedRefundTotal = 0;

        const { results: dispatchResults, accountUpdates } = await dispatchCartTopups(routedExpandedItems, fallbackMyAccount);

        for (const r of dispatchResults) {
          const it = r.item;
          const bundleSuffix = r.bundleNote ? ` | ${r.bundleNote}` : '';

          if (r.outcome === 'delivered') {
            shellsUsedTotal += it.shellCost;
            if (r.transactionId) lastTxId = r.transactionId;
            if (r.playerNickname) lastPlayerNickname = r.playerNickname;
            deliveredItems.push(it);

            const { data: ord } = await adminSupabase.from('orders').insert([{
              user_id: authUser.id,
              total_amount: it.unitPrice,
              status: 'completed',
              free_fire_player_id: it.playerUid,
              package_name: it.packageName,
              payment_method: 'ez_cash',
              admin_note: `eZ Cash TxID: ${cleanEzTrxId} | Delivered via UCBot TxID: ${r.transactionId || ''}${bundleSuffix}`,
            }]).select();

            if (ord && ord[0]) createdOrders.push(ord[0]);

            await adminSupabase.from('purchase_transactions').insert([{
              user_id: authUser.id,
              package_id: it.packageId,
              package_name: it.packageName,
              free_fire_player_id: it.playerUid,
              shells_deducted: it.shellCost,
              price_paid: it.unitPrice,
              price_tier: userRole,
              status: 'completed',
              payment_method: 'ez_cash',
            }]);
          } else if (r.outcome === 'review') {
            // Bundle failed but UC Bot reported activity -> some packs may be in-game. Keep the payment, flag for admin.
            reviewItems.push({ item: it, reason: r.reason });

            const { data: ord } = await adminSupabase.from('orders').insert([{
              user_id: authUser.id,
              total_amount: it.unitPrice,
              status: 'pending',
              free_fire_player_id: it.playerUid,
              package_name: it.packageName,
              payment_method: 'ez_cash',
              admin_note: `eZ Cash TxID: ${cleanEzTrxId} | MANUAL REVIEW: bundled UCBot request returned an error but may have partly delivered. Check in-game, then Complete or Refund. Reason: ${r.reason} | UCBot ref: ${r.transactionId || ''}${bundleSuffix}`,
            }]).select();

            if (ord && ord[0]) createdOrders.push(ord[0]);
          } else {
            failedItems.push({ item: it, reason: r.reason });
            failedRefundTotal += it.unitPrice;

            const ord = await insertRefundedOrder(adminSupabase, {
              user_id: authUser.id,
              total_amount: it.unitPrice,
              free_fire_player_id: it.playerUid,
              package_name: it.packageName,
              payment_method: 'ez_cash',
              admin_note: `eZ Cash TxID: ${cleanEzTrxId} | Delivery failed & LKR ${it.unitPrice} credited to Shadow Wallet: ${r.reason}${bundleSuffix}`,
            });

            if (ord) createdOrders.push(ord);

            await adminSupabase.from('purchase_transactions').insert([{
              user_id: authUser.id,
              package_id: it.packageId,
              package_name: it.packageName,
              free_fire_player_id: it.playerUid,
              shells_deducted: 0,
              price_paid: it.unitPrice,
              price_tier: userRole,
              status: 'refunded',
              payment_method: 'ez_cash',
            }]);
          }
        }

        // 1. Credit failed amounts to customer's Shadow Wallet
        if (failedRefundTotal > 0) {
          const { data: profData } = await adminSupabase
            .from('profiles')
            .select('wallet_balance')
            .eq('id', authUser.id)
            .single();
          const curBal = parseFloat(profData?.wallet_balance || 0);
          const newBal = curBal + failedRefundTotal;
          await adminSupabase.from('profiles').update({ wallet_balance: newBal }).eq('id', authUser.id);
          await insertWalletRefundTx(adminSupabase, {
            user_id: authUser.id,
            amount: failedRefundTotal,
            balance_after: newBal,
            description: `Credit for failed eZ Cash item(s): ${failedItems.map((f) => `${f.item.packageName} (${f.reason})`).join(', ')}. Funds credited to your Shadow Wallet.`,
          });
        }

        // 2. Sync shell balances per used shell account (prefer UC Bot's live post-balance, even if delivery failed!)
        for (const upd of accountUpdates.values()) {
          if (typeof upd.postBalance === 'number' || upd.shellsUsed > 0) {
            await syncShellAccountBalance(adminSupabase, upd.account, upd.postBalance, upd.shellsUsed);
          }
        }

        // 3. Audit claimed eZ Cash payment
        try {
          await adminSupabase.from('ezcash_transactions').insert([{
            trx_id: cleanEzTrxId,
            user_id: authUser.id,
            amount: paidAmount,
            sender_phone: verifyRes.transaction?.sender || null,
            provider: verifyRes.transaction?.provider || 'eZ Cash',
            purpose: 'cart_checkout',
            status: 'claimed',
            raw_response: verifyRes.raw || null,
            created_at: new Date().toISOString(),
          }]);
        } catch {}

        const reviewTotal = reviewItems.reduce((sum, r) => sum + r.item.unitPrice, 0);

        // 4. If ALL items failed delivery (and nothing is under review)
        if (deliveredItems.length === 0 && reviewItems.length === 0) {
          const firstErr = failedItems[0]?.reason || 'Topup delivery failed';
          return NextResponse.json({
            success: false,
            refunded_to_wallet: true,
            message: `eZ Cash verified, but Garena delivery failed (${firstErr}). Your payment of LKR ${failedRefundTotal.toLocaleString()} has been safely credited to your Shadow Wallet balance!`,
            orders: createdOrders,
          }, { status: 400 });
        }

        // 5. If PARTIAL items succeeded (some credited to wallet and/or some held for review)
        if (failedItems.length > 0 || reviewItems.length > 0) {
          const msgParts: string[] = [];
          if (deliveredItems.length > 0) msgParts.push(`${deliveredItems.length} package(s) delivered instantly.`);
          if (failedItems.length > 0) msgParts.push(`${failedItems.length} item(s) failed and LKR ${failedRefundTotal.toLocaleString()} was credited to your Shadow Wallet balance.`);
          if (reviewItems.length > 0) msgParts.push(`${reviewItems.length} item(s) (LKR ${reviewTotal.toLocaleString()}) are being checked by our team and will be delivered or refunded shortly.`);

          if (authUser.email && deliveredItems.length > 0) {
            sendPurchaseReceiptEmail(authUser.email, {
              orderId: createdOrders[0]?.id ? String(createdOrders[0].id).slice(0, 8).toUpperCase() : cleanEzTrxId,
              transactionId: lastTxId || cleanEzTrxId,
              packageName: `Partial Delivery (${deliveredItems.length} Delivered, ${failedItems.length} Credited to Wallet${reviewItems.length ? `, ${reviewItems.length} Under Review` : ''})`,
              itemsDelivered: deliveredItems.map((i) => i.packageName).join(', '),
              playerUid: deliveredItems[0]?.playerUid,
              playerNickname: lastPlayerNickname,
              amount: totalAmount - failedRefundTotal - reviewTotal,
              paymentMethod: 'Dialog eZ Cash',
              status: 'PARTIAL COMPLETED',
              resellerRole: userRole,
            }).catch((e) => console.warn('[EmailReceipt] eZ Cash batch partial error:', e));
          }

          checkAndNotifyLowStock(adminSupabase).catch((e) => console.warn('[StockMonitor] eZ Cash check error:', e));

          return NextResponse.json({
            success: true,
            status: 'partial',
            message: `⚡ Partial Delivery: ${msgParts.join(' ')}`,
            orders: createdOrders,
            transactionId: lastTxId,
            playerNickname: lastPlayerNickname,
            // Amount still charged (delivered + under review). Wallet-credited items are excluded.
            totalAmount: totalAmount - failedRefundTotal,
            deliveredAmount: totalAmount - failedRefundTotal - reviewTotal,
            refundedAmount: failedRefundTotal,
            reviewAmount: reviewTotal,
            deliveredItems: deliveredItems.map((i) => i.packageName),
            refundedItems: failedItems.map((f) => f.item.packageName),
            reviewItems: reviewItems.map((r) => r.item.packageName),
          });
        }

        // 6. ALL items delivered successfully
        if (authUser.email) {
          sendPurchaseReceiptEmail(authUser.email, {
            orderId: createdOrders[0]?.id ? String(createdOrders[0].id).slice(0, 8).toUpperCase() : cleanEzTrxId,
            transactionId: lastTxId || cleanEzTrxId,
            packageName: expandedItems.length === 1 ? expandedItems[0].packageName : `Batch Top-Up (${expandedItems.length} Items)`,
            itemsDelivered: expandedItems.map((i) => i.packageName).join(', '),
            playerUid: expandedItems[0]?.playerUid,
            playerNickname: lastPlayerNickname,
            amount: totalAmount,
            paymentMethod: 'Dialog eZ Cash',
            status: 'COMPLETED & DELIVERED',
            resellerRole: userRole,
          }).catch((e) => console.warn('[EmailReceipt] eZ Cash batch error:', e));
        }

        checkAndNotifyLowStock(adminSupabase).catch((e) => console.warn('[StockMonitor] eZ Cash check error:', e));

        return NextResponse.json({
          success: true,
          status: 'completed',
          message: `⚡ Dialog eZ Cash Verified! ${expandedItems.length} package(s) delivered instantly.`,
          orders: createdOrders,
          transactionId: lastTxId,
          playerNickname: lastPlayerNickname,
          totalAmount,
        });
      }

      // 3. BANK TRANSFER BATCH CHECKOUT (ShadowPay LK Auto-Verify via Reference Code + Unique Sub-Amount!)
      const cleanBankRef = bankReferenceCode ? String(bankReferenceCode).trim().toUpperCase() : '';
      const exactBankAmt =
        bankExpectedAmount !== undefined && bankExpectedAmount !== null && bankExpectedAmount !== ''
          ? Number(bankExpectedAmount)
          : null;

      if (cleanBankRef) {
        const bankVerify = await verifyAndClaimBankReceipt({
          merchantId: SHADOW_MASTER_MERCHANT_ID,
          referenceCode: cleanBankRef,
          exactAmount: exactBankAmt,
          minAmount: totalAmount,
          claimedByRef: `site_cart:${authUser.email}`,
          dryRun: false,
        });

        if (!bankVerify.success || !bankVerify.transaction) {
          return NextResponse.json(
            {
              success: false,
              message:
                bankVerify.message ||
                `Bank transfer not detected yet for Reference ${cleanBankRef}. Wait 20–40 seconds after transferring and click Verify & Pay again.`,
            },
            { status: 400 }
          );
        }

        const paidBankAmt = Number(bankVerify.transaction.amount || totalAmount);
        const bankLabel = `${bankVerify.transaction.bank_name} (${cleanBankRef})`;

        if (stockDeficitMessage) {
          const { data: profData } = await adminSupabase
            .from('profiles')
            .select('wallet_balance')
            .eq('id', authUser.id)
            .single();
          const curBal = parseFloat(profData?.wallet_balance || 0);
          const newBal = Math.round((curBal + paidBankAmt) * 100) / 100;
          await adminSupabase.from('profiles').update({ wallet_balance: newBal }).eq('id', authUser.id);
          await insertWalletRefundTx(adminSupabase, {
            user_id: authUser.id,
            amount: paidBankAmt,
            balance_after: newBal,
            description: `Bank Transfer ${bankLabel} credited to Shadow Wallet: ${stockDeficitMessage}`,
          });
          checkAndNotifyLowStock(adminSupabase).catch(() => {});
          return NextResponse.json(
            {
              success: false,
              refunded_to_wallet: true,
              message: `Bank transfer verified (LKR ${paidBankAmt.toFixed(2)}), but Garena Shell stock is currently insufficient (${stockDeficitMessage}). Your full payment has been safely credited to your Shadow Wallet!`,
            },
            { status: 400 }
          );
        }

        const bankOrders: any[] = [];
        let lastBankTxId = cleanBankRef;
        let lastBankNick = '';
        const deliveredBank: any[] = [];
        const failedBank: { item: any; reason: string }[] = [];
        const reviewBank: { item: any; reason: string }[] = [];
        let failedBankRefund = 0;

        const { results: bResults, accountUpdates: bAccUpdates } = await dispatchCartTopups(
          routedExpandedItems,
          fallbackMyAccount
        );

        for (const r of bResults) {
          const it: any = r.item;
          const bSuffix = r.bundleNote ? ` | ${r.bundleNote}` : '';
          if (r.outcome === 'delivered') {
            if (r.transactionId) lastBankTxId = r.transactionId;
            if (r.playerNickname) lastBankNick = r.playerNickname;
            deliveredBank.push(it);
            const { data: ord } = await adminSupabase
              .from('orders')
              .insert([
                {
                  user_id: authUser.id,
                  total_amount: it.unitPrice,
                  status: 'completed',
                  free_fire_player_id: it.playerUid,
                  package_name: it.packageName,
                  payment_method: 'bank_transfer',
                  admin_note: `ShadowPay Bank Auto-Verified | ${bankLabel} | Paid LKR ${paidBankAmt.toFixed(2)} | Delivered via UCBot TxID: ${r.transactionId || ''}${bSuffix}`,
                },
              ])
              .select();
            if (ord && ord[0]) bankOrders.push(ord[0]);
            await adminSupabase.from('purchase_transactions').insert([
              {
                user_id: authUser.id,
                package_id: it.packageId,
                package_name: it.packageName,
                free_fire_player_id: it.playerUid,
                shells_deducted: it.shellCost,
                price_paid: it.unitPrice,
                price_tier: userRole,
                status: 'completed',
                payment_method: 'bank_transfer',
              },
            ]);
          } else if (r.outcome === 'review') {
            reviewBank.push({ item: it, reason: r.reason });
            const { data: ord } = await adminSupabase
              .from('orders')
              .insert([
                {
                  user_id: authUser.id,
                  total_amount: it.unitPrice,
                  status: 'pending',
                  free_fire_player_id: it.playerUid,
                  package_name: it.packageName,
                  payment_method: 'bank_transfer',
                  admin_note: `ShadowPay Bank Auto-Verified (${bankLabel}) | MANUAL REVIEW: ${r.reason}${bSuffix}`,
                },
              ])
              .select();
            if (ord && ord[0]) bankOrders.push(ord[0]);
          } else {
            failedBank.push({ item: it, reason: r.reason });
            failedBankRefund += it.unitPrice;
            const ord = await insertRefundedOrder(adminSupabase, {
              user_id: authUser.id,
              total_amount: it.unitPrice,
              free_fire_player_id: it.playerUid,
              package_name: it.packageName,
              payment_method: 'bank_transfer',
              admin_note: `ShadowPay Bank Auto-Verified (${bankLabel}) | Delivery failed & refunded LKR ${it.unitPrice} to Shadow Wallet: ${r.reason}${bSuffix}`,
            });
            if (ord) bankOrders.push(ord);
          }
        }

        for (const upd of bAccUpdates.values()) {
          await syncShellAccountBalance(adminSupabase, upd.account, upd.postBalance, upd.shellsUsed);
        }

        if (failedBankRefund > 0) {
          const { data: profData } = await adminSupabase
            .from('profiles')
            .select('wallet_balance')
            .eq('id', authUser.id)
            .single();
          const curBal = parseFloat(profData?.wallet_balance || 0);
          const newBal = Math.round((curBal + failedBankRefund) * 100) / 100;
          await adminSupabase.from('profiles').update({ wallet_balance: newBal }).eq('id', authUser.id);
          await insertWalletRefundTx(adminSupabase, {
            user_id: authUser.id,
            amount: failedBankRefund,
            balance_after: newBal,
            description: `Refund for failed Bank Transfer (${cleanBankRef}) item(s)`,
          });
        }

        checkAndNotifyLowStock(adminSupabase).catch(() => {});

        if (deliveredBank.length === 0 && reviewBank.length === 0) {
          return NextResponse.json(
            {
              success: false,
              refunded_to_wallet: true,
              message: `Bank transfer verified (${bankLabel}), but delivery failed. LKR ${failedBankRefund.toLocaleString()} has been credited to your Shadow Wallet!`,
              orders: bankOrders,
            },
            { status: 400 }
          );
        }

        if (authUser.email) {
          sendPurchaseReceiptEmail(authUser.email, {
            orderId: bankOrders[0]?.id ? String(bankOrders[0].id).slice(0, 8).toUpperCase() : cleanBankRef,
            transactionId: lastBankTxId,
            packageName: expandedItems.length === 1 ? expandedItems[0].packageName : `Batch Top-Up (${expandedItems.length} Items)`,
            itemsDelivered: deliveredBank.map((i) => i.packageName).join(', '),
            playerUid: deliveredBank[0]?.playerUid || expandedItems[0]?.playerUid,
            playerNickname: lastBankNick,
            amount: totalAmount - failedBankRefund,
            paymentMethod: `Bank Transfer (${bankVerify.transaction.bank_name})`,
            status: failedBank.length > 0 ? 'PARTIAL COMPLETED' : 'COMPLETED & DELIVERED',
            resellerRole: userRole,
          }).catch(() => {});
        }

        return NextResponse.json({
          success: true,
          status: failedBank.length > 0 ? 'partial' : 'completed',
          message: `⚡ Bank Transfer Verified (${bankLabel})! ${deliveredBank.length} package(s) delivered instantly.`,
          orders: bankOrders,
          transactionId: lastBankTxId,
          playerNickname: lastBankNick,
          totalAmount: totalAmount - failedBankRefund,
          refundedAmount: failedBankRefund,
          deliveredItems: deliveredBank.map((i) => i.packageName),
          refundedItems: failedBank.map((f) => f.item.packageName),
        });
      }

      // Legacy fallback if slip uploaded without reference code
      const createdOrders = [];
      for (const it of expandedItems) {
        const { data: ord } = await adminSupabase.from('orders').insert([{
          user_id: authUser.id,
          total_amount: it.unitPrice,
          status: receiptUrl ? 'proof_submitted' : 'pending',
          receipt_path: receiptUrl,
          receipt_url: receiptUrl,
          free_fire_player_id: it.playerUid,
          package_name: it.packageName,
          payment_method: 'bank_transfer',
          admin_note: 'Bank transfer cart batch order awaiting admin slip verification',
        }]).select();

        if (ord && ord[0]) createdOrders.push(ord[0]);

        await adminSupabase.from('purchase_transactions').insert([{
          user_id: authUser.id,
          package_id: it.packageId,
          package_name: it.packageName,
          free_fire_player_id: it.playerUid,
          shells_deducted: 0,
          price_paid: it.unitPrice,
          price_tier: userRole,
          status: receiptUrl ? 'proof_submitted' : 'pending',
          payment_method: 'bank_transfer',
          receipt_path: receiptUrl,
        }]);
      }

      if (authUser.email) {
        sendPurchaseReceiptEmail(authUser.email, {
          orderId: createdOrders[0]?.id ? String(createdOrders[0].id).slice(0, 8).toUpperCase() : `BT_${Date.now().toString().slice(-6)}`,
          transactionId: receiptUrl ? 'BANK_SLIP_SUBMITTED' : 'AWAITING_SLIP',
          packageName: expandedItems.length === 1 ? expandedItems[0].packageName : `Batch Top-Up (${expandedItems.length} Items)`,
          itemsDelivered: expandedItems.map((i) => i.packageName).join(', '),
          playerUid: expandedItems[0]?.playerUid,
          amount: totalAmount,
          paymentMethod: 'Bank Transfer (Slip Review)',
          status: receiptUrl ? 'PROOF SUBMITTED (UNDER REVIEW)' : 'PENDING PAYMENT',
          resellerRole: userRole,
        }).catch((e) => console.warn('[EmailReceipt] Bank transfer batch error:', e));
      }

      return NextResponse.json({
        success: true,
        status: receiptUrl ? 'proof_submitted' : 'pending',
        message: 'Bank transfer orders created successfully. Payment receipt is under review by admin team.',
        orders: createdOrders,
        transactionId: `BT_${Date.now().toString().slice(-8)}`,
        receiptUrl,
        totalAmount,
      });
    }

    const sanitizedPlayerUid = String(playerUid || '').replace(/[^a-zA-Z0-9_-]/g, '').trim();

    if (!sanitizedPlayerUid) {
      return NextResponse.json({ success: false, message: 'Invalid request: valid Free Fire Player UID is required.' }, { status: 400 });
    }

    // 2. Fetch official package from database (Server-Side Price Calculation)
    let dbPackage: any = null;
    if (packageId) {
      const { data: pkgById } = await adminSupabase
        .from('packages')
        .select('*')
        .eq('id', packageId)
        .maybeSingle();
      dbPackage = pkgById;
    }

    if (!dbPackage && packageName) {
      const { data: pkgByName } = await adminSupabase
        .from('packages')
        .select('*')
        .ilike('package_name', packageName.trim())
        .maybeSingle();
      dbPackage = pkgByName;
    }

    if (!dbPackage) {
      return NextResponse.json(
        { success: false, message: 'The selected top-up package is no longer available. Please refresh the page.' },
        { status: 400 }
      );
    }

    if (dbPackage.is_active === false) {
      return NextResponse.json(
        { success: false, message: 'This top-up package is currently inactive or unavailable.' },
        { status: 400 }
      );
    }

    // 3. Compute verified price strictly server-side based on the authenticated user's role
    const userRole = authUser.role || 'normal';
    const normalizedRole = userRole.toLowerCase();
    let verifiedPrice: number;

    if (normalizedRole === 'gold' || normalizedRole === 'admin') {
      verifiedPrice = Number(dbPackage.gold_price || dbPackage.silver_price || dbPackage.normal_price || dbPackage.price);
    } else if (normalizedRole === 'silver') {
      verifiedPrice = Number(dbPackage.silver_price || dbPackage.normal_price || dbPackage.price);
    } else {
      verifiedPrice = Number(dbPackage.normal_price || dbPackage.price);
    }

    if (!Number.isFinite(verifiedPrice) || verifiedPrice <= 0) {
      return NextResponse.json(
        { success: false, message: 'Invalid package pricing configuration.' },
        { status: 500 }
      );
    }

    const requiredShellCost = Number(dbPackage.shell_cost) || 50;
    const verifiedPackageName = dbPackage.package_name || packageName || 'Free Fire Diamonds';
    const amountToDeduct = verifiedPrice;
    const effectiveUserId = authUser.id;

    const [singleShellAccounts, singleRoutingMap] = await Promise.all([
      loadEnrichedShellAccounts(adminSupabase),
      readPackageShellRoutingMap(adminSupabase),
    ]);

    // Block Weekly Lite Pack while its active route is SG and no SG shell account is configured (Under Maintenance)
    if (isWeeklyLitePackage(verifiedPackageName) && isWeeklyLiteUnderMaintenance(singleShellAccounts, singleRoutingMap)) {
      return NextResponse.json(
        { success: false, message: WEEKLY_LITE_MAINTENANCE_MESSAGE },
        { status: 400 }
      );
    }

    const singleRoute = resolvePackageRouting({
      packageId: dbPackage.id || packageId,
      packageName: verifiedPackageName,
      dbShellCost: requiredShellCost,
      accounts: singleShellAccounts,
      routingMap: singleRoutingMap,
    });
    let actualShellsDeducted = singleRoute.shellCost;

    let initialStatus = receiptUrl ? 'proof_submitted' : 'pending';
    let topupDispatchMsg = '';
    let ucBotSuccessData: any = null;

    // 4. Handle Shadow Wallet Payment with Concurrency & Race-Condition Lock
    if (paymentMethod === 'shadow_wallet') {
      const { data: userProfile, error: profErr } = await adminSupabase
        .from('profiles')
        .select('*')
        .eq('id', effectiveUserId)
        .single();

      if (profErr || !userProfile) {
        return NextResponse.json({ success: false, message: 'User profile not found for wallet payment.' }, { status: 400 });
      }

      const currentWalletBalance = parseFloat(userProfile.wallet_balance || 0);
      if (currentWalletBalance < amountToDeduct) {
        return NextResponse.json({
          success: false,
          message: `Insufficient Shadow Wallet balance. Required: LKR ${amountToDeduct.toLocaleString()}, Available: LKR ${currentWalletBalance.toLocaleString()}`,
        }, { status: 400 });
      }

      // Resolve multi-region & per-package routing (honors Admin pinned account / MY or SG toggle)
      const singleRegionW = singleRoute.region;
      const effectiveShellCostW = singleRoute.shellCost;
      const shellCodeW = singleRoute.shellCode;
      const pickW = selectShellAccountForRoute(singleShellAccounts, singleRoute, effectiveShellCostW);

      let targetShellAcc: any = pickW.account;
      if (!targetShellAcc && singleRegionW === 'MY' && !singleRoute.pinnedAccountId) {
        targetShellAcc = {
          id: 'shell_fallback_1',
          account_username: process.env.GARENA_SHELL_USERNAME || '',
          password: process.env.GARENA_SHELL_PASSWORD || '',
          autocode: process.env.GARENA_SHELL_AUTOCODE || '',
          available_balance: 6508,
          shell_region: 'MY',
          is_main: true,
        };
      }

      if (!targetShellAcc || (targetShellAcc.available_balance ?? 0) < effectiveShellCostW) {
        return NextResponse.json({
          success: false,
          message: `Topup unavailable: Insufficient ${singleRegionW} Garena Shell stock for ${verifiedPackageName} (${effectiveShellCostW} ${singleRegionW} Shells required). Please contact support.`,
        }, { status: 400 });
      }

      // ATOMIC WALLET DEDUCTION with row verification (Prevents double spending race conditions)
      const newWalletBalance = currentWalletBalance - amountToDeduct;
      const { data: updatedProfileRows, error: updateBalErr } = await adminSupabase
        .from('profiles')
        .update({
          wallet_balance: newWalletBalance,
          updated_at: new Date().toISOString(),
        })
        .eq('id', effectiveUserId)
        .eq('wallet_balance', currentWalletBalance)
        .gte('wallet_balance', amountToDeduct)
        .select();

      if (updateBalErr || !updatedProfileRows || updatedProfileRows.length === 0) {
        return NextResponse.json({
          success: false,
          message: 'Wallet payment failed: Insufficient balance or concurrent transaction in progress. Please refresh and try again.',
        }, { status: 400 });
      }

      // Log wallet transaction
      await adminSupabase.from('wallet_transactions').insert([{
        user_id: effectiveUserId,
        type: 'PACKAGE_PURCHASE',
        amount: -amountToDeduct,
        balance_after: newWalletBalance,
        description: `Purchased package: ${verifiedPackageName} (${effectiveShellCostW} ${singleRegionW} Shells) -> Free Fire UID: ${sanitizedPlayerUid}`,
        created_at: new Date().toISOString(),
      }]);

      // Trigger UCBot Topup API delivery
      let ucBotRes: any = null;
      try {
        const shellAutocode = resolveShellAutocode(targetShellAcc);

        const targetPackageIdentifier = (dbPackage.package_code && String(dbPackage.package_code).trim())
          ? String(dbPackage.package_code).trim()
          : verifiedPackageName;

        ucBotRes = await executeUCBotTopup(
          sanitizedPlayerUid,
          targetPackageIdentifier,
          'sg',
          targetShellAcc?.account_username || (singleRegionW === 'MY' ? process.env.GARENA_SHELL_USERNAME || '' : ''),
          targetShellAcc?.password || (singleRegionW === 'MY' ? process.env.GARENA_SHELL_PASSWORD || '' : ''),
          shellAutocode,
          shellCodeW
        );
        topupDispatchMsg = `[${singleRegionW}:${shellCodeW}] ${ucBotRes.message}`;
      } catch (e: any) {
        console.error('[Order Flow] UC Bot Topup Exception:', e);
        ucBotRes = {
          success: false,
          message: `UC Bot network error: ${e.message}`,
        };
      }

      // Check if Topup Delivery Failed -> Instant Rollback
      if (!ucBotRes || !ucBotRes.success) {
        console.error('[Order Flow] Topup delivery failed! Reverting wallet deduction...');

        // Sync live post-balance if UC Bot returned it (e.g. Shell balance is low)
        if (typeof ucBotRes?.postBalance === 'number') {
          await syncShellAccountBalance(adminSupabase, targetShellAcc, ucBotRes.postBalance, 0);
        }

        // 1. Rollback wallet deduction immediately
        await adminSupabase
          .from('profiles')
          .update({
            wallet_balance: currentWalletBalance,
            updated_at: new Date().toISOString(),
          })
          .eq('id', effectiveUserId);

        // 2. Audit record for failed attempt
        await adminSupabase.from('wallet_transactions').insert([{
          user_id: effectiveUserId,
          type: 'PACKAGE_PURCHASE',
          amount: 0,
          balance_after: currentWalletBalance,
          description: `Topup delivery failed for ${verifiedPackageName} (UID: ${sanitizedPlayerUid}). Reason: ${ucBotRes?.message || 'Delivery error'}. Your wallet was NOT charged.`,
          created_at: new Date().toISOString(),
        }]);

        // 3. Log failed/refunded order (uses fallback 'rejected' if DB check constraint rejects 'refunded')
        await insertRefundedOrder(adminSupabase, {
          user_id: effectiveUserId,
          total_amount: amountToDeduct,
          admin_note: `Delivery failed & LKR ${amountToDeduct} auto-refunded to Shadow Wallet: ${ucBotRes?.message || 'Unknown error'}`,
          free_fire_player_id: sanitizedPlayerUid,
          package_name: verifiedPackageName,
          payment_method: 'shadow_wallet',
        });

        return NextResponse.json({
          success: false,
          message: ucBotRes?.message || 'Topup delivery failed on Garena. Your Shadow Wallet was NOT charged.',
          error: ucBotRes?.message || 'Topup delivery failed',
          details: ucBotRes?.rawResponse || null,
        }, { status: 400 });
      }

      // Topup SUCCEEDED!
      initialStatus = 'completed';
      ucBotSuccessData = ucBotRes;
      actualShellsDeducted = typeof ucBotRes.balanceUsed === 'number' && ucBotRes.balanceUsed > 0 ? ucBotRes.balanceUsed : effectiveShellCostW;

      // Update Shell balance
      const newShellBal = typeof ucBotRes.postBalance === 'number'
        ? ucBotRes.postBalance
        : Math.max(0, ((targetShellAcc?.available_balance ?? 6508)) - actualShellsDeducted);

      if (targetShellAcc && targetShellAcc.id && !String(targetShellAcc.id).startsWith('shell_fallback')) {
        await adminSupabase
          .from('shell_accounts')
          .update({
            available_balance: newShellBal,
            last_synced_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq('id', targetShellAcc.id);
      } else if (targetShellAcc?.account_username) {
        await adminSupabase
          .from('shell_accounts')
          .update({
            available_balance: newShellBal,
            last_synced_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq('account_username', targetShellAcc.account_username);
      }
    } else if (paymentMethod === 'ez_cash') {
      // 4.B Handle Dialog eZ Cash Payment with Instant UCBot Delivery
      const cleanEzTrxId = String(ezCashTrxId || '').trim();
      if (!cleanEzTrxId) {
        return NextResponse.json({
          success: false,
          message: 'Dialog eZ Cash Transaction ID is required. Please check your SMS receipt.',
        }, { status: 400 });
      }

      // Check local database for replay attempts
      const { data: existingLocalOrders } = await adminSupabase
        .from('orders')
        .select('id')
        .ilike('admin_note', `%${cleanEzTrxId}%`)
        .limit(1);

      const { data: existingLocalWalletTx } = await adminSupabase
        .from('wallet_transactions')
        .select('id')
        .ilike('description', `%${cleanEzTrxId}%`)
        .limit(1);

      let existingEzTx: any = null;
      try {
        const { data } = await adminSupabase
          .from('ezcash_transactions')
          .select('id')
          .eq('trx_id', cleanEzTrxId)
          .limit(1);
        existingEzTx = data;
      } catch {}

      if (
        (existingLocalOrders && existingLocalOrders.length > 0) ||
        (existingLocalWalletTx && existingLocalWalletTx.length > 0) ||
        (existingEzTx && existingEzTx.length > 0)
      ) {
        return NextResponse.json({
          success: false,
          message: 'This eZ Cash transaction ID has already been claimed for an order or wallet deposit.',
        }, { status: 400 });
      }

      // Verify transaction via UCBot / Firebase SMS Gateway
      const verifyRes = await verifyEZCashTransaction(cleanEzTrxId);
      if (!verifyRes.success || !verifyRes.transaction) {
        return NextResponse.json({
          success: false,
          message: verifyRes.message || 'eZ Cash transaction verification failed.',
        }, { status: 400 });
      }

      const paidAmount = parseFloat(String(verifyRes.transaction.amount || 0));
      if (paidAmount < verifiedPrice) {
        return NextResponse.json({
          success: false,
          message: `Underpayment: Package requires LKR ${verifiedPrice.toLocaleString()}, but received LKR ${paidAmount.toLocaleString()}. Please contact support.`,
        }, { status: 400 });
      }

      // Resolve multi-region & per-package routing for eZ Cash single package
      const singleRegionEz = singleRoute.region;
      const effectiveShellCostEz = singleRoute.shellCost;
      const shellCodeEz = singleRoute.shellCode;
      const pickEz = selectShellAccountForRoute(singleShellAccounts, singleRoute, effectiveShellCostEz);

      let targetShellAcc: any = pickEz.account;
      if (!targetShellAcc && singleRegionEz === 'MY' && !singleRoute.pinnedAccountId) {
        targetShellAcc = {
          id: 'shell_fallback_1',
          account_username: process.env.GARENA_SHELL_USERNAME || '',
          password: process.env.GARENA_SHELL_PASSWORD || '',
          autocode: process.env.GARENA_SHELL_AUTOCODE || '',
          available_balance: 6508,
          shell_region: 'MY',
          is_main: true,
        };
      }

      if (!targetShellAcc || (targetShellAcc.available_balance ?? 0) < effectiveShellCostEz) {
        // Automatically credit the verified money to Shadow Wallet so funds are never lost
        const { data: profData } = await adminSupabase
          .from('profiles')
          .select('wallet_balance')
          .eq('id', effectiveUserId)
          .single();
        const curBal = parseFloat(profData?.wallet_balance || 0);
        const newBal = curBal + paidAmount;
        await adminSupabase.from('profiles').update({ wallet_balance: newBal }).eq('id', effectiveUserId);
        await insertWalletRefundTx(adminSupabase, {
          user_id: effectiveUserId,
          amount: paidAmount,
          balance_after: newBal,
          description: `Credited payment for ${verifiedPackageName}: Insufficient ${singleRegionEz} Garena Shell stock at time of order. Funds added to your Shadow Wallet.`,
        });

        return NextResponse.json({
          success: false,
          refunded_to_wallet: true,
          message: `Topup currently unavailable (Insufficient ${singleRegionEz} Garena Shell stock). Your payment of LKR ${paidAmount.toLocaleString()} has been safely credited to your Shadow Wallet balance.`,
        }, { status: 400 });
      }

      // Execute UCBot Topup Delivery
      let ucBotRes: any = null;
      try {
        const shellAutocode = resolveShellAutocode(targetShellAcc);

        const targetPackageIdentifier = (dbPackage.package_code && String(dbPackage.package_code).trim())
          ? String(dbPackage.package_code).trim()
          : verifiedPackageName;

        ucBotRes = await executeUCBotTopup(
          sanitizedPlayerUid,
          targetPackageIdentifier,
          'sg',
          targetShellAcc?.account_username || (singleRegionEz === 'MY' ? process.env.GARENA_SHELL_USERNAME || '' : ''),
          targetShellAcc?.password || (singleRegionEz === 'MY' ? process.env.GARENA_SHELL_PASSWORD || '' : ''),
          shellAutocode,
          shellCodeEz
        );
        topupDispatchMsg = `[${singleRegionEz}:${shellCodeEz}] ${ucBotRes.message}`;
      } catch (e: any) {
        console.error('[Order Flow eZ Cash] UC Bot Topup Exception:', e);
        ucBotRes = {
          success: false,
          message: `UC Bot network error: ${e.message}`,
        };
      }

      // If delivery failed -> Safely credit payment to customer's Shadow Wallet
      if (!ucBotRes || !ucBotRes.success) {
        console.error('[Order Flow eZ Cash] Delivery failed! Crediting payment to user wallet...');
        if (typeof ucBotRes?.postBalance === 'number') {
          await syncShellAccountBalance(adminSupabase, targetShellAcc, ucBotRes.postBalance, 0);
        }
        const { data: profData } = await adminSupabase
          .from('profiles')
          .select('wallet_balance')
          .eq('id', effectiveUserId)
          .single();
        const curBal = parseFloat(profData?.wallet_balance || 0);
        const newBal = curBal + paidAmount;
        await adminSupabase.from('profiles').update({ wallet_balance: newBal }).eq('id', effectiveUserId);
        await insertWalletRefundTx(adminSupabase, {
          user_id: effectiveUserId,
          amount: paidAmount,
          balance_after: newBal,
          description: `Refund for failed eZ Cash order: ${verifiedPackageName} (UID: ${sanitizedPlayerUid}). Reason: ${ucBotRes?.message || 'Delivery error'}. Funds credited to your Shadow Wallet.`,
        });

        return NextResponse.json({
          success: false,
          refunded_to_wallet: true,
          message: `eZ Cash verified (LKR ${paidAmount.toLocaleString()}), but Garena top-up failed (${ucBotRes?.message || 'Service busy'}). Your funds have been 100% safely credited to your Shadow Wallet balance!`,
        }, { status: 400 });
      }

      // Topup SUCCEEDED!
      initialStatus = 'completed';
      ucBotSuccessData = ucBotRes;
      actualShellsDeducted = typeof ucBotRes.balanceUsed === 'number' && ucBotRes.balanceUsed > 0 ? ucBotRes.balanceUsed : effectiveShellCostEz;

      // Update Shell balance
      const newShellBal = typeof ucBotRes.postBalance === 'number'
        ? ucBotRes.postBalance
        : Math.max(0, ((targetShellAcc?.available_balance ?? 6508)) - actualShellsDeducted);

      if (targetShellAcc && targetShellAcc.id && !String(targetShellAcc.id).startsWith('shell_fallback')) {
        await adminSupabase
          .from('shell_accounts')
          .update({
            available_balance: newShellBal,
            last_synced_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq('id', targetShellAcc.id);
      }

      // Audit in ezcash_transactions
      try {
        await adminSupabase.from('ezcash_transactions').insert([{
          trx_id: cleanEzTrxId,
          user_id: effectiveUserId,
          amount: paidAmount,
          sender_phone: verifyRes.transaction?.sender || null,
          provider: verifyRes.transaction?.provider || 'eZ Cash',
          purpose: 'order_payment',
          status: 'claimed',
          raw_response: verifyRes.raw || null,
          created_at: new Date().toISOString(),
        }]);
      } catch {}
    } else if (paymentMethod === 'bank_transfer' && bankReferenceCode && String(bankReferenceCode).trim()) {
      // 4.C Handle ShadowPay LK Automated Bank Transfer Verification + Instant UCBot Delivery (NO SLIP NEEDED!)
      const cleanBankRef = String(bankReferenceCode).trim().toUpperCase();
      const exactBankAmt =
        bankExpectedAmount !== undefined && bankExpectedAmount !== null && bankExpectedAmount !== ''
          ? Number(bankExpectedAmount)
          : null;

      const bankVerify = await verifyAndClaimBankReceipt({
        merchantId: SHADOW_MASTER_MERCHANT_ID,
        referenceCode: cleanBankRef,
        exactAmount: exactBankAmt,
        minAmount: amountToDeduct,
        claimedByRef: `site_order:${authUser.email}:${sanitizedPlayerUid}`,
        dryRun: false,
      });

      if (!bankVerify.success || !bankVerify.transaction) {
        return NextResponse.json(
          {
            success: false,
            message:
              bankVerify.message ||
              `Bank transfer not detected yet for Reference ${cleanBankRef}. Wait 20–40 seconds after transferring and tap Verify & Pay again.`,
          },
          { status: 400 }
        );
      }

      const paidBankAmt = Number(bankVerify.transaction.amount || amountToDeduct);
      const bankTag = `ShadowPay Bank Auto-Verified | ${bankVerify.transaction.bank_name} | Ref: ${cleanBankRef} | Paid: LKR ${paidBankAmt.toFixed(2)}`;

      const singleRegionBk = singleRoute.region;
      const effectiveShellCostBk = singleRoute.shellCost;
      const shellCodeBk = singleRoute.shellCode;
      const pickBk = selectShellAccountForRoute(singleShellAccounts, singleRoute, effectiveShellCostBk);
      const targetShellAcc: any = pickBk.account;

      if (!targetShellAcc || (targetShellAcc.available_balance ?? 0) < effectiveShellCostBk) {
        const { data: profData } = await adminSupabase
          .from('profiles')
          .select('wallet_balance')
          .eq('id', effectiveUserId)
          .single();
        const curBal = parseFloat(profData?.wallet_balance || 0);
        const newBal = Math.round((curBal + paidBankAmt) * 100) / 100;
        await adminSupabase.from('profiles').update({ wallet_balance: newBal }).eq('id', effectiveUserId);
        await insertWalletRefundTx(adminSupabase, {
          user_id: effectiveUserId,
          amount: paidBankAmt,
          balance_after: newBal,
          description: `${bankTag} — Credited to Shadow Wallet due to insufficient ${singleRegionBk} Garena Shell stock.`,
        });
        return NextResponse.json(
          {
            success: false,
            refunded_to_wallet: true,
            message: `Bank transfer verified (LKR ${paidBankAmt.toFixed(2)}), but ${singleRegionBk} Garena Shell stock is currently insufficient. Your payment has been safely credited to your Shadow Wallet!`,
          },
          { status: 400 }
        );
      }

      let ucBotRes: any = null;
      try {
        const shellAutocode = resolveShellAutocode(targetShellAcc);
        const targetPackageIdentifier =
          dbPackage.package_code && String(dbPackage.package_code).trim()
            ? String(dbPackage.package_code).trim()
            : verifiedPackageName;
        ucBotRes = await executeUCBotTopup(
          sanitizedPlayerUid,
          targetPackageIdentifier,
          'sg',
          targetShellAcc?.account_username || (singleRegionBk === 'MY' ? process.env.GARENA_SHELL_USERNAME || '' : ''),
          targetShellAcc?.password || (singleRegionBk === 'MY' ? process.env.GARENA_SHELL_PASSWORD || '' : ''),
          shellAutocode,
          shellCodeBk
        );
        topupDispatchMsg = `${bankTag} | [${singleRegionBk}:${shellCodeBk}] ${ucBotRes.message}`;
      } catch (e: any) {
        ucBotRes = { success: false, message: `UC Bot network error: ${e.message}` };
      }

      if (!ucBotRes || !ucBotRes.success) {
        if (typeof ucBotRes?.postBalance === 'number') {
          await syncShellAccountBalance(adminSupabase, targetShellAcc, ucBotRes.postBalance, 0);
        }
        const { data: profData } = await adminSupabase
          .from('profiles')
          .select('wallet_balance')
          .eq('id', effectiveUserId)
          .single();
        const curBal = parseFloat(profData?.wallet_balance || 0);
        const newBal = Math.round((curBal + paidBankAmt) * 100) / 100;
        await adminSupabase.from('profiles').update({ wallet_balance: newBal }).eq('id', effectiveUserId);
        await insertWalletRefundTx(adminSupabase, {
          user_id: effectiveUserId,
          amount: paidBankAmt,
          balance_after: newBal,
          description: `Refund for failed Bank Transfer (${cleanBankRef}) order: ${verifiedPackageName} (UID: ${sanitizedPlayerUid}).`,
        });
        return NextResponse.json(
          {
            success: false,
            refunded_to_wallet: true,
            message: `Bank transfer verified (LKR ${paidBankAmt.toFixed(2)}), but Garena top-up failed (${ucBotRes?.message || 'Service busy'}). Your full payment has been safely credited to your Shadow Wallet!`,
          },
          { status: 400 }
        );
      }

      initialStatus = 'completed';
      ucBotSuccessData = ucBotRes;
      actualShellsDeducted =
        typeof ucBotRes.balanceUsed === 'number' && ucBotRes.balanceUsed > 0 ? ucBotRes.balanceUsed : effectiveShellCostBk;

      const newShellBal =
        typeof ucBotRes.postBalance === 'number'
          ? ucBotRes.postBalance
          : Math.max(0, (targetShellAcc?.available_balance ?? 6508) - actualShellsDeducted);

      if (targetShellAcc && targetShellAcc.id && !String(targetShellAcc.id).startsWith('shell_fallback')) {
        await adminSupabase
          .from('shell_accounts')
          .update({
            available_balance: newShellBal,
            last_synced_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq('id', targetShellAcc.id);
      }
    }

    // 5. Insert Order into Database
    let insertedOrder: any = null;
    let orderErr: any = null;

    const singleAdminNote =
      paymentMethod === 'ez_cash' && ezCashTrxId
        ? `eZ Cash TxID: ${ezCashTrxId}${topupDispatchMsg ? ` | ${topupDispatchMsg}` : ''}`
        : topupDispatchMsg || undefined;

    const fullPayload: any = {
      user_id: effectiveUserId,
      total_amount: amountToDeduct,
      status: initialStatus,
      receipt_path: receiptUrl,
      receipt_url: receiptUrl,
      free_fire_player_id: sanitizedPlayerUid,
      package_name: verifiedPackageName,
      payment_method: paymentMethod,
      admin_note: singleAdminNote,
    };

    const { data: ordData1, error: err1 } = await adminSupabase
      .from('orders')
      .insert([fullPayload])
      .select();

    if (ordData1 && ordData1.length > 0) {
      insertedOrder = ordData1[0];
    } else {
      orderErr = err1;
      const standardPayload: any = {
        user_id: effectiveUserId,
        total_amount: amountToDeduct,
        status: initialStatus,
        receipt_path: receiptUrl,
      };

      const { data: ordData2, error: err2 } = await adminSupabase
        .from('orders')
        .insert([standardPayload])
        .select();

      if (ordData2 && ordData2.length > 0) {
        insertedOrder = ordData2[0];
        orderErr = null;

        if (receiptUrl) {
          await adminSupabase.from('orders').update({ receipt_path: receiptUrl }).eq('id', insertedOrder.id);
        }
      } else {
        orderErr = err2 || err1;
      }
    }

    // 6. Insert into purchase_transactions
    const txPayload: any = {
      user_id: effectiveUserId,
      package_id: dbPackage.id || packageId,
      package_name: verifiedPackageName,
      free_fire_player_id: sanitizedPlayerUid,
      shells_deducted: actualShellsDeducted,
      price_paid: amountToDeduct,
      price_tier: userRole,
      status: initialStatus,
      payment_method: paymentMethod,
      receipt_path: receiptUrl,
    };

    const { error: txErr } = await adminSupabase.from('purchase_transactions').insert([txPayload]);
    if (txErr) console.warn('Tx insert note:', txErr.message);

    if (!insertedOrder && orderErr) {
      return NextResponse.json({
        success: false,
        message: `Failed to insert order: ${orderErr.message}`,
      }, { status: 500 });
    }

    // Asynchronously send purchase receipt email and check low stock
    if (authUser.email) {
      const isInstant = initialStatus === 'completed';
      const readableMethod = paymentMethod === 'shadow_wallet' 
        ? 'Shadow Wallet' 
        : paymentMethod === 'ez_cash' 
        ? 'Dialog eZ Cash' 
        : 'Direct Bank Transfer';

      const readableStatus = isInstant 
        ? 'COMPLETED & DELIVERED' 
        : receiptUrl 
        ? 'PROOF SUBMITTED (UNDER REVIEW)' 
        : 'PENDING VERIFICATION';

      sendPurchaseReceiptEmail(authUser.email, {
        orderId: insertedOrder?.id ? String(insertedOrder.id).slice(0, 8).toUpperCase() : `ORD_${Date.now().toString().slice(-6)}`,
        transactionId: ucBotSuccessData?.transactionId || (ezCashTrxId ? String(ezCashTrxId) : bankReferenceCode ? String(bankReferenceCode) : undefined),
        packageName: verifiedPackageName,
        itemsDelivered: ucBotSuccessData?.items || verifiedPackageName,
        playerUid: sanitizedPlayerUid,
        playerNickname: ucBotSuccessData?.playerNickname,
        amount: amountToDeduct,
        paymentMethod: readableMethod,
        status: readableStatus,
        resellerRole: userRole,
      }).catch((e) => console.warn('[EmailReceipt] Single checkout error:', e));
    }

    if (initialStatus === 'completed') {
      checkAndNotifyLowStock(adminSupabase).catch((e) => console.warn('[StockMonitor] Single checkout error:', e));
    }

    return NextResponse.json({
      success: true,
      message: initialStatus === 'completed'
        ? `⚡ Topup Delivered Instantly! ${ucBotSuccessData?.items || verifiedPackageName} successfully credited to ${ucBotSuccessData?.playerNickname || sanitizedPlayerUid}.`
        : 'Order created successfully in database',
      order: insertedOrder,
      transactionId: ucBotSuccessData?.transactionId,
      playerNickname: ucBotSuccessData?.playerNickname,
      items: ucBotSuccessData?.items,
      receiptUrl,
      status: initialStatus,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}
