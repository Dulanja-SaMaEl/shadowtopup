import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/authGuard';
import { createDialogPayTransaction, getDialogPayConfig } from '@/lib/dialogPayService';
import {
  createAccountOrder,
  getAccountListingById,
  getAccountsConfig,
  updateAccountOrder,
} from '@/lib/accountsStore';

export const dynamic = 'force-dynamic';

const GATEWAY_FEE_PERCENT = 0.0275;

export async function POST(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser();
    if (!authUser) {
      return NextResponse.json(
        { success: false, message: 'Please log in to pay by Visa / Mastercard.' },
        { status: 401 }
      );
    }

    const config = await getAccountsConfig();
    if (
      !config.storefrontEnabled ||
      config.checkoutMode === 'whatsapp_only' ||
      !config.paymentMethods.dialog_pay
    ) {
      return NextResponse.json(
        {
          success: false,
          message: 'Visa / Mastercard payment is disabled for Free Fire Account sales.',
        },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const listingId = String(body.listingId || '').trim();
    const customerWhatsapp = String(body.customerWhatsapp || '').trim().slice(0, 30);
    const disclaimerAccepted = Boolean(body.disclaimerAccepted);

    if (!disclaimerAccepted) {
      return NextResponse.json(
        { success: false, message: 'Please accept the marketplace disclaimer before checkout.' },
        { status: 400 }
      );
    }
    if (!customerWhatsapp || customerWhatsapp.replace(/\D/g, '').length < 9) {
      return NextResponse.json(
        { success: false, message: 'Please enter your WhatsApp number for live handover.' },
        { status: 400 }
      );
    }

    const listing = await getAccountListingById(listingId);
    if (!listing || listing.status !== 'available') {
      return NextResponse.json(
        { success: false, message: 'This account is no longer available.' },
        { status: 409 }
      );
    }

    const subtotal = Number(listing.price_lkr);
    const gatewayFee = Math.round(subtotal * GATEWAY_FEE_PERCENT * 100) / 100;
    const totalLkr = Math.round((subtotal + gatewayFee) * 100) / 100;
    const customerName = authUser.profile?.name || authUser.email.split('@')[0];

    const order = await createAccountOrder({
      listing_id: listing.id,
      listing_code: listing.listing_code,
      listing_title: listing.title,
      user_id: authUser.id,
      customer_name: customerName,
      customer_email: authUser.email,
      customer_whatsapp: customerWhatsapp,
      amount_lkr: totalLkr,
      subtotal_lkr: subtotal,
      gateway_fee_lkr: gatewayFee,
      buying_cost_lkr: Number(listing.buying_cost_lkr || 0),
      payment_method: 'dialog_pay',
      payment_tx_id: null,
      receipt_url: null,
      status: 'pending',
      disclaimer_accepted: true,
      admin_note: `Dialog Pay initiated (Subtotal: LKR ${subtotal}, Fee: LKR ${gatewayFee})`,
      delivered_at: null,
    });

    const dpConfig = getDialogPayConfig();
    const redirectUrl = `${dpConfig.appUrl}/api/accounts/orders/dialogpay/verify?order_id=${encodeURIComponent(order.id)}`;
    const webhookUrl = `${dpConfig.appUrl}/api/accounts/orders/dialogpay/webhook`;

    const dpRes = await createDialogPayTransaction({
      amountLkr: totalLkr,
      orderId: order.id,
      customerReference: `FF Account ${listing.listing_code} (${order.order_code})`,
      customerName,
      customerEmail: authUser.email,
      redirectUrl,
      webhookUrl,
    });

    if (!dpRes.success || !dpRes.data?.url) {
      await updateAccountOrder(order.id, {
        status: 'cancelled',
        admin_note: dpRes.error || 'Could not initialize Dialog Pay checkout.',
      });
      return NextResponse.json(
        { success: false, message: dpRes.error || 'Could not initialize card payment.' },
        { status: 500 }
      );
    }

    await updateAccountOrder(order.id, {
      payment_tx_id: dpRes.data.id,
      admin_note: `Dialog Pay TxID: ${dpRes.data.id} | Subtotal: LKR ${subtotal}, Fee: LKR ${gatewayFee}`,
    });

    return NextResponse.json({
      success: true,
      orderId: order.id,
      paymentUrl: dpRes.data.url,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to start card checkout.' },
      { status: 500 }
    );
  }
}
