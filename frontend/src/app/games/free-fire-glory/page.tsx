import type { Metadata } from 'next';
import { Suspense } from 'react';
import { getFFGloryConfig, toPublicGloryConfig } from '@/lib/ffGloryStore';
import { createCanonicalUrl, SITE_NAME } from '@/lib/seo';
import GloryStorefrontClient from './GloryStorefrontClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'Free Fire Guild Glory Boost Sri Lanka | Automated Bot Groups | Shadow Store',
  description:
    'Automated Free Fire Guild Glory boosting with live progress tracking and auto-stop target protection on Shadow Store Sri Lanka.',
  alternates: {
    canonical: createCanonicalUrl('/games/free-fire-glory'),
  },
  openGraph: {
    title: `Free Fire Guild Glory Boost | ${SITE_NAME}`,
    description:
      'Automated Free Fire Guild Glory boosting with live progress bar and multi-region support.',
    url: createCanonicalUrl('/games/free-fire-glory'),
    type: 'website',
    siteName: SITE_NAME,
  },
};

export default async function FreeFireGloryPage() {
  const config = await getFFGloryConfig();
  return (
    <Suspense fallback={<div className="min-h-[60vh]" />}>
      <GloryStorefrontClient initialConfig={toPublicGloryConfig(config)} />
    </Suspense>
  );
}
