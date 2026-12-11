import { Suspense } from 'react';
import type { Metadata } from 'next';
import { getFFLikesConfig } from '@/lib/ffLikesStore';
import { SITE_NAME, createCanonicalUrl } from '@/lib/seo';
import LikesStorefrontClient from './LikesStorefrontClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: `Free Fire Profile Likes | Instant Boost & Daily Subscriptions | ${SITE_NAME}`,
  description:
    'Boost your Garena Free Fire profile likes with instant 100 / 200 Likes packs and automated 7-day or 30-day daily subscriptions on Shadow Store Sri Lanka.',
  alternates: {
    canonical: createCanonicalUrl('/games/free-fire-likes'),
  },
};

export default async function FreeFireLikesPage() {
  const config = await getFFLikesConfig();

  const publicConfig = {
    customerEnabled: config.customerEnabled,
    comingSoonTitle: config.comingSoonTitle,
    comingSoonMessage: config.comingSoonMessage,
    packages: config.packages.filter((p) => p.isActive),
  };

  return (
    <Suspense fallback={<div className="min-h-[50vh]" />}>
      <LikesStorefrontClient initialConfig={publicConfig} />
    </Suspense>
  );
}
