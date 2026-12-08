import { NextRequest, NextResponse } from 'next/server';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { requireAdmin } from '@/lib/authGuard';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * Fetches every row from a Supabase table in 1,000-row pages so PostgREST's
 * default 1,000-row limit never silently truncates admin order totals or user maps.
 */
async function fetchAllRows(
  supabase: SupabaseClient,
  table: string,
  selectColumns: string,
  orderBy?: { column: string; ascending: boolean }
): Promise<{ data: any[]; error: any }> {
  const allRows: any[] = [];
  const pageSize = 1000;
  let from = 0;

  while (true) {
    let query = supabase
      .from(table)
      .select(selectColumns)
      .range(from, from + pageSize - 1);

    if (orderBy) {
      query = query.order(orderBy.column, { ascending: orderBy.ascending });
    }

    const { data, error } = await query;
    if (error) {
      return { data: allRows, error };
    }
    if (!data || data.length === 0) break;

    allRows.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }

  return { data: allRows, error: null };
}

export async function GET(request: NextRequest) {
  void request;
  try {
    const adminUser = await requireAdmin();
    if (!adminUser) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: Admin privileges required' },
        { status: 403 }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

    if (!supabaseUrl || !supabaseServiceKey) {
      return NextResponse.json(
        { success: false, message: 'Server configuration missing service keys' },
        { status: 500 }
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

    // 1. Fetch ALL profiles (paginated past 1,000-row limit)
    const { data: profileList } = await fetchAllRows(
      supabaseAdmin,
      'profiles',
      'id, name, email, role'
    );
    const profileMap = new Map<
      string,
      { name: string; email: string; role: 'normal' | 'silver' | 'gold' }
    >();
    profileList.forEach((p: any) => {
      if (p.id) {
        let role: 'normal' | 'silver' | 'gold' = 'normal';
        const rawRole = String(p.role || p.reseller_tier || '').toLowerCase();
        if (rawRole.includes('gold')) role = 'gold';
        else if (rawRole.includes('silver') || rawRole.includes('reseller')) role = 'silver';

        profileMap.set(p.id, {
          name: p.name || p.email?.split('@')[0] || 'Customer',
          email: p.email || '',
          role,
        });
      }
    });

    // 2. Fetch ALL orders (paginated past Supabase's 1,000-row PostgREST cap)
    const { data: ordersRows, error: ordersErr } = await fetchAllRows(
      supabaseAdmin,
      'orders',
      '*',
      { column: 'created_at', ascending: false }
    );
    if (ordersErr) console.warn('Supabase orders query note:', ordersErr.message);

    let activeRows = ordersRows;
    if (activeRows.length === 0) {
      const { data: txRows, error: txErr } = await fetchAllRows(
        supabaseAdmin,
        'purchase_transactions',
        '*',
        { column: 'created_at', ascending: false }
      );
      if (txErr) console.warn('Supabase tx query note:', txErr.message);
      activeRows = txRows;
    }

    const mappedOrders = activeRows.map((row: any) => {
      const rawStatus = String(row.status || 'pending').toLowerCase();
      const noteLower = String(row.admin_note || '').toLowerCase();
      const noteIndicatesRefund =
        noteLower.includes('auto-refunded to shadow wallet') ||
        noteLower.includes('admin refunded') ||
        noteLower.includes('auto-credited to customer shadow wallet') ||
        noteLower.includes('credited to shadow wallet');

      const isCompleted = ['completed', 'success', 'verified'].includes(rawStatus);
      const isRefunded =
        ['refunded', 'refund'].includes(rawStatus) ||
        (rawStatus === 'rejected' && noteIndicatesRefund);
      const isRejected = !isRefunded && ['rejected', 'failed'].includes(rawStatus);

      const receiptUrl =
        row.receipt_path || row.receipt_url || row.payment_receipt || row.receipt || null;
      const isProofSubmitted =
        Boolean(receiptUrl) || rawStatus.includes('proof') || rawStatus.includes('submit');

      const normStatus = isCompleted
        ? 'COMPLETED'
        : isRefunded
          ? 'REFUNDED'
          : isRejected
            ? 'REJECTED'
            : isProofSubmitted
              ? 'PROOF SUBMITTED'
              : 'PENDING';

      const userProf = row.user_id ? profileMap.get(row.user_id) : null;
      const cName = userProf?.name || 'Customer Account';
      const cEmail = userProf?.email || 'user@shadowstorelk.com';
      const cRole =
        userProf?.role ||
        (row.user_role === 'gold'
          ? 'gold'
          : row.user_role === 'silver'
            ? 'silver'
            : 'normal');

      let displayPkg = row.package_name || 'Free Fire Diamonds';
      if (typeof displayPkg === 'string' && displayPkg.startsWith('Cart (') && row.admin_note) {
        try {
          const match = row.admin_note.match(/Cart:\s*(\[\{.*?\}\])/);
          if (match && match[1]) {
            const parsed = JSON.parse(match[1]);
            if (Array.isArray(parsed) && parsed.length > 0) {
              displayPkg = parsed
                .map((p: any) => p.packageName || p.name)
                .filter(Boolean)
                .join(', ');
            }
          }
        } catch {}
      }

      const createdDate = new Date(row.created_at || Date.now());

      return {
        id: `#${(row.id || '').substring(0, 4).toUpperCase()}`,
        raw_id: row.id,
        user_id: row.user_id || '',
        customerName: cName,
        customerEmail: cEmail,
        customerRole: cRole,
        free_fire_player_id: row.free_fire_player_id || '8777843685',
        package_name: displayPkg,
        totalAmount: Number(row.total_amount ?? row.price_paid ?? 0),
        fulfillmentStatus: normStatus,
        paymentMethod:
          row.payment_method === 'ez_cash'
            ? 'DIALOG EZ CASH'
            : (row.payment_method || 'BANK TRANSFER').toUpperCase(),
        paymentReceipt: receiptUrl,
        date: createdDate.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          timeZone: 'Asia/Colombo',
        }),
        timestamp: createdDate.toLocaleString('en-US', { timeZone: 'Asia/Colombo' }),
        createdAt: row.created_at || createdDate.toISOString(),
      };
    });

    return NextResponse.json(
      {
        success: true,
        totalCount: mappedOrders.length,
        data: mappedOrders,
        orders: mappedOrders,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err.message },
      { status: 500 }
    );
  }
}
