import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/authGuard';
import { checkLikeUid, getLikesAccountStatus, isValidLikeUid } from '@/lib/ffLikesService';
import { verifyEZCashTransaction } from '@/lib/ezcashService';
import { SHADOW_MASTER_MERCHANT_ID } from '@/lib/ezcashPartnerStore';
import { verifyAndClaimBankReceipt } from '@/lib/shadowPayStore';
import {
  createLikeOrderRecord,
  executeLikeOrderDelivery,
  findLikeOrderByTxId,
  getAdminSupabase,
  getEstimatedProviderCostUsd,
  getFFLikesConfig,
  getLikePackagePrice,
  refundLikeOrderToWallet,
  updateLikeOrderRecord,
} from '@/lib/ffLikesStore';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser();
    if (!authUser) {
      return NextResponse.json(
        { success: false, message: 'Authentication required. Please log in to continue.' },
        { status: 401 }
      );
    }

    const config = await getFFLikesConfig();
    if (!config.customerEnabled && authUser.role !== 'admin') {
      return NextResponse.json(
        { success: false, message: 'Free Fire Profile Likes is currently Coming Soon.' },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const packageKey = String(body.packageKey || '').trim();
    const playerUid = String(body.playerUid || '').trim();
    const paymentMethod = String(body.paymentMethod || 'shadow_wallet').trim();
    const ezCashTrxId = String(body.ezCashTrxId || '').trim();
    const receiptUrl = body.receiptUrl ? String(body.receiptUrl).trim() : null;

    if (!['shadow_wallet', 'ez_cash', 'bank_transfer'].includes(paymentMethod)) {
      return NextResponse.json(
        { success: false, message: 'Unsupported payment method for this endpoint.' },
        { status: 400 }
      );
    }

    if (!isValidLikeUid(playerUid)) {
      return NextResponse.json(
        { success: false, message: 'Please enter a valid Free Fire Player UID (7–15 numeric digits).' },
        { status: 400 }
      );
    }

    const pkg = config.packages.find((p) => p.key === packageKey && p.isActive);
    if (!pkg) {
      return NextResponse.json(
        { success: false, message: 'Selected Likes package is invalid or currently unavailable.' },
        { status: 400 }
      );
    }

    const unitPrice = getLikePackagePrice(pkg, authUser.role);
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
      return NextResponse.json(
        { success: false, message: 'Invalid package price configuration.' },
        { status: 500 }
      );
    }

    const adminSupabase = getAdminSupabase();
    if (!adminSupabase) {
      return NextResponse.json(
        { success: false, message: 'Server database configuration unavailable.' },
        { status: 500 }
      );
    }

    // Free pre-check on UID (for instant payments & to capture nickname)
    const uidCheck = await checkLikeUid(playerUid);
    const verifiedNickname = uidCheck.success ? uidCheck.data?.name || null : null;
    const isInstantOrder = pkg.orderType === 'like_100' || pkg.orderType === 'like_200';

    if (paymentMethod !== 'bank_transfer') {
      if (!uidCheck.success || !uidCheck.data) {
        return NextResponse.json(
          { success: false, message: uidCheck.error || 'Could not verify Player UID before delivery.' },
          { status: 400 }
        );
      }

      if (isInstantOrder) {
        if (!uidCheck.data.eligible_now || uidCheck.data.remaining_likes_capacity <= 0) {
          const hrs = uidCheck.data.hours_until_eligible;
          return NextResponse.json(
            {
              success: false,
              message: `UID ${playerUid} (${uidCheck.data.name}) has already reached its 24-hour likes cap. Eligible again in ~${hrs}h.`,
            },
            { status: 400 }
          );
        }
        if (pkg.orderType === 'like_200' && uidCheck.data.remaining_likes_capacity < 100) {
          return NextResponse.json(
            {
              success: false,
              message: `UID ${playerUid} only has ${uidCheck.data.remaining_likes_capacity} likes capacity left in the current 24h window.`,
            },
            { status: 400 }
          );
        }
      }

      // Check live provider prepaid balance BEFORE charging customer
      const statusSnap = await getLikesAccountStatus();
      if (!statusSnap.success || !statusSnap.account?.is_active) {
        return NextResponse.json(
          { success: false, message: 'Likes delivery service is temporarily unavailable. Please try again later.' },
          { status: 503 }
        );
      }
      const ratePer100 = statusSnap.usage?.rate_per_100 ?? config.ratePer100Usd ?? 0.032;
      const estimatedCostUsd = getEstimatedProviderCostUsd(pkg, ratePer100);
      const prepaidBalance = Number(statusSnap.usage?.prepaid_balance ?? 0);
      if (prepaidBalance < estimatedCostUsd) {
        return NextResponse.json(
          {
            success: false,
            message: 'Likes service is temporarily restocking. Please check back shortly or contact support.',
          },
          { status: 503 }
        );
      }
    }

    const customerName = authUser.profile?.name || authUser.email.split('@')[0];
    const totalLikesRequested = pkg.likesPerDelivery * Math.max(1, pkg.days);

    // =========================================================================
    // 1. SHADOW WALLET (Atomic Deduction + Instant Delivery + Auto-Refund Guard)
    // =========================================================================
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
            message: `Insufficient Shadow Wallet balance. Required: LKR ${unitPrice.toLocaleString()}, Available: LKR ${currentWalletBalance.toLocaleString()}`,
          },
          { status: 400 }
        );
      }

      const newWalletBalance = Math.round((currentWalletBalance - unitPrice) * 100) / 100;
      const nowIso = new Date().toISOString();

      // Atomic conditional update to prevent double-spend race conditions
      const { data: updatedRows, error: updateErr } = await adminSupabase
        .from('profiles')
        .update({ wallet_balance: newWalletBalance, updated_at: nowIso })
        .eq('id', authUser.id)
        .eq('wallet_balance', currentWalletBalance)
        .gte('wallet_balance', unitPrice)
        .select('wallet_balance');

      if (updateErr || !updatedRows || updatedRows.length === 0) {
        return NextResponse.json(
          {
            success: false,
            message: 'Wallet deduction failed due to concurrent transaction. Please refresh and try again.',
          },
          { status: 400 }
        );
      }

      await adminSupabase.from('wallet_transactions').insert([
        {
          user_id: authUser.id,
          type: 'PACKAGE_PURCHASE',
          amount: -unitPrice,
          balance_after: newWalletBalance,
          description: `FF Likes: ${pkg.name} -> UID: ${playerUid}`,
          created_at: nowIso,
        },
      ]);

      const createdOrder = await createLikeOrderRecord({
        user_id: authUser.id,
        customer_name: customerName,
        customer_email: authUser.email,
        player_uid: playerUid,
        player_nickname: verifiedNickname,
        package_key: pkg.key,
        package_name: pkg.name,
        order_type: pkg.orderType,
        likes_requested: totalLikesRequested,
        days: pkg.days,
        likes_before: uidCheck.data?.current_likes ?? null,
        likes_after: null,
        likes_given: 0,
        amount_lkr: unitPrice,
        subtotal_lkr: unitPrice,
        gateway_fee_lkr: 0,
        provider_cost_usd: 0,
        provider_units_charged: 0,
        provider_balance_after: null,
        provider_sub_id: null,
        payment_method: 'shadow_wallet',
        payment_tx_id: null,
        receipt_url: null,
        status: 'pending',
        admin_note: `Paid via Shadow Wallet (LKR ${unitPrice})`,
        error_message: null,
        provider_response: null,
      });

      const { order: finalOrder, delivery } = await executeLikeOrderDelivery(createdOrder, config);

      if (!delivery.delivered) {
        const refundRes = await refundLikeOrderToWallet(
          authUser.id,
          unitPrice,
          `Auto-Refund: FF Likes delivery failed (${pkg.name}, UID: ${playerUid}) — ${delivery.message}`
        );
        const refundedOrder = await updateLikeOrderRecord(finalOrder.id, {
          status: 'refunded',
          admin_note: `Auto-refunded LKR ${unitPrice} to Shadow Wallet | ${delivery.message}`,
        });

        return NextResponse.json(
          {
            success: false,
            refunded: true,
            newWalletBalance: refundRes.newBalance,
            message: `${delivery.message} — Full amount (LKR ${unitPrice.toLocaleString()}) has been automatically refunded to your Shadow Wallet.`,
            order: refundedOrder || finalOrder,
          },
          { status: 400 }
        );
      }

      return NextResponse.json({
        success: true,
        newWalletBalance,
        message: delivery.message,
        order: finalOrder,
        delivery,
      });
    }

    // =========================================================================
    // 2. DIALOG EZ CASH (SMS Verification + Replay Guard + Instant Delivery)
    // =========================================================================
    if (paymentMethod === 'ez_cash') {
      if (!ezCashTrxId) {
        return NextResponse.json(
          { success: false, message: 'Dialog eZ Cash Transaction ID (RN) is required.' },
          { status: 400 }
        );
      }

      // Replay check across orders, wallet_transactions, ezcash_transactions, AND like_orders
      const [existingDiamondOrders, existingWalletTx, existingLikeOrder] = await Promise.all([
        adminSupabase.from('orders').select('id').ilike('admin_note', `%${ezCashTrxId}%`).limit(1),
        adminSupabase.from('wallet_transactions').select('id').ilike('description', `%${ezCashTrxId}%`).limit(1),
        findLikeOrderByTxId(ezCashTrxId),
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
        Boolean(existingLikeOrder)
      ) {
        return NextResponse.json(
          { success: false, message: 'This eZ Cash Transaction ID has already been claimed.' },
          { status: 400 }
        );
      }

      const verifyRes = await verifyEZCashTransaction(ezCashTrxId);
      if (!verifyRes.success || !verifyRes.transaction) {
        return NextResponse.json(
          { success: false, message: verifyRes.message || 'eZ Cash transaction verification failed.' },
          { status: 400 }
        );
      }

      const paidAmount = parseFloat(String(verifyRes.transaction.amount || 0));
      if (paidAmount < unitPrice) {
        return NextResponse.json(
          {
            success: false,
            message: `Underpayment: Package requires LKR ${unitPrice.toLocaleString()}, but received LKR ${paidAmount.toLocaleString()}.`,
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
            purpose: 'likes_order',
            created_at: new Date().toISOString(),
          },
        ]);
      } catch {}

      const createdOrder = await createLikeOrderRecord({
        user_id: authUser.id,
        customer_name: customerName,
        customer_email: authUser.email,
        player_uid: playerUid,
        player_nickname: verifiedNickname,
        package_key: pkg.key,
        package_name: pkg.name,
        order_type: pkg.orderType,
        likes_requested: totalLikesRequested,
        days: pkg.days,
        likes_before: uidCheck.data?.current_likes ?? null,
        likes_after: null,
        likes_given: 0,
        amount_lkr: unitPrice,
        subtotal_lkr: unitPrice,
        gateway_fee_lkr: 0,
        provider_cost_usd: 0,
        provider_units_charged: 0,
        provider_balance_after: null,
        provider_sub_id: null,
        payment_method: 'ez_cash',
        payment_tx_id: ezCashTrxId,
        receipt_url: null,
        status: 'pending',
        admin_note: `Verified eZ Cash RN: ${ezCashTrxId} (Paid LKR ${paidAmount})`,
        error_message: null,
        provider_response: null,
      });

      const { order: finalOrder, delivery } = await executeLikeOrderDelivery(createdOrder, config);

      if (!delivery.delivered) {
        const refundRes = await refundLikeOrderToWallet(
          authUser.id,
          paidAmount,
          `eZ Cash Auto-Credit (RN: ${ezCashTrxId}): FF Likes delivery failed (${pkg.name}, UID: ${playerUid})`
        );
        const refundedOrder = await updateLikeOrderRecord(finalOrder.id, {
          status: 'refunded',
          admin_note: `eZ Cash RN ${ezCashTrxId} credited to Shadow Wallet (LKR ${paidAmount}) after delivery failure | ${delivery.message}`,
        });

        return NextResponse.json(
          {
            success: false,
            refunded: true,
            newWalletBalance: refundRes.newBalance,
            message: `eZ Cash verified, but Likes delivery failed (${delivery.message}). LKR ${paidAmount.toLocaleString()} was automatically credited to your Shadow Wallet.`,
            order: refundedOrder || finalOrder,
          },
          { status: 400 }
        );
      }

      return NextResponse.json({
        success: true,
        message: delivery.message,
        order: finalOrder,
        delivery,
      });
    }

    // =========================================================================
    // 3. DIRECT BANK TRANSFER (ShadowPay LK Auto-Verify OR Legacy Receipt Slip)
    // =========================================================================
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
        claimedByRef: `ff_likes:${authUser.email}:${playerUid}`,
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
      const createdOrder = await createLikeOrderRecord({
        user_id: authUser.id,
        customer_name: customerName,
        customer_email: authUser.email,
        player_uid: playerUid,
        player_nickname: verifiedNickname,
        package_key: pkg.key,
        package_name: pkg.name,
        order_type: pkg.orderType,
        likes_requested: totalLikesRequested,
        days: pkg.days,
        likes_before: uidCheck.data?.current_likes ?? null,
        likes_after: null,
        likes_given: 0,
        amount_lkr: unitPrice,
        subtotal_lkr: unitPrice,
        gateway_fee_lkr: 0,
        provider_cost_usd: 0,
        provider_units_charged: 0,
        provider_balance_after: null,
        provider_sub_id: null,
        payment_method: 'bank_transfer',
        payment_tx_id: bankReferenceCode,
        receipt_url: null,
        status: 'pending',
        admin_note: `ShadowPay Bank Auto-Verified (${bankVerify.transaction.bank_name} | Ref: ${bankReferenceCode} | Paid LKR ${paidAmount.toFixed(2)})`,
        error_message: null,
        provider_response: null,
      });

      const { order: finalOrder, delivery } = await executeLikeOrderDelivery(createdOrder, config);
      if (!delivery.delivered) {
        const refundRes = await refundLikeOrderToWallet(
          authUser.id,
          paidAmount,
          `Auto-Refund: FF Likes delivery failed after Bank Transfer (${bankReferenceCode}) — ${delivery.message}`
        );
        const refundedOrder = await updateLikeOrderRecord(finalOrder.id, {
          status: 'refunded',
          admin_note: `Bank Ref ${bankReferenceCode} refunded to Shadow Wallet (LKR ${paidAmount}) | ${delivery.message}`,
        });
        return NextResponse.json(
          {
            success: false,
            refunded: true,
            newWalletBalance: refundRes.newBalance,
            message: `Bank transfer verified, but Likes delivery failed (${delivery.message}). LKR ${paidAmount.toFixed(2)} credited to your Shadow Wallet.`,
            order: refundedOrder || finalOrder,
          },
          { status: 400 }
        );
      }

      return NextResponse.json({
        success: true,
        message: `⚡ Bank Transfer Verified (${bankReferenceCode})! ${delivery.message}`,
        order: finalOrder,
        delivery,
      });
    }

    const bankOrder = await createLikeOrderRecord({
      user_id: authUser.id,
      customer_name: customerName,
      customer_email: authUser.email,
      player_uid: playerUid,
      player_nickname: verifiedNickname,
      package_key: pkg.key,
      package_name: pkg.name,
      order_type: pkg.orderType,
      likes_requested: totalLikesRequested,
      days: pkg.days,
      likes_before: uidCheck.data?.current_likes ?? null,
      likes_after: null,
      likes_given: 0,
      amount_lkr: unitPrice,
      subtotal_lkr: unitPrice,
      gateway_fee_lkr: 0,
      provider_cost_usd: 0,
      provider_units_charged: 0,
      provider_balance_after: null,
      provider_sub_id: null,
      payment_method: 'bank_transfer',
      payment_tx_id: null,
      receipt_url: receiptUrl,
      status: receiptUrl ? 'proof_submitted' : 'pending',
      admin_note: receiptUrl ? 'Bank transfer slip uploaded — awaiting admin approval' : 'Awaiting bank transfer receipt',
      error_message: null,
      provider_response: null,
    });

    return NextResponse.json({
      success: true,
      status: bankOrder.status,
      message: receiptUrl
        ? 'Bank transfer receipt submitted! Our admin team will verify and dispatch your Likes shortly.'
        : 'Bank transfer order created. Please upload your payment receipt.',
      order: bankOrder,
    });
  } catch (err: any) {
    console.error('[FFLikes Create Order Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to process Likes order.' },
      { status: 500 }
    );
  }
}
