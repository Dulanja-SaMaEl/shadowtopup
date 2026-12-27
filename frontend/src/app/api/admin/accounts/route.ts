import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/authGuard';
import {
  AccountCheckoutMode,
  AccountListingStatus,
  computeAccountMetrics,
  createAccountListing,
  deleteAccountListing,
  getAccountListingById,
  getAccountOrderById,
  getAccountSubmissionById,
  getAccountsConfig,
  listAccountListings,
  listAccountOrders,
  listAccountSubmissions,
  refundAccountOrderToWallet,
  releaseAccountListing,
  sanitizeImageList,
  sanitizeSafeUrl,
  updateAccountListing,
  updateAccountOrder,
  updateAccountsConfig,
  updateAccountSubmission,
} from '@/lib/accountsStore';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, message: 'Admin authorization required.' }, { status: 403 });
    }

    const [config, listings, orders, submissions] = await Promise.all([
      getAccountsConfig(),
      listAccountListings({ includeDrafts: true, includeSold: true }),
      listAccountOrders(),
      listAccountSubmissions(),
    ]);

    const metrics = computeAccountMetrics(listings, orders, submissions);

    return NextResponse.json({
      success: true,
      config,
      listings,
      orders,
      submissions,
      metrics,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to load Accounts admin data.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, message: 'Admin authorization required.' }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const action = String(body.action || '').trim();

    // -------------------------------------------------------------------------
    // 1. UPDATE MARKETPLACE SETTINGS (Admin chooses checkout mode & payment methods)
    // -------------------------------------------------------------------------
    if (action === 'update_config') {
      const updates: any = {};
      if (typeof body.storefrontEnabled === 'boolean') updates.storefrontEnabled = body.storefrontEnabled;
      if (['both', 'online_only', 'whatsapp_only'].includes(body.checkoutMode)) {
        updates.checkoutMode = body.checkoutMode as AccountCheckoutMode;
      }
      if (typeof body.allowSellSubmissions === 'boolean') {
        updates.allowSellSubmissions = body.allowSellSubmissions;
      }
      if (typeof body.showSoldListings === 'boolean') {
        updates.showSoldListings = body.showSoldListings;
      }
      if (typeof body.whatsappNumber === 'string' && body.whatsappNumber.replace(/\D/g, '').length >= 9) {
        updates.whatsappNumber = body.whatsappNumber.replace(/\D/g, '');
      }
      if (typeof body.disclaimerText === 'string' && body.disclaimerText.trim()) {
        updates.disclaimerText = body.disclaimerText.trim().slice(0, 500);
      }
      if (body.paymentMethods && typeof body.paymentMethods === 'object') {
        updates.paymentMethods = {
          shadow_wallet: Boolean(body.paymentMethods.shadow_wallet),
          bank_transfer: Boolean(body.paymentMethods.bank_transfer),
          ez_cash: Boolean(body.paymentMethods.ez_cash),
          dialog_pay: Boolean(body.paymentMethods.dialog_pay),
        };
      }

      const saved = await updateAccountsConfig(updates);
      return NextResponse.json({ success: true, config: saved });
    }

    // -------------------------------------------------------------------------
    // 2. CREATE / UPDATE / DELETE ACCOUNT LISTING
    // -------------------------------------------------------------------------
    if (action === 'create_listing' || action === 'update_listing') {
      const title = String(body.title || '').trim().slice(0, 120);
      const priceLkr = Number(body.price_lkr || 0);
      if (!title || !Number.isFinite(priceLkr) || priceLkr <= 0) {
        return NextResponse.json(
          { success: false, message: 'Title and valid positive Selling Price (LKR) are required.' },
          { status: 400 }
        );
      }

      const statusVal = (['available', 'reserved', 'sold', 'draft'].includes(body.status)
        ? body.status
        : 'available') as AccountListingStatus;

      const payload = {
        title,
        subtitle: String(body.subtitle || '').trim().slice(0, 160) || null,
        description: String(body.description || '').trim().slice(0, 2000) || null,
        price_lkr: priceLkr,
        original_price_lkr:
          body.original_price_lkr !== null &&
          body.original_price_lkr !== undefined &&
          Number(body.original_price_lkr) > priceLkr
            ? Number(body.original_price_lkr)
            : null,
        buying_cost_lkr: Math.max(0, Number(body.buying_cost_lkr) || 0),
        server_region: String(body.server_region || 'SG').trim().toUpperCase().slice(0, 20),
        bind_type: String(body.bind_type || 'Google').trim().slice(0, 40),
        recovery_email_status: String(body.recovery_email_status || 'Clean / Changeable').trim().slice(0, 80),
        account_level: Math.max(0, Math.min(100, Math.floor(Number(body.account_level) || 0))),
        masked_uid: String(body.masked_uid || '').trim().slice(0, 30) || null,
        rank_br: String(body.rank_br || '').trim().slice(0, 40) || null,
        rank_cs: String(body.rank_cs || '').trim().slice(0, 40) || null,
        evo_guns_count: Math.max(0, Math.min(200, Math.floor(Number(body.evo_guns_count) || 0))),
        evo_guns_list: String(body.evo_guns_list || '').trim().slice(0, 800) || null,
        bundles_highlights: String(body.bundles_highlights || '').trim().slice(0, 800) || null,
        gun_skins_count: Math.max(0, Math.min(5000, Math.floor(Number(body.gun_skins_count) || 0))),
        badges_count: Math.max(0, Math.min(10000, Math.floor(Number(body.badges_count) || 0))),
        prime_level: String(body.prime_level || '').trim().slice(0, 40) || null,
        images: sanitizeImageList(body.images),
        video_url: sanitizeSafeUrl(body.video_url),
        status: statusVal,
        is_featured: Boolean(body.is_featured),
        admin_notes: String(body.admin_notes || '').trim().slice(0, 1000) || null,
      };

      if (action === 'create_listing') {
        const created = await createAccountListing({
          ...payload,
          listing_code: body.listing_code ? String(body.listing_code).trim().slice(0, 20) : undefined,
          seller_source: body.seller_source === 'customer_submission' ? 'customer_submission' : 'admin',
          submission_id: body.submission_id ? String(body.submission_id) : null,
          sold_at: statusVal === 'sold' ? new Date().toISOString() : null,
        });
        return NextResponse.json({ success: true, listing: created, message: `Listing ${created.listing_code} created.` });
      } else {
        const id = String(body.id || '').trim();
        if (!id) {
          return NextResponse.json({ success: false, message: 'Listing ID required.' }, { status: 400 });
        }
        const updated = await updateAccountListing(id, payload);
        if (!updated) {
          return NextResponse.json({ success: false, message: 'Listing not found.' }, { status: 404 });
        }
        return NextResponse.json({ success: true, listing: updated, message: `Listing ${updated.listing_code} updated.` });
      }
    }

    if (action === 'set_listing_status') {
      const id = String(body.id || '').trim();
      const status = String(body.status || '').trim() as AccountListingStatus;
      if (!id || !['available', 'reserved', 'sold', 'draft'].includes(status)) {
        return NextResponse.json({ success: false, message: 'Valid listing ID and status required.' }, { status: 400 });
      }
      const updated = await updateAccountListing(id, { status });
      return NextResponse.json({ success: true, listing: updated });
    }

    if (action === 'delete_listing') {
      const id = String(body.id || '').trim();
      if (!id) return NextResponse.json({ success: false, message: 'Listing ID required.' }, { status: 400 });
      await deleteAccountListing(id);
      return NextResponse.json({ success: true, message: 'Listing deleted.' });
    }

    // -------------------------------------------------------------------------
    // 3. ORDER ESCROW MANAGEMENT (Approve / Mark Delivered / Cancel / Refund)
    // -------------------------------------------------------------------------
    if (action === 'approve_order_reserve') {
      const orderId = String(body.orderId || '').trim();
      const order = await getAccountOrderById(orderId);
      if (!order) return NextResponse.json({ success: false, message: 'Order not found.' }, { status: 404 });
      const updated = await updateAccountOrder(order.id, {
        status: 'reserved',
        admin_note: `${order.admin_note ? `${order.admin_note} | ` : ''}Payment verified by ${admin.email} — Ready for WhatsApp handover`,
      });
      await updateAccountListing(order.listing_id, { status: 'reserved' });
      return NextResponse.json({ success: true, order: updated, message: 'Order verified & marked Reserved for handover.' });
    }

    if (action === 'mark_order_delivered') {
      const orderId = String(body.orderId || '').trim();
      const order = await getAccountOrderById(orderId);
      if (!order) return NextResponse.json({ success: false, message: 'Order not found.' }, { status: 404 });
      const nowIso = new Date().toISOString();
      const updated = await updateAccountOrder(order.id, {
        status: 'delivered',
        delivered_at: nowIso,
        admin_note: `${order.admin_note ? `${order.admin_note} | ` : ''}Handover completed & marked Sold by ${admin.email}`,
      });
      await updateAccountListing(order.listing_id, { status: 'sold', sold_at: nowIso });
      return NextResponse.json({ success: true, order: updated, message: 'Order marked Delivered and listing marked Sold!' });
    }

    if (action === 'cancel_order' || action === 'reject_order') {
      const orderId = String(body.orderId || '').trim();
      const reason = String(body.reason || 'Cancelled by admin').trim().slice(0, 200);
      const order = await getAccountOrderById(orderId);
      if (!order) return NextResponse.json({ success: false, message: 'Order not found.' }, { status: 404 });

      const updated = await updateAccountOrder(order.id, {
        status: action === 'reject_order' ? 'rejected' : 'cancelled',
        admin_note: `${order.admin_note ? `${order.admin_note} | ` : ''}${reason} (${admin.email})`,
      });
      await releaseAccountListing(order.listing_id);
      return NextResponse.json({
        success: true,
        order: updated,
        message: 'Order cancelled and account returned to Available inventory.',
      });
    }

    if (action === 'refund_order') {
      const orderId = String(body.orderId || '').trim();
      const order = await getAccountOrderById(orderId);
      if (!order) return NextResponse.json({ success: false, message: 'Order not found.' }, { status: 404 });
      if (order.status === 'refunded') {
        return NextResponse.json({ success: false, message: 'Order already refunded.' }, { status: 400 });
      }
      if (!order.user_id || Number(order.amount_lkr) <= 0) {
        return NextResponse.json(
          { success: false, message: 'Cannot refund order without a customer wallet and positive amount.' },
          { status: 400 }
        );
      }

      const refRes = await refundAccountOrderToWallet(
        order.user_id,
        Number(order.amount_lkr),
        `Admin Refund: Account Order ${order.order_code} (${order.listing_code})`
      );
      if (!refRes.success) {
        return NextResponse.json({ success: false, message: 'Wallet refund failed.' }, { status: 500 });
      }

      const updated = await updateAccountOrder(order.id, {
        status: 'refunded',
        admin_note: `${order.admin_note ? `${order.admin_note} | ` : ''}Refunded LKR ${order.amount_lkr} to Shadow Wallet by ${admin.email}`,
      });
      await releaseAccountListing(order.listing_id);
      return NextResponse.json({
        success: true,
        order: updated,
        message: `Refunded LKR ${Number(order.amount_lkr).toLocaleString()} to buyer Shadow Wallet & returned listing to Available.`,
      });
    }

    // -------------------------------------------------------------------------
    // 4. CUSTOMER "SELL YOUR ACCOUNT" SUBMISSIONS QUEUE
    // -------------------------------------------------------------------------
    if (action === 'review_submission') {
      const submissionId = String(body.submissionId || '').trim();
      const decision = String(body.decision || '').trim(); // 'approve' | 'reject' | 'convert_to_listing'
      const feedback = String(body.adminFeedback || '').trim().slice(0, 300) || null;
      const sellingPriceLkr = Number(body.sellingPriceLkr || 0);
      const publishNow = Boolean(body.publishNow);

      const sub = await getAccountSubmissionById(submissionId);
      if (!sub) return NextResponse.json({ success: false, message: 'Submission not found.' }, { status: 404 });

      if (decision === 'reject') {
        const updated = await updateAccountSubmission(sub.id, {
          status: 'rejected',
          admin_feedback: feedback || 'Not accepted at this time.',
        });
        return NextResponse.json({ success: true, submission: updated, message: 'Submission rejected.' });
      }

      if (decision === 'approve') {
        const updated = await updateAccountSubmission(sub.id, {
          status: 'approved',
          admin_feedback: feedback || 'Approved — Admin will contact you on WhatsApp to finalize.',
        });
        return NextResponse.json({ success: true, submission: updated, message: 'Submission marked Approved.' });
      }

      if (decision === 'convert_to_listing') {
        const finalSellPrice = sellingPriceLkr > 0 ? sellingPriceLkr : Math.ceil(sub.expected_price_lkr * 1.15);
        const createdListing = await createAccountListing({
          title: sub.title,
          subtitle: `Lv.${sub.account_level} • ${sub.server_region} • ${sub.bind_type} Bind`,
          description: sub.notes || `Verified Free Fire account submitted via Shadow Store intake.`,
          price_lkr: finalSellPrice,
          original_price_lkr: null,
          buying_cost_lkr: Number(sub.expected_price_lkr || 0),
          server_region: sub.server_region,
          bind_type: sub.bind_type,
          recovery_email_status: sub.recovery_email_status,
          account_level: sub.account_level,
          masked_uid: sub.masked_uid,
          rank_br: sub.rank_br,
          rank_cs: sub.rank_cs,
          evo_guns_count: sub.evo_guns_count,
          evo_guns_list: sub.evo_guns_list,
          bundles_highlights: sub.bundles_highlights,
          gun_skins_count: sub.gun_skins_count,
          badges_count: 0,
          prime_level: sub.prime_level,
          images: sub.images,
          video_url: sub.video_url,
          status: publishNow ? 'available' : 'draft',
          is_featured: false,
          seller_source: 'customer_submission',
          submission_id: sub.id,
          admin_notes: `Seller: ${sub.seller_name} (${sub.seller_whatsapp}) | Expected payout: LKR ${sub.expected_price_lkr}`,
          sold_at: null,
        });

        const updatedSub = await updateAccountSubmission(sub.id, {
          status: 'converted',
          converted_listing_id: createdListing.id,
          admin_feedback: feedback || `Converted into listing ${createdListing.listing_code}.`,
        });

        return NextResponse.json({
          success: true,
          submission: updatedSub,
          listing: createdListing,
          message: `Converted to listing ${createdListing.listing_code} (${publishNow ? 'LIVE' : 'Draft'}).`,
        });
      }

      return NextResponse.json({ success: false, message: 'Invalid submission decision.' }, { status: 400 });
    }

    return NextResponse.json({ success: false, message: `Unknown action: ${action}` }, { status: 400 });
  } catch (err: any) {
    console.error('[Admin Accounts POST Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Admin Accounts action failed.' },
      { status: 500 }
    );
  }
}
