import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { requireAdmin } from '@/lib/authGuard';

function getAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  if (!supabaseUrl || !supabaseServiceKey) {
    throw new Error('Missing Supabase Service Role Key');
  }
  return createAdminClient(supabaseUrl, supabaseServiceKey);
}

export async function GET(request: NextRequest) {
  try {
    const adminUser = await requireAdmin();
    if (!adminUser) {
      return NextResponse.json({ success: false, message: 'Unauthorized: Admin privileges required' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search') || '';

    const adminSupabase = getAdminClient();

    let query = adminSupabase
      .from('profiles')
      .select('id, name, email, role, banned_at, wallet_balance, store_name, reseller_status, created_at')
      .order('created_at', { ascending: false });

    if (search.trim()) {
      query = query.or(`name.ilike.%${search.trim()}%,email.ilike.%${search.trim()}%`);
    }

    const { data: profiles, error } = await query;
    if (error) throw error;

    const sanitizedUsers = (profiles || []).map((u) => ({
      id: u.id,
      name: u.name || 'User Account',
      email: u.email || 'user@demo.com',
      role: (u.role || 'normal').toUpperCase(),
      status: u.banned_at ? 'BANNED' : 'ACTIVE',
      joined: new Date(u.created_at || Date.now()).toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }),
      wallet_balance: parseFloat(u.wallet_balance || 0),
      store_name: u.store_name,
      reseller_status: u.reseller_status,
    }));

    return NextResponse.json({ success: true, users: sanitizedUsers });
  } catch (err: any) {
    console.error('Error fetching admin users:', err);
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}
