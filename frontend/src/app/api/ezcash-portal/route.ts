import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/authGuard';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';
import {
  EzCashApiMerchant,
  EzCashApiReceipt,
  getMerchantsByAssignedUser,
  isMerchantExpired,
  listAllEzCashReceiptsForMerchant,
  verifyAndClaimEzCashReceipt,
} from '@/lib/ezcashPartnerStore';

export const dynamic = 'force-dynamic';

function getColomboDateKey(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' }); // YYYY-MM-DD
}

function getColomboDateTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function isValidYmd(val: string | null): val is string {
  return Boolean(val && /^\d{4}-\d{2}-\d{2}$/.test(val));
}

function shiftYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function maskKey(key: string): string {
  if (!key) return '';
  if (key.length <= 12) return '••••••••';
  return `${key.slice(0, 10)}••••••${key.slice(-4)}`;
}

function escapeCsvCell(val: unknown): string {
  let str = String(val ?? '');
  // Neutralize CSV formula injection for Excel / Google Sheets safety
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function sanitizeMerchantSummary(m: EzCashApiMerchant) {
  const expired = isMerchantExpired(m);
  const daysLeft = m.expires_at
    ? Math.max(0, Math.ceil((new Date(m.expires_at).getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
    : null;

  return {
    id: m.id,
    name: m.name,
    ezcash_number: m.ezcash_number,
    source_mode: m.source_mode,
    is_active: m.is_active && !expired,
    paused: !m.is_active,
    expired,
    expires_at: m.expires_at,
    days_left: daysLeft,
    total_verified: Number(m.total_verified || 0),
    total_ingested: Number(m.total_ingested || 0),
    last_verify_at: m.last_verify_at,
    last_sms_at: m.last_sms_at,
    allow_manual_verify: m.allow_manual_verify !== false,
    api_key_masked: maskKey(m.api_key),
  };
}

/**
 * GET /api/ezcash-portal
 * Strictly READ-ONLY endpoint for logged-in Shadow Store users who have been assigned
 * to one or more eZ Cash API merchant profiles by Admin.
 * Never allows cross-merchant access, never exposes raw secrets, never mutates data.
 */
export async function GET(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser();
    if (!authUser) {
      return NextResponse.json(
        { success: false, message: 'Authentication required. Please log in to your Shadow Store account.' },
        { status: 401 }
      );
    }

    const assignedMerchants = await getMerchantsByAssignedUser(authUser.id, authUser.email);

    if (assignedMerchants.length === 0) {
      return NextResponse.json(
        {
          success: true,
          authorized: false,
          user: { email: authUser.email, name: authUser.email },
          merchants: [],
          activeMerchant: null,
          receipts: [],
          summary: {
            totalCount: 0,
            verifiedCount: 0,
            unclaimedCount: 0,
            revokedCount: 0,
            verifiedVolumeLkr: 0,
            avgVerifiedAmountLkr: 0,
          },
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const params = request.nextUrl.searchParams;
    const requestedMerchantId = params.get('merchantId') || '';
    const activeMerchant =
      assignedMerchants.find((m) => m.id === requestedMerchantId) || assignedMerchants[0];

    const range = String(params.get('range') || 'all').toLowerCase();
    const rawStart = params.get('startDate');
    const rawEnd = params.get('endDate');
    const statusFilter = String(params.get('status') || 'all').toLowerCase();
    const search = String(params.get('search') || '').trim().toLowerCase();
    const minAmountRaw = params.get('minAmount');
    const maxAmountRaw = params.get('maxAmount');
    const minAmount = minAmountRaw !== null && minAmountRaw !== '' && Number.isFinite(Number(minAmountRaw)) ? Number(minAmountRaw) : null;
    const maxAmount = maxAmountRaw !== null && maxAmountRaw !== '' && Number.isFinite(Number(maxAmountRaw)) ? Number(maxAmountRaw) : null;
    const sort = String(params.get('sort') || 'newest').toLowerCase();
    const format = String(params.get('format') || 'json').toLowerCase();

    // Fetch ALL receipts strictly scoped to this single assigned merchant
    const rawReceipts = await listAllEzCashReceiptsForMerchant(activeMerchant.id);

    // Date bounds in Asia/Colombo
    const now = new Date();
    const todayKey = getColomboDateKey(now);
    const yesterdayKey = shiftYmd(todayKey, -1);
    const monthPrefix = todayKey.slice(0, 7);
    const sevenDaysAgoMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;
    const thirtyDaysAgoMs = now.getTime() - 30 * 24 * 60 * 60 * 1000;

    let customStart: string | null = null;
    let customEnd: string | null = null;
    if (range === 'custom') {
      const s = isValidYmd(rawStart) ? rawStart : null;
      const e = isValidYmd(rawEnd) ? rawEnd : null;
      customStart = s || e || todayKey;
      customEnd = e || s || todayKey;
      if (customStart > customEnd) {
        const tmp = customStart;
        customStart = customEnd;
        customEnd = tmp;
      }
    }

    const filtered = rawReceipts.filter((r: EzCashApiReceipt) => {
      // Status filter
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;

      // Date filter (use claimed_at for claimed receipts if available, else created_at)
      const effectiveIso = r.claimed_at || r.created_at || r.sms_received_at;
      const effDate = new Date(effectiveIso);
      const colomboKey = getColomboDateKey(effDate);

      if (range === 'today' && colomboKey !== todayKey) return false;
      if (range === 'yesterday' && colomboKey !== yesterdayKey) return false;
      if (range === 'month' && !colomboKey.startsWith(monthPrefix)) return false;
      if (range === '7d' && effDate.getTime() < sevenDaysAgoMs) return false;
      if (range === '30d' && effDate.getTime() < thirtyDaysAgoMs) return false;
      if (range === 'custom' && customStart && customEnd) {
        if (colomboKey < customStart || colomboKey > customEnd) return false;
      }

      // Amount filters
      const amt = Number(r.amount || 0);
      if (minAmount !== null && amt < minAmount) return false;
      if (maxAmount !== null && amt > maxAmount) return false;

      // Search filter (RN, sender phone, bot reference)
      if (search) {
        const hay = `${r.trx_id || ''} ${r.sender_phone || ''} ${r.claimed_by_ref || ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }

      return true;
    });

    // Sort
    const sorted = filtered.slice().sort((a, b) => {
      const timeA = new Date(a.claimed_at || a.created_at || a.sms_received_at).getTime();
      const timeB = new Date(b.claimed_at || b.created_at || b.sms_received_at).getTime();
      const amtA = Number(a.amount || 0);
      const amtB = Number(b.amount || 0);

      if (sort === 'oldest') return timeA - timeB;
      if (sort === 'amount_desc') return amtB - amtA || timeB - timeA;
      if (sort === 'amount_asc') return amtA - amtB || timeB - timeA;
      return timeB - timeA; // newest
    });

    // Sanitized read-only receipt rows (no raw internal metadata leaked)
    const cleanReceipts = sorted.map((r) => ({
      id: r.id,
      trx_id: r.trx_id,
      amount: Math.round(Number(r.amount || 0) * 100) / 100,
      sender_phone: r.sender_phone || null,
      status: r.status,
      claimed_by_ref: r.claimed_by_ref || null,
      claimed_at: r.claimed_at || null,
      sms_received_at: r.sms_received_at || r.created_at,
      created_at: r.created_at,
    }));

    // CSV Export
    if (format === 'csv') {
      const headers = [
        'Date & Time (Asia/Colombo)',
        'RN / Transaction ID',
        'Amount (LKR)',
        'Status',
        'Sender Number',
        'Bot Reference',
      ];
      const csvLines = [
        headers.map(escapeCsvCell).join(','),
        ...cleanReceipts.map((r) =>
          [
            getColomboDateTime(r.claimed_at || r.created_at),
            r.trx_id,
            r.amount.toFixed(2),
            r.status === 'claimed' ? 'VERIFIED' : r.status.toUpperCase(),
            r.sender_phone || '-',
            r.claimed_by_ref || '-',
          ]
            .map(escapeCsvCell)
            .join(',')
        ),
      ];
      // Add UTF-8 BOM for clean Excel opening
      const csvBody = '\uFEFF' + csvLines.join('\r\n');
      const safeName = activeMerchant.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'partner';
      const filename = `ezcash-receipts-${safeName}-${todayKey}.csv`;

      return new NextResponse(csvBody, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    // KPI Summary over filtered receipts
    const verifiedRows = cleanReceipts.filter((r) => r.status === 'claimed');
    const unclaimedCount = cleanReceipts.filter((r) => r.status === 'unclaimed').length;
    const revokedCount = cleanReceipts.filter((r) => r.status === 'revoked').length;
    const verifiedVolumeLkr =
      Math.round(verifiedRows.reduce((sum, r) => sum + Number(r.amount || 0), 0) * 100) / 100;
    const avgVerifiedAmountLkr =
      verifiedRows.length > 0 ? Math.round((verifiedVolumeLkr / verifiedRows.length) * 100) / 100 : 0;

    return NextResponse.json(
      {
        success: true,
        authorized: true,
        user: { email: authUser.email, name: authUser.email },
        merchants: assignedMerchants.map(sanitizeMerchantSummary),
        activeMerchant: sanitizeMerchantSummary(activeMerchant),
        period: {
          range,
          startDate: customStart || (range === 'today' ? todayKey : range === 'yesterday' ? yesterdayKey : null),
          endDate: customEnd || (range === 'today' ? todayKey : range === 'yesterday' ? yesterdayKey : null),
        },
        summary: {
          totalCount: cleanReceipts.length,
          verifiedCount: verifiedRows.length,
          unclaimedCount,
          revokedCount,
          verifiedVolumeLkr,
          avgVerifiedAmountLkr,
        },
        receipts: cleanReceipts,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    console.error('[EzCash Portal GET Error]:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to load partner portal data.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/ezcash-portal
 * Manual eZ Cash RN Verification (Check Only / Dry Run OR Verify & Claim)
 * strictly scoped to an active, non-expired merchant assigned to the logged-in user.
 */
export async function POST(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser();
    if (!authUser) {
      return NextResponse.json(
        { success: false, message: 'Authentication required. Please log in to continue.' },
        { status: 401 }
      );
    }

    const ip = getClientIp(request.headers);
    const rl = checkRateLimit(`ezcash_portal_manual:${authUser.id}:${ip}`, 15, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          success: false,
          status: 'rate_limited',
          message: `Too many verification requests. Please wait ${rl.retryAfterSeconds}s and try again.`,
        },
        { status: 429 }
      );
    }

    const assignedMerchants = await getMerchantsByAssignedUser(authUser.id, authUser.email);
    if (assignedMerchants.length === 0) {
      return NextResponse.json(
        { success: false, status: 'forbidden', message: 'No eZ Cash API profile is assigned to your account.' },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const requestedMerchantId = String(body.merchantId || '').trim();
    const merchant = requestedMerchantId
      ? assignedMerchants.find((m) => m.id === requestedMerchantId)
      : assignedMerchants[0];

    if (!merchant) {
      return NextResponse.json(
        { success: false, status: 'forbidden', message: 'You are not authorized for the selected API profile.' },
        { status: 403 }
      );
    }

    if (merchant.allow_manual_verify === false) {
      return NextResponse.json(
        {
          success: false,
          status: 'disabled',
          message: 'Manual portal verification is disabled for your API profile. Contact Shadow Store Admin.',
        },
        { status: 403 }
      );
    }

    if (!merchant.is_active) {
      return NextResponse.json(
        { success: false, status: 'suspended', message: 'Your API profile is currently paused.' },
        { status: 403 }
      );
    }

    if (isMerchantExpired(merchant)) {
      return NextResponse.json(
        { success: false, status: 'expired', message: 'Your API subscription has expired. Please renew with Admin.' },
        { status: 403 }
      );
    }

    const rawTrxId = String(body.trxId || body.transaction_id || body.rn || '').trim();
    if (!rawTrxId || !/^[A-Za-z0-9._-]{4,64}$/.test(rawTrxId)) {
      return NextResponse.json(
        { success: false, status: 'error', message: 'Enter a valid eZ Cash RN / Transaction ID (4–64 characters).' },
        { status: 400 }
      );
    }

    const expectedAmountRaw = body.expectedAmount ?? body.expected_amount;
    const expectedAmount =
      expectedAmountRaw !== undefined && expectedAmountRaw !== null && String(expectedAmountRaw).trim() !== ''
        ? Number(expectedAmountRaw)
        : null;

    if (expectedAmount !== null && (!Number.isFinite(expectedAmount) || expectedAmount < 0)) {
      return NextResponse.json(
        { success: false, status: 'error', message: 'Expected amount must be a valid positive number.' },
        { status: 400 }
      );
    }

    const dryRun = Boolean(body.dryRun === true);
    const customRef = String(body.reference || '').trim().slice(0, 80);
    const taggedReference = customRef ? `manual:${customRef}` : `manual_portal:${authUser.email}`;

    const result = await verifyAndClaimEzCashReceipt({
      merchant,
      trxId: rawTrxId,
      expectedAmount,
      reference: taggedReference,
      dryRun,
    });

    return NextResponse.json(
      {
        ...result,
        dry_run: dryRun,
      },
      {
        status: result.status === 'error' ? 400 : 200,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  } catch (err: any) {
    console.error('[EzCash Portal Manual Verify Error]:', err);
    return NextResponse.json(
      { success: false, status: 'error', message: err?.message || 'Manual verification failed.' },
      { status: 500 }
    );
  }
}
