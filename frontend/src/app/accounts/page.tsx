import type { Metadata } from 'next';
import {
  getAccountsConfig,
  listAccountListings,
  toPublicAccountListing,
} from '@/lib/accountsStore';
import { createCanonicalUrl, SITE_NAME } from '@/lib/seo';
import AccountsStorefrontClient from './AccountsStorefrontClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'Free Fire Accounts Marketplace Sri Lanka | Verified Escrow | Shadow Store',
  description:
    'Browse verified Free Fire accounts in Sri Lanka with screenshots, Evo guns, rare bundles, and safe Admin WhatsApp escrow handover on Shadow Store.',
  alternates: {
    canonical: createCanonicalUrl('/accounts'),
  },
  openGraph: {
    title: `Free Fire Accounts Marketplace | ${SITE_NAME}`,
    description:
      'Verified Free Fire accounts with live escrow handover, clean bind status, and instant WhatsApp support.',
    url: createCanonicalUrl('/accounts'),
    type: 'website',
    siteName: SITE_NAME,
  },
};

export default async function AccountsMarketplacePage() {
  const config = await getAccountsConfig();
  const rawListings = await listAccountListings({
    includeDrafts: false,
    includeSold: config.showSoldListings,
  });

  return (
    <AccountsStorefrontClient
      initialConfig={config}
      initialListings={rawListings.map(toPublicAccountListing)}
    />
  );
}
