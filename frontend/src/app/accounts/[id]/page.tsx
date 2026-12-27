import type { Metadata } from 'next';
import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import {
  getAccountListingById,
  getAccountsConfig,
  toPublicAccountListing,
} from '@/lib/accountsStore';
import AccountDetailClient from './AccountDetailClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function generateMetadata(context: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await context.params;
  const listing = await getAccountListingById(id);
  if (!listing || listing.status === 'draft') {
    return { title: 'Account Not Found | Shadow Store' };
  }
  return {
    title: `${listing.title} (${listing.listing_code}) | Free Fire Accounts | Shadow Store`,
    description:
      listing.subtitle ||
      `Lv.${listing.account_level} ${listing.server_region} Free Fire account (${listing.bind_type} bind) — LKR ${listing.price_lkr.toLocaleString()} with Admin escrow handover.`,
  };
}

export default async function AccountDetailPage(context: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await context.params;
  const [config, listing] = await Promise.all([
    getAccountsConfig(),
    getAccountListingById(id),
  ]);

  if (!listing || listing.status === 'draft') {
    notFound();
  }

  return (
    <Suspense fallback={<div className="min-h-[60vh]" />}>
      <AccountDetailClient
        initialConfig={config}
        initialListing={toPublicAccountListing(listing)}
      />
    </Suspense>
  );
}
