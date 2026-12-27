-- Migration 012: Free Fire Account Selling Marketplace (Isolated Module)
-- Run in Supabase SQL Editor. The app also supports automatic pricing_settings fallback until migrated.

CREATE TABLE IF NOT EXISTS public.account_listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_code TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT,
  description TEXT,
  price_lkr NUMERIC(12, 2) NOT NULL CHECK (price_lkr > 0),
  original_price_lkr NUMERIC(12, 2),
  buying_cost_lkr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  server_region TEXT NOT NULL DEFAULT 'SG',
  bind_type TEXT NOT NULL DEFAULT 'Google',
  recovery_email_status TEXT NOT NULL DEFAULT 'Clean / Changeable',
  account_level INTEGER NOT NULL DEFAULT 0,
  masked_uid TEXT,
  rank_br TEXT,
  rank_cs TEXT,
  evo_guns_count INTEGER NOT NULL DEFAULT 0,
  evo_guns_list TEXT,
  bundles_highlights TEXT,
  gun_skins_count INTEGER NOT NULL DEFAULT 0,
  badges_count INTEGER NOT NULL DEFAULT 0,
  prime_level TEXT,
  images JSONB NOT NULL DEFAULT '[]'::jsonb,
  video_url TEXT,
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'reserved', 'sold', 'draft')),
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  seller_source TEXT NOT NULL DEFAULT 'admin' CHECK (seller_source IN ('admin', 'customer_submission')),
  submission_id UUID,
  admin_notes TEXT,
  sold_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_account_listings_status ON public.account_listings (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_account_listings_featured ON public.account_listings (is_featured, status);

CREATE TABLE IF NOT EXISTS public.account_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code TEXT UNIQUE NOT NULL,
  listing_id UUID NOT NULL,
  listing_code TEXT NOT NULL,
  listing_title TEXT NOT NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  customer_name TEXT,
  customer_email TEXT,
  customer_whatsapp TEXT,
  amount_lkr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  subtotal_lkr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  gateway_fee_lkr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  buying_cost_lkr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL,
  payment_tx_id TEXT,
  receipt_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'proof_submitted', 'reserved', 'delivered', 'refunded', 'cancelled', 'rejected')
  ),
  disclaimer_accepted BOOLEAN NOT NULL DEFAULT TRUE,
  admin_note TEXT,
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_account_orders_user ON public.account_orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_account_orders_listing ON public.account_orders (listing_id, status);
CREATE INDEX IF NOT EXISTS idx_account_orders_tx ON public.account_orders (payment_tx_id);

CREATE TABLE IF NOT EXISTS public.account_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  seller_name TEXT NOT NULL,
  seller_email TEXT,
  seller_whatsapp TEXT NOT NULL,
  title TEXT NOT NULL,
  server_region TEXT NOT NULL DEFAULT 'SG',
  bind_type TEXT NOT NULL DEFAULT 'Google',
  recovery_email_status TEXT NOT NULL DEFAULT 'Clean / Changeable',
  account_level INTEGER NOT NULL DEFAULT 0,
  masked_uid TEXT,
  rank_br TEXT,
  rank_cs TEXT,
  evo_guns_count INTEGER NOT NULL DEFAULT 0,
  evo_guns_list TEXT,
  bundles_highlights TEXT,
  gun_skins_count INTEGER NOT NULL DEFAULT 0,
  prime_level TEXT,
  expected_price_lkr NUMERIC(12, 2) NOT NULL CHECK (expected_price_lkr > 0),
  notes TEXT,
  images JSONB NOT NULL DEFAULT '[]'::jsonb,
  video_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'converted')),
  converted_listing_id UUID,
  admin_feedback TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_account_submissions_status ON public.account_submissions (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_account_submissions_user ON public.account_submissions (user_id, created_at DESC);

-- Enable Row Level Security (Server API routes use service_role; direct client reads locked down)
ALTER TABLE public.account_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access account_listings" ON public.account_listings;
CREATE POLICY "Service role full access account_listings"
  ON public.account_listings FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Service role full access account_orders" ON public.account_orders;
CREATE POLICY "Service role full access account_orders"
  ON public.account_orders FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Service role full access account_submissions" ON public.account_submissions;
CREATE POLICY "Service role full access account_submissions"
  ON public.account_submissions FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');
