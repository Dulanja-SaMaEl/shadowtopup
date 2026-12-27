import { NextRequest, NextResponse } from 'next/server';
import {
  getAccountsConfig,
  listAccountListings,
  toPublicAccountListing,
} from '@/lib/accountsStore';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const config = await getAccountsConfig();
    const { searchParams } = new URL(request.url);
    const server = searchParams.get('server')?.trim().toUpperCase() || '';
    const bind = searchParams.get('bind')?.trim().toLowerCase() || '';
    const status = searchParams.get('status')?.trim().toLowerCase() || '';
    const sort = searchParams.get('sort')?.trim() || 'featured';
    const q = searchParams.get('q')?.trim().toLowerCase() || '';

    const rawListings = await listAccountListings({
      includeDrafts: false,
      includeSold: config.showSoldListings,
    });

    let listings = rawListings.map(toPublicAccountListing);

    if (server && server !== 'ALL') {
      listings = listings.filter((l) => l.server_region.toUpperCase() === server);
    }
    if (bind && bind !== 'all') {
      listings = listings.filter((l) => l.bind_type.toLowerCase().includes(bind));
    }
    if (status && status !== 'all') {
      listings = listings.filter((l) => l.status === status);
    }
    if (q) {
      listings = listings.filter(
        (l) =>
          l.title.toLowerCase().includes(q) ||
          l.listing_code.toLowerCase().includes(q) ||
          (l.evo_guns_list || '').toLowerCase().includes(q) ||
          (l.bundles_highlights || '').toLowerCase().includes(q) ||
          (l.description || '').toLowerCase().includes(q)
      );
    }

    if (sort === 'price_asc') {
      listings.sort((a, b) => a.price_lkr - b.price_lkr);
    } else if (sort === 'price_desc') {
      listings.sort((a, b) => b.price_lkr - a.price_lkr);
    } else if (sort === 'level_desc') {
      listings.sort((a, b) => b.account_level - a.account_level);
    }

    return NextResponse.json({
      success: true,
      config,
      listings,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to load account listings.' },
      { status: 500 }
    );
  }
}
