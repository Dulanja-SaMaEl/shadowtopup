import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';

export async function middleware(request: NextRequest) {
  // Handle CORS preflight requests with origin validation
  if (request.method === 'OPTIONS') {
    const origin = request.headers.get('origin') || '';
    const isAllowedOrigin =
      origin.includes('shadowstorelk.com') ||
      origin.includes('shadowtopup') ||
      origin.includes('localhost') ||
      origin.includes('127.0.0.1');

    return new NextResponse(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': isAllowedOrigin ? origin : 'https://www.shadowstorelk.com',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-sync-secret',
        'Access-Control-Max-Age': '86400',
        'Vary': 'Origin',
      },
    });
  }

  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return response;
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      get(name: string) {
        return request.cookies.get(name)?.value;
      },
      set(name: string, value: string, options: CookieOptions) {
        request.cookies.set({ name, value, ...options });
        response = NextResponse.next({
          request: {
            headers: request.headers,
          },
        });
        response.cookies.set({ name, value, ...options });
      },
      remove(name: string, options: CookieOptions) {
        request.cookies.set({ name, value: '', ...options });
        response = NextResponse.next({
          request: {
            headers: request.headers,
          },
        });
        response.cookies.set({ name, value: '', ...options });
      },
    },
  });

  const { data: authData } = await supabase.auth.getUser();
  const user = authData?.user;
  const path = request.nextUrl.pathname;

  // Intercept banned users from active sessions
  if (user) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('role, is_banned, banned_at')
      .eq('id', user.id)
      .maybeSingle();

    if (profile?.is_banned || profile?.banned_at) {
      if (path.startsWith('/api/')) {
        return NextResponse.json(
          { success: false, message: 'Your account has been banned.' },
          { status: 403 }
        );
      }
      if (path.startsWith('/dashboard') || path.startsWith('/admin') || path.startsWith('/ezcash-portal')) {
        const bannedRedirect = NextResponse.redirect(new URL('/login?error=banned', request.url));
        bannedRedirect.cookies.set('active_session_email', '', { maxAge: 0, path: '/' });
        return bannedRedirect;
      }
    }
  }

  // Protect /api/admin API routes
  if (path.startsWith('/api/admin')) {
    // Allow external sync endpoint if valid sync secret is provided
    if (path === '/api/admin/shell-accounts/sync') {
      const secretHeader = request.headers.get('x-sync-secret') || '';
      const authHeader = request.headers.get('authorization') || '';
      const token = secretHeader || (authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '');
      const validSecret = (process.env.GARENA_SYNC_SECRET || process.env.UC_BOT_API_KEY || '').trim();
      if (validSecret && token && token === validSecret) {
        return response;
      }
    }

    if (!user) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: Authentication required' },
        { status: 401 }
      );
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .maybeSingle();

    const isUserAdmin =
      profile?.role === 'admin' ||
      user.email === 'admin@shadowstorelk.com' ||
      user.email === 'admin@shadowtopup.com' ||
      user.email === 'adminshadowstorelk.com@gmail.com';

    if (!isUserAdmin) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Admin privileges required' },
        { status: 403 }
      );
    }
  }

  // Protect /dashboard & /ezcash-portal
  if (path.startsWith('/dashboard') || path.startsWith('/ezcash-portal')) {
    if (!user) {
      return NextResponse.redirect(new URL('/login', request.url));
    }
  }

  // Protect /admin routes
  if (path.startsWith('/admin')) {
    if (!user) {
      return NextResponse.redirect(new URL('/login', request.url));
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .maybeSingle();

    const isUserAdmin =
      profile?.role === 'admin' ||
      user.email === 'admin@shadowstorelk.com' ||
      user.email === 'admin@shadowtopup.com' ||
      user.email === 'adminshadowstorelk.com@gmail.com';

    if (!isUserAdmin) {
      return NextResponse.redirect(new URL('/dashboard', request.url));
    }
  }

  return response;
}

export const config = {
  matcher: ['/dashboard/:path*', '/ezcash-portal/:path*', '/admin/:path*', '/api/admin/:path*'],
};
