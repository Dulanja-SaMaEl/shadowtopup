import { createClient } from '@/lib/supabase/client';

export interface DatabaseOrder {
  id: string;
  raw_id: string;
  user_id: string;
  customerName: string;
  customerEmail: string;
  customerRole: 'normal' | 'silver' | 'gold';
  free_fire_player_id: string;
  package_name: string;
  totalAmount: number;
  fulfillmentStatus: 'COMPLETED' | 'PENDING' | 'REJECTED' | 'REFUNDED';
  paymentMethod: string;
  paymentReceipt: string | null;
  date: string;
  timestamp: string;
  createdAt?: string;
}

async function fetchAllClientRows(
  supabase: ReturnType<typeof createClient>,
  table: string,
  orderBy?: { column: string; ascending: boolean }
): Promise<{ data: any[]; error: any }> {
  const allRows: any[] = [];
  const pageSize = 1000;
  let from = 0;

  while (true) {
    let query = supabase
      .from(table)
      .select('*')
      .range(from, from + pageSize - 1);

    if (orderBy) {
      query = query.order(orderBy.column, { ascending: orderBy.ascending });
    }

    const { data, error } = await query;
    if (error) return { data: allRows, error };
    if (!data || data.length === 0) break;

    allRows.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }

  return { data: allRows, error: null };
}

export async function fetchDatabaseOrders(): Promise<DatabaseOrder[]> {
  try {
    const res = await fetch('/api/admin/orders', { cache: 'no-store' });
    if (res.ok) {
      const json = await res.json();
      const apiOrders = Array.isArray(json.orders)
        ? json.orders
        : Array.isArray(json.data)
          ? json.data
          : null;
      if (json.success && apiOrders) {
        return apiOrders;
      }
    }
  } catch (e) {
    console.warn('Fallback to direct orders query:', e);
  }

  const supabase = createClient();

  try {
    // 1. Fetch ALL profiles (paginated past 1,000-row cap)
    const { data: profileList } = await fetchAllClientRows(supabase, 'profiles');
    const profileMap = new Map<string, { name: string; email: string; role: 'normal' | 'silver' | 'gold' }>();
    profileList.forEach((p: any) => {
      if (p.id) {
        let role: 'normal' | 'silver' | 'gold' = 'normal';
        const rawRole = (p.role || p.reseller_tier || '').toLowerCase();
        if (rawRole.includes('gold')) role = 'gold';
        else if (rawRole.includes('silver') || rawRole.includes('reseller')) role = 'silver';

        profileMap.set(p.id, {
          name: p.name || p.email?.split('@')[0] || 'Customer',
          email: p.email || '',
          role,
        });
      }
    });

    // 2. Fetch ALL orders (paginated past 1,000-row cap)
    const { data: ordersRows, error: ordersErr } = await fetchAllClientRows(
      supabase,
      'orders',
      { column: 'created_at', ascending: false }
    );
    if (ordersErr) console.warn('Supabase orders query note:', ordersErr.message);

    // Only fall back to purchase_transactions if orders table returned zero rows
    // (avoid double-counting because purchase_transactions uses distinct UUIDs from orders)
    let activeRows = ordersRows;
    if (activeRows.length === 0) {
      const { data: txRows, error: txErr } = await fetchAllClientRows(
        supabase,
        'purchase_transactions',
        { column: 'created_at', ascending: false }
      );
      if (txErr) console.warn('Supabase tx query note:', txErr.message);
      activeRows = txRows;
    }

    if (activeRows.length > 0) {
      return activeRows.map((row: any) => {
        const rawStatus = (row.status || 'pending').toLowerCase();
        const noteLower = String(row.admin_note || '').toLowerCase();
        const noteIndicatesRefund =
          noteLower.includes('auto-refunded to shadow wallet') ||
          noteLower.includes('admin refunded') ||
          noteLower.includes('auto-credited to customer shadow wallet') ||
          noteLower.includes('credited to shadow wallet');
        const isCompleted = ['completed', 'success', 'verified'].includes(rawStatus);
        const isRefunded = ['refunded', 'refund'].includes(rawStatus) || (rawStatus === 'rejected' && noteIndicatesRefund);
        const isRejected = !isRefunded && ['rejected', 'failed'].includes(rawStatus);
        const normStatus = isCompleted ? 'COMPLETED' : isRefunded ? 'REFUNDED' : isRejected ? 'REJECTED' : 'PENDING';

        const userProf = row.user_id ? profileMap.get(row.user_id) : null;
        const cName = userProf?.name || 'Customer Account';
        const cEmail = userProf?.email || 'user@shadowstorelk.com';
        const cRole = userProf?.role || (row.user_role === 'gold' ? 'gold' : row.user_role === 'silver' ? 'silver' : 'normal');
        const createdDate = new Date(row.created_at || Date.now());

        return {
          id: `#${(row.id || '').substring(0, 4).toUpperCase()}`,
          raw_id: row.id,
          user_id: row.user_id || '',
          customerName: cName,
          customerEmail: cEmail,
          customerRole: cRole,
          free_fire_player_id: row.free_fire_player_id || '8777843685',
          package_name: row.package_name || 'Free Fire Diamonds',
          totalAmount: Number(row.total_amount ?? row.price_paid ?? 0),
          fulfillmentStatus: normStatus as any,
          paymentMethod: row.payment_method === 'ez_cash' ? 'DIALOG EZ CASH' : (row.payment_method || 'BANK TRANSFER').toUpperCase(),
          paymentReceipt: row.receipt_path || row.receipt_url || null,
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
    }
  } catch (err) {
    console.error('Error fetching database orders:', err);
  }

  // Strict Database Only - Return empty array if database is truly empty
  return [];
}

export async function updateDatabaseOrderStatus(
  rawId: string,
  status: 'COMPLETED' | 'PENDING' | 'REJECTED' | 'REFUNDED',
  shortId?: string,
  autoFulfill: boolean = true,
  playerUid?: string
): Promise<{ success: boolean; message?: string }> {
  try {
    const res = await fetch('/api/admin/orders/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId: rawId, shortId, status, autoFulfill, playerUid }),
    });
    const json = await res.json();
    return { success: Boolean(json.success), message: json.message };
  } catch (err: any) {
    console.error('Error updating order status in database:', err);
    return { success: false, message: err?.message || 'Network error updating order status' };
  }
}

export async function updateDatabaseOrderReceipt(rawId: string, receiptUrl: string, shortId?: string): Promise<boolean> {
  try {
    const res = await fetch('/api/orders/upload-receipt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId: rawId, shortId, receiptUrl }),
    });
    const json = await res.json();
    return Boolean(json.success);
  } catch (err) {
    console.error('Error updating order receipt in database:', err);
    return false;
  }
}
