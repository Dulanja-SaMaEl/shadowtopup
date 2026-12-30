import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/authGuard';
import { verifyEZCashTransaction } from '@/lib/ezcashService';
import { SHADOW_MASTER_MERCHANT_ID } from '@/lib/ezcashPartnerStore';
import { verifyAndClaimBankReceipt } from '@/lib/shadowPayStore';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';
import { findLikeOrderByTxId } from '@/lib/ffLikesStore';
import { findGloryOrderByTxId } from '@/lib/ffGloryStore';
import {
  createAccountOrder,
  findAccountOrderByTxId,
  getAccountListingById,
  getAccountsAdminSupabase,
  getAccountsConfig,
  releaseAccountListing,
  reserveAccountListingAtomic,
  sanitizeSafeUrl,
} from '@/lib/accountsStore';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser();
    if (!authUser) {
      return NextResponse.json(
        { success: false, message: 'Please log in to reserve or purchase an account.' },
        { status: 401 }
      );
    }

    const ip = getClientIp(request.headers);
    const rl = checkRateLimit(`acc_order:${authUser.id}:${ip}`, 10, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, message: `Too many checkout attempts. Retry in ${rl.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const config = await getAccountsConfig();
    if (!config.storefrontEnabled && authUser.role !== 'admin') {
      return NextResponse.json(
        { success: false, message: 'Accounts marketplace is currently unavailable.' },
        { status: 403 }
      );
    }

    if (config.checkoutMode === 'whatsapp_only' && authUser.role !== 'admin') {
      return NextResponse.json(
        {
          success: false,
          message: 'Online checkout is disabled by Admin. Please use the WhatsApp Inquiry button to purchase this account.',
        },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const listingId = String(body.listingId || '').trim();
    const paymentMethod = String(body.paymentMethod || 'shadow_wallet').trim();
    const customerWhatsapp = String(body.customerWhatsapp || '').trim().slice(0, 30);
    const ezCashTrxId = String(body.ezCashTrxId || '').trim();
    const receiptUrl = sanitizeSafeUrl(body.receiptUrl);
    const disclaimerAccepted = Boolean(body.disclaimerAccepted);

    if (!disclaimerAccepted) {
      return NextResponse.json(
        { success: false, message: 'Please accept the third-party marketplace disclaimer before checkout.' },
        { status: 400 }
      );
    }

    if (!customerWhatsapp || customerWhatsapp.replace(/\D/g, '').length < 9) {
      return NextResponse.json(
        { success: false, message: 'Please enter your WhatsApp number so Admin can complete secure account handover.' },
        { status: 400 }
      );
    }

    if (!['shadow_wallet', 'ez_cash', 'bank_transfer'].includes(paymentMethod)) {
      return NextResponse.json(
        { success: false, message: 'Unsupported payment method for this endpoint.' },
        { status: 400 }
      );
    }

    // Enforce Admin-configured payment method toggles
    if (paymentMethod === 'shadow_wallet' && !config.paymentMethods.shadow_wallet) {
      return NextResponse.json(
        { success: false, message: 'Shadow Wallet checkout is currently disabled for accounts.' },
        { status: 403 }
      );
    }
    if (paymentMethod === 'ez_cash' && !config.paymentMethods.ez_cash) {
      return NextResponse.json(
        { success: false, message: 'Dialog eZ Cash checkout is currently disabled for accounts.' },
        { status: 403 }
      );
    }
    if (paymentMethod === 'bank_transfer' && !config.paymentMethods.bank_transfer) {
      return NextResponse.json(
        { success: false, message: 'Bank Transfer checkout is currently disabled for accounts.' },
        { status: 403 }
      );
    }

    const listing = await getAccountListingById(listingId);
    if (!listing || listing.status === 'draft') {
      return NextResponse.json({ success: false, message: 'Account listing not found.' }, { status: 404 });
    }
    if (listing.status !== 'available') {
      return NextResponse.json(
        {
          success: false,
          message:
            listing.status === 'reserved'
              ? 'This account is currently reserved by another buyer.'
              : 'This account has already been sold.',
        },
        { status: 409 }
      );
    }

    const priceLkr = Number(listing.price_lkr);
    const adminSupabase = getAccountsAdminSupabase();
    if (!adminSupabase) {
      return NextResponse.json({ success: false, message: 'Server database unavailable.' }, { status: 500 });
    }

    const customerName = authUser.profile?.name || authUser.email.split('@')[0];

    // =========================================================================
    // 1. SHADOW WALLET (Atomic listing lock + Atomic wallet deduction)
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
      if (currentWalletBalance < priceLkr) {
        return NextResponse.json(
          {
            success: false,
            message: `Insufficient Shadow Wallet balance. Required: LKR ${priceLkr.toLocaleString()}, Available: LKR ${currentWalletBalance.toLocaleString()}.`,
          },
          { status: 400 }
        );
      }

      // Lock the listing first so nobody else grabs it during payment
      const locked = await reserveAccountListingAtomic(listing.id);
      if (!locked) {
        return NextResponse.json(
          { success: false, message: 'This account was just reserved by another buyer.' },
          { status: 409 }
        );
      }

      const newWalletBalance = Math.round((currentWalletBalance - priceLkr) * 100) / 100;
      const nowIso = new Date().toISOString();

      const { data: updatedRows, error: updateErr } = await adminSupabase
        .from('profiles')
        .update({ wallet_balance: newWalletBalance, updated_at: nowIso })
        .eq('id', authUser.id)
        .eq('wallet_balance', currentWalletBalance)
        .gte('wallet_balance', priceLkr)
        .select('wallet_balance');

      if (updateErr || !updatedRows || updatedRows.length === 0) {
        await releaseAccountListing(listing.id);
        return NextResponse.json(
          { success: false, message: 'Wallet deduction failed due to concurrent transaction. Please try again.' },
          { status: 400 }
        );
      }

      await adminSupabase.from('wallet_transactions').insert([
        {
          user_id: authUser.id,
          type: 'PACKAGE_PURCHASE',
          amount: -priceLkr,
          balance_after: newWalletBalance,
          description: `FF Account Purchase: ${listing.listing_code} (${listing.title})`,
          created_at: nowIso,
        },
      ]);

      const order = await createAccountOrder({
        listing_id: listing.id,
        listing_code: listing.listing_code,
        listing_title: listing.title,
        user_id: authUser.id,
        customer_name: customerName,
        customer_email: authUser.email,
        customer_whatsapp: customerWhatsapp,
        amount_lkr: priceLkr,
        subtotal_lkr: priceLkr,
        gateway_fee_lkr: 0,
        buying_cost_lkr: Number(listing.buying_cost_lkr || 0),
        payment_method: 'shadow_wallet',
        payment_tx_id: null,
        receipt_url: null,
        status: 'reserved',
        disclaimer_accepted: true,
        admin_note: `Paid LKR ${priceLkr.toLocaleString()} via Shadow Wallet — Ready for Admin WhatsApp handover (${customerWhatsapp})`,
        delivered_at: null,
      });

      return NextResponse.json({
        success: true,
        newWalletBalance,
        message: `Account ${listing.listing_code} reserved & paid! Contact Shadow Store Admin on WhatsApp with Order ${order.order_code} for live handover.`,
        order,
      });
    }

    // =========================================================================
    // 2. DIALOG EZ CASH (SMS Verification + Cross-Service Replay Guard + Lock)
    // =========================================================================
    if (paymentMethod === 'ez_cash') {
      if (!ezCashTrxId || !/^[A-Za-z0-9._-]{4,64}$/.test(ezCashTrxId)) {
        return NextResponse.json(
          { success: false, message: 'Please enter a valid Dialog eZ Cash Transaction ID (RN).' },
          { status: 400 }
        );
      }

      const [existingDiamondOrders, existingWalletTx, existingAccountOrder, existingLikeOrder, existingGloryOrder] =
        await Promise.all([
          adminSupabase.from('orders').select('id').ilike('admin_note', `%${ezCashTrxId}%`).limit(1),
          adminSupabase.from('wallet_transactions').select('id').ilike('description', `%${ezCashTrxId}%`).limit(1),
          findAccountOrderByTxId(ezCashTrxId),
          findLikeOrderByTxId(ezCashTrxId),
          findGloryOrderByTxId(ezCashTrxId),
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
        Boolean(existingAccountOrder) ||
        Boolean(existingLikeOrder) ||
        Boolean(existingGloryOrder)
      ) {
        return NextResponse.json(
          { success: false, message: 'This eZ Cash Transaction ID has already been used.' },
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
      if (paidAmount < priceLkr) {
        return NextResponse.json(
          {
            success: false,
            message: `Underpayment: Account price is LKR ${priceLkr.toLocaleString()}, but received LKR ${paidAmount.toLocaleString()}.`,
          },
          { status: 400 }
        );
      }

      const locked = await reserveAccountListingAtomic(listing.id);
      if (!locked) {
        return NextResponse.json(
          {
            success: false,
            message: 'This account was just reserved by someone else. Please contact Admin on WhatsApp with your eZ Cash RN to credit your Wallet.',
          },
          { status: 409 }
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
            purpose: 'account_order',
            created_at: new Date().toISOString(),
          },
        ]);
      } catch {}

      const order = await createAccountOrder({
        listing_id: listing.id,
        listing_code: listing.listing_code,
        listing_title: listing.title,
        user_id: authUser.id,
        customer_name: customerName,
        customer_email: authUser.email,
        customer_whatsapp: customerWhatsapp,
        amount_lkr: priceLkr,
        subtotal_lkr: priceLkr,
        gateway_fee_lkr: 0,
        buying_cost_lkr: Number(listing.buying_cost_lkr || 0),
        payment_method: 'ez_cash',
        payment_tx_id: ezCashTrxId,
        receipt_url: null,
        status: 'reserved',
        disclaimer_accepted: true,
        admin_note: `Verified eZ Cash RN: ${ezCashTrxId} (Paid LKR ${paidAmount}) — Ready for WhatsApp handover (${customerWhatsapp})`,
        delivered_at: null,
      });

      return NextResponse.json({
        success: true,
        message: `eZ Cash verified & Account ${listing.listing_code} reserved! Admin will message you on WhatsApp (${customerWhatsapp}) for handover.`,
        order,
      });
    }

    // =========================================================================
    // 3. BANK TRANSFER (ShadowPay LK Auto-Verify OR Legacy Receipt Slip)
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
        minAmount: priceLkr,
        claimedByRef: `ff_account:${listing.listing_code}:${authUser.email}`,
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

      const paidAmount = Number(bankVerify.transaction.amount || priceLkr);
      const locked = await reserveAccountListingAtomic(listing.id);
      if (!locked) {
        return NextResponse.json(
          { success: false, message: 'This account was just reserved by another buyer.' },
          { status: 409 }
        );
      }

      const order = await createAccountOrder({
        listing_id: listing.id,
        listing_code: listing.listing_code,
        listing_title: listing.title,
        user_id: authUser.id,
        customer_name: customerName,
        customer_email: authUser.email,
        customer_whatsapp: customerWhatsapp,
        amount_lkr: priceLkr,
        subtotal_lkr: priceLkr,
        gateway_fee_lkr: 0,
        buying_cost_lkr: Number(listing.buying_cost_lkr || 0),
        payment_method: 'bank_transfer',
        payment_tx_id: bankReferenceCode,
        receipt_url: null,
        status: 'reserved',
        disclaimer_accepted: true,
        admin_note: `ShadowPay Bank Auto-Verified (${bankVerify.transaction.bank_name} | Ref: ${bankReferenceCode} | Paid LKR ${paidAmount.toFixed(2)}) — Ready for WhatsApp handover (${customerWhatsapp})`,
        delivered_at: null,
      });

      return NextResponse.json({
        success: true,
        message: `⚡ Bank Transfer Verified (${bankReferenceCode}) & Account ${listing.listing_code} reserved! Admin will message you on WhatsApp (${customerWhatsapp}) for handover.`,
        order,
      });
    }

    if (!receiptUrl) {
      return NextResponse.json(
        { success: false, message: 'Bank Reference Code is required for automated verification.' },
        { status: 400 }
      );
    }

    const locked = await reserveAccountListingAtomic(listing.id);
    if (!locked) {
      return NextResponse.json(
        { success: false, message: 'This account was just reserved by another buyer.' },
        { status: 409 }
      );
    }

    const order = await createAccountOrder({
      listing_id: listing.id,
      listing_code: listing.listing_code,
      listing_title: listing.title,
      user_id: authUser.id,
      customer_name: customerName,
      customer_email: authUser.email,
      customer_whatsapp: customerWhatsapp,
      amount_lkr: priceLkr,
      subtotal_lkr: priceLkr,
      gateway_fee_lkr: 0,
      buying_cost_lkr: Number(listing.buying_cost_lkr || 0),
      payment_method: 'bank_transfer',
      payment_tx_id: null,
      receipt_url: receiptUrl,
      status: 'proof_submitted',
      disclaimer_accepted: true,
      admin_note: `Bank transfer receipt uploaded — Account locked pending Admin verification & WhatsApp handover (${customerWhatsapp})`,
      delivered_at: null,
    });

    return NextResponse.json({
      success: true,
      message: `Receipt submitted & Account ${listing.listing_code} reserved! Our Admin team will verify your slip and contact you on WhatsApp.`,
      order,
    });
  } catch (err: any) {
    console.error('[Accounts Order Create Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to place account order.' },
      { status: 500 }
    );
  }
}
