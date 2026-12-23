import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { getAuthenticatedUser } from '@/lib/authGuard';
import { createDialogPayTransaction } from '@/lib/dialogPayService';
import { OFFICIAL_GARENA_PACKAGES } from '@/lib/garenaPackages';
import { getRestockAlert } from '@/lib/restockAlertService';
import {
  isWeeklyLitePackage,
  isWeeklyLiteUnderMaintenance,
  loadEnrichedShellAccounts,
  readPackageShellRoutingMap,
  resolvePackageRouting,
  selectShellAccountForRoute,
  ShellRegion,
  WEEKLY_LITE_MAINTENANCE_MESSAGE,
} from '@/lib/shellRouting';

export async function POST(request: NextRequest) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

    if (!supabaseUrl || !supabaseServiceKey) {
      return NextResponse.json({ success: false, message: 'Server configuration error' }, { status: 500 });
    }

    // 1. Authenticate user
    const authUser = await getAuthenticatedUser();
    if (!authUser) {
      return NextResponse.json(
        { success: false, message: 'Authentication required. Please log in to complete your payment.' },
        { status: 401 }
      );
    }

    // Check restock alert
    const restockAlert = await getRestockAlert();
    if (restockAlert?.enabled) {
      return NextResponse.json(
        {
          success: false,
          message: restockAlert.message || 'Free Fire top-up is currently restocking! Checkout is paused.',
        },
        { status: 400 }
      );
    }

    const body = await request.json();
    const {
      packageId,
      packageName,
      playerUid,
      playerNickname,
      items, // array if checking out from Shopping Cart
    } = body;

    const adminSupabase = createAdminClient(supabaseUrl, supabaseServiceKey);

    const userRole = (authUser.role || 'normal').toLowerCase();
    const normalizedRole = userRole === 'gold' || userRole === 'admin' ? 'gold' : (userRole === 'silver' ? 'silver' : 'normal');

    // Fetch active packages strictly from database (never allow deleted/fallback packages)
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

    const GATEWAY_FEE_PERCENT = 0.0275; // 2.75% gateway processing fee
    let subtotalAmount = 0;
    let orderDescription = '';
    let targetUid = '';
    let targetNickname = playerNickname || '';
    let orderCartDetails: any[] = [];

    // CASE A: Batch Shopping Cart Checkout
    if (items && Array.isArray(items) && items.length > 0) {
      for (const it of items) {
        const uid = String(it.playerUid || '').replace(/[^a-zA-Z0-9_-]/g, '').trim();
        if (!uid || uid.length < 5) {
          return NextResponse.json(
            { success: false, message: `A valid Free Fire Player UID is required for all cart items.` },
            { status: 400 }
          );
        }

        let dbPkg = catalog.find((p: any) => p.id === it.packageId) ||
          catalog.find((p: any) => p.package_name.toLowerCase() === (it.packageName || '').toLowerCase());

        if (!dbPkg || dbPkg.is_active === false) {
          return NextResponse.json(
            { success: false, message: `Package "${it.packageName || it.packageId}" is no longer available. Please refresh the page.` },
            { status: 400 }
          );
        }

        let unitPrice: number;
        if (normalizedRole === 'gold') {
          unitPrice = Number(dbPkg.gold_price || dbPkg.silver_price || dbPkg.normal_price || dbPkg.price);
        } else if (normalizedRole === 'silver') {
          unitPrice = Number(dbPkg.silver_price || dbPkg.normal_price || dbPkg.price);
        } else {
          unitPrice = Number(dbPkg.normal_price || dbPkg.price);
        }

        const qty = Math.max(1, Number(it.quantity) || 1);
        subtotalAmount += unitPrice * qty;

        orderCartDetails.push({
          packageId: dbPkg.id,
          packageName: dbPkg.package_name,
          playerUid: uid,
          quantity: qty,
          unitPrice,
          shellCost: Number(dbPkg.shell_cost) || 50,
        });
      }

      targetUid = orderCartDetails[0].playerUid;
      orderDescription = orderCartDetails.length === 1
        ? orderCartDetails[0].packageName
        : `${orderCartDetails[0].packageName} (+${orderCartDetails.length - 1} more)`;
    } else {
      // CASE B: Single Package Direct Recharge
      const sanitizedUid = String(playerUid || '').replace(/[^a-zA-Z0-9_-]/g, '').trim();
      if (!sanitizedUid || sanitizedUid.length < 5) {
        return NextResponse.json(
          { success: false, message: 'Valid Player UID (min 5 digits) is required.' },
          { status: 400 }
        );
      }

      let dbPkg = catalog.find((p: any) => p.id === packageId) ||
        catalog.find((p: any) => p.package_name.toLowerCase() === (packageName || '').toLowerCase());

      if (!dbPkg || dbPkg.is_active === false) {
        return NextResponse.json({ success: false, message: 'Selected package is no longer available. Please refresh the page.' }, { status: 400 });
      }

      let unitPrice: number;
      if (normalizedRole === 'gold') {
        unitPrice = Number(dbPkg.gold_price || dbPkg.silver_price || dbPkg.normal_price || dbPkg.price);
      } else if (normalizedRole === 'silver') {
        unitPrice = Number(dbPkg.silver_price || dbPkg.normal_price || dbPkg.price);
      } else {
        unitPrice = Number(dbPkg.normal_price || dbPkg.price);
      }

      subtotalAmount = unitPrice;
      targetUid = sanitizedUid;
      orderDescription = dbPkg.package_name;
      orderCartDetails.push({
        packageId: dbPkg.id,
        packageName: dbPkg.package_name,
        playerUid: sanitizedUid,
        quantity: 1,
        unitPrice,
        shellCost: Number(dbPkg.shell_cost) || 50,
      });
    }

    if (subtotalAmount <= 0) {
      return NextResponse.json({ success: false, message: 'Invalid order amount.' }, { status: 400 });
    }

    // Pre-checkout multi-region Shell Stock Guard (honors Admin per-package routing overrides)
    const [enrichedAccounts, pkgRoutingMap] = await Promise.all([
      loadEnrichedShellAccounts(adminSupabase),
      readPackageShellRoutingMap(adminSupabase),
    ]);
    if (
      isWeeklyLiteUnderMaintenance(enrichedAccounts, pkgRoutingMap) &&
      orderCartDetails.some((item) => isWeeklyLitePackage(item.packageName))
    ) {
      return NextResponse.json(
        { success: false, message: WEEKLY_LITE_MAINTENANCE_MESSAGE },
        { status: 400 }
      );
    }
    if (enrichedAccounts.length > 0) {
      const reqByRegion: Record<ShellRegion, { shells: number; pinnedAccountId: string | null }> = {
        MY: { shells: 0, pinnedAccountId: null },
        SG: { shells: 0, pinnedAccountId: null },
      };
      for (const item of orderCartDetails) {
        const route = resolvePackageRouting({
          packageId: item.packageId,
          packageName: item.packageName,
          dbShellCost: Number(item.shellCost) || 50,
          accounts: enrichedAccounts,
          routingMap: pkgRoutingMap,
        });
        item.shellCost = route.shellCost;
        item.shellRegion = route.region;
        reqByRegion[route.region].shells += route.shellCost * (Number(item.quantity) || 1);
        if (route.pinnedAccountId && !reqByRegion[route.region].pinnedAccountId) {
          reqByRegion[route.region].pinnedAccountId = route.pinnedAccountId;
        }
      }
      for (const reg of ['SG', 'MY'] as ShellRegion[]) {
        if (reqByRegion[reg].shells > 0) {
          const check = selectShellAccountForRoute(
            enrichedAccounts,
            {
              region: reg,
              shellCode: reg === 'SG' ? 'lksgshell' : 'lkshell',
              shellCost: reqByRegion[reg].shells,
              pinnedAccountId: reqByRegion[reg].pinnedAccountId,
              isCustomRule: Boolean(reqByRegion[reg].pinnedAccountId),
            },
            reqByRegion[reg].shells
          );
          if (!check.sufficient) {
            return NextResponse.json(
              {
                success: false,
                message: `Topup temporarily unavailable: Insufficient ${reg} Garena Shell stock (${reqByRegion[reg].shells} ${reg} Shells required, ${check.account?.available_balance ?? 0} available). Please try again shortly.`,
              },
              { status: 400 }
            );
          }
        }
      }
    }

    // Apply 2.75% gateway processing fee
    const gatewayFee = Math.round(subtotalAmount * GATEWAY_FEE_PERCENT * 100) / 100;
    const finalAmount = Math.round((subtotalAmount + gatewayFee) * 100) / 100;

    // 2. Create a pending order in the database with schema-resilient columns
    let newOrder: any = null;
    let orderErr: any = null;

    const primaryPayload: any = {
      user_id: authUser.id,
      total_amount: finalAmount,
      status: 'pending',
      package_name: orderDescription,
      free_fire_player_id: targetUid,
      payment_method: 'dialog_pay',
      admin_note: `Dialog Pay initiated | Subtotal: LKR ${subtotalAmount.toFixed(2)} + Gateway Fee (2.75%): LKR ${gatewayFee.toFixed(2)} = Total: LKR ${finalAmount.toFixed(2)} | Player: ${targetUid}${targetNickname ? ` (${targetNickname})` : ''} | Cart: ${JSON.stringify(orderCartDetails)}`,
    };

    // Attempt 1: Standard shadowtopup schema (free_fire_player_id, package_name)
    const { data: ord1, error: err1 } = await adminSupabase
      .from('orders')
      .insert([primaryPayload])
      .select()
      .single();

    if (!err1 && ord1) {
      newOrder = ord1;
    } else {
      console.warn('[DialogPay] Primary order insert failed, trying schema variants:', err1?.message);
      // Attempt 2: Schema with player_uid
      const fallbackPayload: any = {
        user_id: authUser.id,
        total_amount: finalAmount,
        status: 'pending',
        package_name: orderDescription,
        player_uid: targetUid,
        payment_method: 'dialog_pay',
        admin_note: `Dialog Pay initiated | Subtotal: LKR ${subtotalAmount.toFixed(2)} + Gateway Fee (2.75%): LKR ${gatewayFee.toFixed(2)} = Total: LKR ${finalAmount.toFixed(2)} | Player: ${targetUid} | Cart: ${JSON.stringify(orderCartDetails)}`,
      };

      const { data: ord2, error: err2 } = await adminSupabase
        .from('orders')
        .insert([fallbackPayload])
        .select()
        .single();

      if (!err2 && ord2) {
        newOrder = ord2;
      } else {
        // Attempt 3: Universal minimal core schema with UID
        const minimalPayload: any = {
          user_id: authUser.id,
          total_amount: finalAmount,
          status: 'pending',
          package_name: orderDescription,
          free_fire_player_id: targetUid,
          payment_method: 'dialog_pay',
          admin_note: `Dialog Pay initiated | Subtotal: LKR ${subtotalAmount.toFixed(2)} + Gateway Fee (2.75%): LKR ${gatewayFee.toFixed(2)} = Total: LKR ${finalAmount.toFixed(2)} | Player: ${targetUid} | Cart: ${JSON.stringify(orderCartDetails)}`,
        };

        const { data: ord3, error: err3 } = await adminSupabase
          .from('orders')
          .insert([minimalPayload])
          .select()
          .single();

        if (!err3 && ord3) {
          newOrder = ord3;
        } else {
          orderErr = err3 || err2 || err1;
          console.error('[DialogPay] All order insert attempts failed:', orderErr);
        }
      }
    }

    if (!newOrder) {
      return NextResponse.json({
        success: false,
        message: orderErr?.message ? `Database order record error: ${orderErr.message}` : 'Failed to record pending order.',
      }, { status: 500 });
    }

    // 3. Initiate payment with Genie Business Connect API
    // Format customerReference to prominently include Player UID on merchant notifications
    const shortOrderId = String(newOrder.id).slice(0, 8);
    const allUids = Array.from(new Set(orderCartDetails.map((it: any) => it.playerUid).filter(Boolean)));
    const uidLabel = allUids.length === 1
      ? allUids[0]
      : allUids.length > 1
        ? `${allUids[0]}+${allUids.length - 1}`
        : targetUid;

    const customerRef = uidLabel
      ? `player ID ${uidLabel} (${shortOrderId})`
      : `(${shortOrderId})`;

    const paymentRes = await createDialogPayTransaction({
      amountLkr: finalAmount,
      orderId: newOrder.id,
      customerReference: customerRef,
    });

    if (!paymentRes.success || !paymentRes.data?.url) {
      // Mark order as rejected in database (respecting orders_status_check constraint)
      await adminSupabase.from('orders').update({
        status: 'rejected',
        admin_note: `Dialog Pay initiation failed: ${paymentRes.error}`,
      }).eq('id', newOrder.id);

      return NextResponse.json(
        { success: false, message: paymentRes.error || 'Failed to generate Dialog Pay checkout session.' },
        { status: 500 }
      );
    }

    // 4. Update order with Genie Business transaction ID / note
    const updatePayload: any = {
      admin_note: `Dialog Pay TxID: ${paymentRes.data.id} | Subtotal: LKR ${subtotalAmount.toFixed(2)} + Fee (2.75%): LKR ${gatewayFee.toFixed(2)} = Total: LKR ${finalAmount.toFixed(2)} | Portal URL: ${paymentRes.data.url} | Cart: ${JSON.stringify(orderCartDetails)}`,
      updated_at: new Date().toISOString(),
    };

    const { error: updateErr } = await adminSupabase
      .from('orders')
      .update(updatePayload)
      .eq('id', newOrder.id);

    if (updateErr) {
      console.warn('[DialogPay] Could not update order note with transaction ID:', updateErr.message);
    }

    return NextResponse.json({
      success: true,
      orderId: newOrder.id,
      transactionId: paymentRes.data.id,
      paymentUrl: paymentRes.data.url,
      shortUrl: paymentRes.data.shortUrl,
      subtotal: subtotalAmount,
      gatewayFee: gatewayFee,
      amount: finalAmount,
    });
  } catch (err: any) {
    console.error('[DialogPay Create Error]:', err);
    return NextResponse.json({ success: false, message: err?.message || 'Internal server error' }, { status: 500 });
  }
}
