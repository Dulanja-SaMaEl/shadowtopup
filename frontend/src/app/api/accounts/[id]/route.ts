import { NextRequest, NextResponse } from 'next/server';
import {
  getAccountListingById,
  getAccountsConfig,
  toPublicAccountListing,
} from '@/lib/accountsStore';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const [config, listing] = await Promise.all([
      getAccountsConfig(),
      getAccountListingById(id),
    ]);

    if (!listing || listing.status === 'draft') {
      return NextResponse.json(
        { success: false, message: 'Account listing not found.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      config,
      listing: toPublicAccountListing(listing),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to load account listing.' },
      { status: 500 }
    );
  }
}
