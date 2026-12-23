import { NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { OFFICIAL_GARENA_PACKAGES } from '@/lib/garenaPackages';
import {
  isWeeklyLitePackage,
  isWeeklyLiteUnderMaintenance,
  loadEnrichedShellAccounts,
  readPackageShellRoutingMap,
  WEEKLY_LITE_MAINTENANCE_MESSAGE,
} from '@/lib/shellRouting';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export { OFFICIAL_GARENA_PACKAGES };

export async function GET() {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    let rawPackages: any[] = [];
    let source = 'database';
    let weeklyLiteUnderMaintenance = true;

    if (!supabaseUrl || !supabaseServiceKey || supabaseUrl.includes('your-supabase-project')) {
      return NextResponse.json(
        { success: false, message: 'Database configuration missing', packages: [] },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const adminSupabase = createAdminClient(supabaseUrl, supabaseServiceKey);
    const [{ data, error }, shellAccounts, routingMap] = await Promise.all([
      adminSupabase
        .from('packages')
        .select('*')
        .eq('is_active', true)
        .order('shell_cost', { ascending: true }),
      loadEnrichedShellAccounts(adminSupabase),
      readPackageShellRoutingMap(adminSupabase),
    ]);

    if (error) {
      console.error('Error fetching packages from DB:', error);
      return NextResponse.json(
        { success: false, message: 'Failed to load live packages from database', packages: [] },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    weeklyLiteUnderMaintenance = isWeeklyLiteUnderMaintenance(shellAccounts, routingMap);
    rawPackages = data || [];

    const packages = rawPackages.map((pkg: any) => {
      if (weeklyLiteUnderMaintenance && isWeeklyLitePackage(pkg.package_name || pkg.package_code)) {
        return {
          ...pkg,
          under_maintenance: true,
          maintenance_message: WEEKLY_LITE_MAINTENANCE_MESSAGE,
        };
      }
      return {
        ...pkg,
        under_maintenance: false,
      };
    });

    return NextResponse.json(
      { success: true, packages, source, weeklyLiteUnderMaintenance },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
    );
  } catch (err: any) {
    console.error('Error fetching packages from DB:', err);
    return NextResponse.json(
      {
        success: false,
        packages: [],
        message: 'Unable to load live packages right now. Please refresh.',
      },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
