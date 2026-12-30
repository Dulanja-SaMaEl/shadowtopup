import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/authGuard';
import { verifyEZCashTransaction } from '@/lib/ezcashService';
import { SHADOW_MASTER_MERCHANT_ID } from '@/lib/ezcashPartnerStore';
import { verifyAndClaimBankReceipt } from '@/lib/shadowPayStore';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';
import { findLikeOrderByTxId } from '@/lib/ffLikesStore';
import { findAccountOrderByTxId, sanitizeSafeUrl } from '@/lib/accountsStore';
import { isValidClanId } from '@/lib/ffGloryService';
import {
  createGloryOrderRecord,
  executeGloryOrderLaunch,
  findGloryOrderByTxId,
  getFFGloryConfig,
  getGloryAdminSupabase,
  getGloryPackagePrice,
  refundGloryOrderToWallet,
  updateGloryOrderRecord,
} from '@/lib/ffGloryStore';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser();
    if (!authUser) {
      return NextResponse.json(
        { success: false, message: 'Please log in to place a Guild Glory order.' },
        { status: 401 }
      );
    }

    const ip = getClientIp(request.headers);
    const rl = checkRateLimit(`glory_order:${authUser.id}:${ip}`, 10, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, message: `Too many requests. Please retry in ${rl.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const config = await getFFGloryConfig();
    if (!config.customerEnabled && authUser.role !== 'admin') {
      return NextResponse.json(
        { success: false, message: 'Free Fire Guild Glory Boost is currently Coming Soon.' },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const packageKey = String(body.packageKey || '').trim();
    const clanId = String(body.clanId || '').trim();
    const region = String(body.region || '').trim().toLowerCase();
    const paymentMethod = String(body.paymentMethod || 'shadow_wallet').trim();
    const ezCashTrxId = String(body.ezCashTrxId || '').trim();
    const receiptUrl = sanitizeSafeUrl(body.receiptUrl);
    const disclaimerAccepted = Boolean(body.disclaimerAccepted);

    if (!disclaimerAccepted) {
      return NextResponse.json(
        { success: false, message: 'Please accept the third-party service disclaimer before continuing.' },
        { status: 400 }
      );
    }

    if (!isValidClanId(clanId)) {
      return NextResponse.json(
        { success: false, message: 'Please enter a valid Free Fire Guild / Clan ID (5–15 digits).' },
        { status: 400 }
      );
    }

    const regionCfg = config.regions.find((r) => r.code.toLowerCase() === region && r.enabled);
    if (!regionCfg) {
      return NextResponse.json(
        { success: false, message: 'Selected region is currently unavailable.' },
        { status: 400 }
      );
    }

    const pkg = config.packages.find((p) => p.key === packageKey && p.isActive);
    if (!pkg) {
      return NextResponse.json(
        { success: false, message: 'Selected Guild Glory package is invalid or unavailable.' },
        { status: 400 }
      );
    }

    if (!['shadow_wallet', 'ez_cash', 'bank_transfer'].includes(paymentMethod)) {
      return NextResponse.json(
        { success: false, message: 'Unsupported payment method for this endpoint.' },
        { status: 400 }
      );
    }

    if (paymentMethod === 'shadow_wallet' && !config.paymentMethods.shadow_wallet) {
      return NextResponse.json({ success: false, message: 'Shadow Wallet is disabled for Glory orders.' }, { status: 403 });
    }
    if (paymentMethod === 'ez_cash' && !config.paymentMethods.ez_cash) {
      return NextResponse.json({ success: false, message: 'eZ Cash is disabled for Glory orders.' }, { status: 403 });
    }
    if (paymentMethod === 'bank_transfer' && !config.paymentMethods.bank_transfer) {
      return NextResponse.json({ success: false, message: 'Bank Transfer is disabled for Glory orders.' }, { status: 403 });
    }

    const unitPrice = getGloryPackagePrice(pkg, authUser.role);
    const adminSupabase = getGloryAdminSupabase();
    if (!adminSupabase) {
      return NextResponse.json({ success: false, message: 'Server database unavailable.' }, { status: 500 });
    }

    const customerName = authUser.profile?.name || authUser.email.split('@')[0];

    // -------------------------------------------------------------------------
    // 1. SHADOW WALLET
    // -------------------------------------------------------------------------
    if (paymentMethod === 'shadow_wallet') {
      const { data: userProfile, error: profErr } = await adminSupabase
        .from('profiles')
        .select('wallet_balance')
        .eq('id', authUser.id)
        .single();
      if (profErr || !userProfile) {
        return NextResponse.json({ success: false, message: 'User profile not found.' }, { status: 400 });
      }

      const currentWalletBalance = parseFloat(String(userProfile.wallet_balance || 0));
      if (currentWalletBalance < unitPrice) {
        return NextResponse.json(
          {
            success: false,
            message: `Insufficient Shadow Wallet balance. Required: LKR ${unitPrice.toLocaleString()}, Available: LKR ${currentWalletBalance.toLocaleString()}.`,
          },
          { status: 400 }
        );
      }

      const newWalletBalance = Math.round((currentWalletBalance - unitPrice) * 100) / 100;
      const nowIso = new Date().toISOString();

      const { data: updatedRows, error: updateErr } = await adminSupabase
        .from('profiles')
        .update({ wallet_balance: newWalletBalance, updated_at: nowIso })
        .eq('id', authUser.id)
        .eq('wallet_balance', currentWalletBalance)
        .gte('wallet_balance', unitPrice)
        .select('wallet_balance');

      if (updateErr || !updatedRows || updatedRows.length === 0) {
        return NextResponse.json(
          { success: false, message: 'Concurrent wallet update detected. Please retry.' },
          { status: 400 }
        );
      }

      await adminSupabase.from('wallet_transactions').insert([
        {
          user_id: authUser.id,
          type: 'PACKAGE_PURCHASE',
          amount: -unitPrice,
          balance_after: newWalletBalance,
          description: `FF Guild Glory: ${pkg.name} -> Guild ${clanId} (${regionCfg.code.toUpperCase()})`,
          created_at: nowIso,
        },
      ]);

      const order = await createGloryOrderRecord({
        user_id: authUser.id,
        customer_name: customerName,
        customer_email: authUser.email,
        clan_id: clanId,
        region: regionCfg.code,
        package_key: pkg.key,
        package_name: pkg.name,
        credit_tier: regionCfg.tier || pkg.creditTier,
        target_glory: pkg.targetGlory,
        start_glory: 0,
        current_glory: 0,
        ffglory_group_id: null,
        bot_count: 0,
        uptime: null,
        amount_lkr: unitPrice,
        subtotal_lkr: unitPrice,
        gateway_fee_lkr: 0,
        provider_cost_usd: 0,
        payment_method: 'shadow_wallet',
        payment_tx_id: null,
        receipt_url: null,
        status: 'pending',
        auto_stop_enabled: pkg.targetGlory > 0,
        last_polled_at: null,
        admin_note: `Paid LKR ${unitPrice} via Shadow Wallet`,
        error_message: null,
        provider_response: null,
        completed_at: null,
      });

      const { order: finalOrder, launch } = await executeGloryOrderLaunch(order, config);
      if (!launch.launched) {
        const refRes = await refundGloryOrderToWallet(
          authUser.id,
          unitPrice,
          `Auto-Refund: FF Glory group launch failed (${pkg.name}, Guild ${clanId}) — ${launch.message}`
        );
        const refundedOrder = await updateGloryOrderRecord(finalOrder.id, {
          status: 'refunded',
          admin_note: `Auto-refunded LKR ${unitPrice} to Shadow Wallet | ${launch.message}`,
        });
        return NextResponse.json(
          {
            success: false,
            refunded: true,
            newWalletBalance: refRes.newBalance,
            message: `${launch.message} — Full amount (LKR ${unitPrice.toLocaleString()}) has been refunded to your Shadow Wallet.`,
            order: refundedOrder || finalOrder,
          },
          { status: 400 }
        );
      }

      return NextResponse.json({
        success: true,
        newWalletBalance,
        message: launch.message,
        order: finalOrder,
      });
    }

    // -------------------------------------------------------------------------
    // 2. DIALOG EZ CASH
    // -------------------------------------------------------------------------
    if (paymentMethod === 'ez_cash') {
      if (!ezCashTrxId || !/^[A-Za-z0-9._-]{4,64}$/.test(ezCashTrxId)) {
        return NextResponse.json(
          { success: false, message: 'Please enter a valid Dialog eZ Cash Transaction ID (RN).' },
          { status: 400 }
        );
      }

      const [existingDiamondOrders, existingWalletTx, existingGloryOrder, existingLikeOrder, existingAccountOrder] =
        await Promise.all([
          adminSupabase.from('orders').select('id').ilike('admin_note', `%${ezCashTrxId}%`).limit(1),
          adminSupabase.from('wallet_transactions').select('id').ilike('description', `%${ezCashTrxId}%`).limit(1),
          findGloryOrderByTxId(ezCashTrxId),
          findLikeOrderByTxId(ezCashTrxId),
          findAccountOrderByTxId(ezCashTrxId),
        ]);

      let existingEzTx: any[] | null = null;
      try {
        const { data } = await adminSupabase
          .from('ezcash_transactions')
          .select('id')
          .eq('trx_id', ezCashTrxId)
          .limit(1);
        existingEzTx = data;
      } catch {}

      if (
        (existingDiamondOrders.data && existingDiamondOrders.data.length > 0) ||
        (existingWalletTx.data && existingWalletTx.data.length > 0) ||
        (existingEzTx && existingEzTx.length > 0) ||
        Boolean(existingGloryOrder) ||
        Boolean(existingLikeOrder) ||
        Boolean(existingAccountOrder)
      ) {
        return NextResponse.json(
          { success: false, message: 'This eZ Cash Transaction ID has already been claimed.' },
          { status: 400 }
        );
      }

      const verifyRes = await verifyEZCashTransaction(ezCashTrxId);
      if (!verifyRes.success || !verifyRes.transaction) {
        return NextResponse.json(
          { success: false, message: verifyRes.message || 'eZ Cash verification failed.' },
          { status: 400 }
        );
      }

      const paidAmount = parseFloat(String(verifyRes.transaction.amount || 0));
      if (paidAmount < unitPrice) {
        return NextResponse.json(
          {
            success: false,
            message: `Underpayment: Required LKR ${unitPrice.toLocaleString()}, received LKR ${paidAmount.toLocaleString()}.`,
          },
          { status: 400 }
        );
      }

      try {
        await adminSupabase.from('ezcash_transactions').insert([
          {
            trx_id: ezCashTrxId,
            user_id: authUser.id,
            amount: paidAmount,
            sender: verifyRes.transaction.sender || null,
            provider: verifyRes.transaction.provider || 'eZ Cash',
            purpose: 'glory_order',
            created_at: new Date().toISOString(),
          },
        ]);
      } catch {}

      const order = await createGloryOrderRecord({
        user_id: authUser.id,
        customer_name: customerName,
        customer_email: authUser.email,
        clan_id: clanId,
        region: regionCfg.code,
        package_key: pkg.key,
        package_name: pkg.name,
        credit_tier: regionCfg.tier || pkg.creditTier,
        target_glory: pkg.targetGlory,
        start_glory: 0,
        current_glory: 0,
        ffglory_group_id: null,
        bot_count: 0,
        uptime: null,
        amount_lkr: unitPrice,
        subtotal_lkr: unitPrice,
        gateway_fee_lkr: 0,
        provider_cost_usd: 0,
        payment_method: 'ez_cash',
        payment_tx_id: ezCashTrxId,
        receipt_url: null,
        status: 'pending',
        auto_stop_enabled: pkg.targetGlory > 0,
        last_polled_at: null,
        admin_note: `Verified eZ Cash RN: ${ezCashTrxId} (Paid LKR ${paidAmount})`,
        error_message: null,
        provider_response: null,
        completed_at: null,
      });

      const { order: finalOrder, launch } = await executeGloryOrderLaunch(order, config);
      if (!launch.launched) {
        const refRes = await refundGloryOrderToWallet(
          authUser.id,
          paidAmount,
          `eZ Cash Auto-Credit (RN: ${ezCashTrxId}): FF Glory launch failed (${pkg.name}, Guild ${clanId})`
        );
        const refundedOrder = await updateGloryOrderRecord(finalOrder.id, {
          status: 'refunded',
          admin_note: `eZ Cash RN ${ezCashTrxId} credited LKR ${paidAmount} to Shadow Wallet after launch failure | ${launch.message}`,
        });
        return NextResponse.json(
          {
            success: false,
            refunded: true,
            newWalletBalance: refRes.newBalance,
            message: `eZ Cash verified, but Glory launch failed (${launch.message}). LKR ${paidAmount.toLocaleString()} credited to your Shadow Wallet.`,
            order: refundedOrder || finalOrder,
          },
          { status: 400 }
        );
      }

      return NextResponse.json({
        success: true,
        message: launch.message,
        order: finalOrder,
      });
    }

    // -------------------------------------------------------------------------
    // 3. BANK TRANSFER (ShadowPay LK Auto-Verify OR Legacy Receipt Slip)
    // -------------------------------------------------------------------------
    const bankReferenceCode = String(body.bankReferenceCode || '').trim().toUpperCase();
    const bankExpectedAmount =
      body.bankExpectedAmount !== undefined && body.bankExpectedAmount !== null && body.bankExpectedAmount !== ''
        ? Number(body.bankExpectedAmount)
        : null;

    if (bankReferenceCode) {
      const bankVerify = await verifyAndClaimBankReceipt({
        merchantId: SHADOW_MASTER_MERCHANT_ID,
        referenceCode: bankReferenceCode,
        exactAmount: bankExpectedAmount,
        minAmount: unitPrice,
        claimedByRef: `ff_glory:${authUser.email}:${clanId}`,
        dryRun: false,
      });

      if (!bankVerify.success || !bankVerify.transaction) {
        return NextResponse.json(
          {
            success: false,
            message:
              bankVerify.message ||
              `Bank transfer not detected yet for Reference ${bankReferenceCode}. Wait 20–40 seconds after transferring and retry.`,
          },
          { status: 400 }
        );
      }

      const paidAmount = Number(bankVerify.transaction.amount || unitPrice);
      const order = await createGloryOrderRecord({
        user_id: authUser.id,
        customer_name: customerName,
        customer_email: authUser.email,
        clan_id: clanId,
        region: regionCfg.code,
        package_key: pkg.key,
        package_name: pkg.name,
        credit_tier: regionCfg.tier || pkg.creditTier,
        target_glory: pkg.targetGlory,
        start_glory: 0,
        current_glory: 0,
        ffglory_group_id: null,
        bot_count: 0,
        uptime: null,
        amount_lkr: unitPrice,
        subtotal_lkr: unitPrice,
        gateway_fee_lkr: 0,
        provider_cost_usd: 0,
        payment_method: 'bank_transfer',
        payment_tx_id: bankReferenceCode,
        receipt_url: null,
        status: 'pending',
        auto_stop_enabled: pkg.targetGlory > 0,
        last_polled_at: null,
        admin_note: `ShadowPay Bank Auto-Verified (${bankVerify.transaction.bank_name} | Ref: ${bankReferenceCode} | Paid LKR ${paidAmount.toFixed(2)})`,
        error_message: null,
        provider_response: null,
        completed_at: null,
      });

      const { order: finalOrder, launch } = await executeGloryOrderLaunch(order, config);
      if (!launch.launched) {
        const refRes = await refundGloryOrderToWallet(
          authUser.id,
          paidAmount,
          `Auto-Refund: FF Glory launch failed after Bank Transfer (${bankReferenceCode}) — ${launch.message}`
        );
        const refundedOrder = await updateGloryOrderRecord(finalOrder.id, {
          status: 'refunded',
          admin_note: `Bank Ref ${bankReferenceCode} refunded to Shadow Wallet (LKR ${paidAmount}) | ${launch.message}`,
        });
        return NextResponse.json(
          {
            success: false,
            refunded: true,
            newWalletBalance: refRes.newBalance,
            message: `Bank transfer verified, but Glory launch failed (${launch.message}). LKR ${paidAmount.toFixed(2)} credited to your Shadow Wallet.`,
            order: refundedOrder || finalOrder,
          },
          { status: 400 }
        );
      }

      return NextResponse.json({
        success: true,
        message: `⚡ Bank Transfer Verified (${bankReferenceCode})! ${launch.message}`,
        order: finalOrder,
      });
    }

    if (!receiptUrl) {
      return NextResponse.json(
        { success: false, message: 'Bank Reference Code is required for automated verification.' },
        { status: 400 }
      );
    }

    const bankOrder = await createGloryOrderRecord({
      user_id: authUser.id,
      customer_name: customerName,
      customer_email: authUser.email,
      clan_id: clanId,
      region: regionCfg.code,
      package_key: pkg.key,
      package_name: pkg.name,
      credit_tier: regionCfg.tier || pkg.creditTier,
      target_glory: pkg.targetGlory,
      start_glory: 0,
      current_glory: 0,
      ffglory_group_id: null,
      bot_count: 0,
      uptime: null,
      amount_lkr: unitPrice,
      subtotal_lkr: unitPrice,
      gateway_fee_lkr: 0,
      provider_cost_usd: 0,
      payment_method: 'bank_transfer',
      payment_tx_id: null,
      receipt_url: receiptUrl,
      status: 'proof_submitted',
      auto_stop_enabled: pkg.targetGlory > 0,
      last_polled_at: null,
      admin_note: 'Bank transfer slip uploaded — awaiting Admin approval & bot launch',
      error_message: null,
      provider_response: null,
      completed_at: null,
    });

    return NextResponse.json({
      success: true,
      message: 'Bank receipt submitted! Once Admin verifies payment, your Guild Glory bot group will launch automatically.',
      order: bankOrder,
    });
  } catch (err: any) {
    console.error('[FFGlory Create Order Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to place Guild Glory order.' },
      { status: 500 }
    );
  }
}
