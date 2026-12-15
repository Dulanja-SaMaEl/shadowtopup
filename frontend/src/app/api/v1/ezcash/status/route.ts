import { NextRequest, NextResponse } from 'next/server';
import {
  getMerchantByApiKey,
  isMerchantExpired,
  listEzCashReceipts,
} from '@/lib/ezcashPartnerStore';

export const dynamic = 'force-dynamic';

/**
 * GET /api/v1/ezcash/status
 * Lets a partner's Telegram bot verify API health, subscription expiry, and phone SMS sync status.
 */
export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization') || '';
    const apiKey = (
      request.headers.get('x-api-key') ||
      request.headers.get('x-api-token') ||
      (authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '') ||
      request.nextUrl.searchParams.get('api_key') ||
      ''
    ).trim();

    if (!apiKey) {
      return NextResponse.json({ success: false, message: 'Missing X-API-Key header.' }, { status: 401 });
    }

    const merchant = await getMerchantByApiKey(apiKey);
    if (!merchant) {
      return NextResponse.json({ success: false, message: 'Invalid API Key.' }, { status: 401 });
    }

    const expired = isMerchantExpired(merchant);
    const receipts = await listEzCashReceipts(merchant.id, 200);
    const unclaimedCount = receipts.filter((r) => r.status === 'unclaimed').length;

    return NextResponse.json(
      {
        success: true,
        merchant: {
          name: merchant.name,
          ezcash_number: merchant.ezcash_number,
          source_mode: merchant.source_mode,
          is_active: merchant.is_active && !expired,
          expired,
          expires_at: merchant.expires_at,
          last_sms_at: merchant.last_sms_at,
          last_verify_at: merchant.last_verify_at,
          total_ingested: merchant.total_ingested,
          total_verified: merchant.total_verified,
          unclaimed_receipts: unclaimedCount,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'Status check failed' },
      { status: 500 }
    );
  }
}
