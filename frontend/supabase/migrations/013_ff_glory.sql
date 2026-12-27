-- Migration 013: FFGlory Pro Automated Guild Glory Boost (Isolated Module)
-- Run in Supabase SQL Editor. The app also supports automatic pricing_settings fallback until migrated.

CREATE TABLE IF NOT EXISTS public.glory_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  customer_name TEXT,
  customer_email TEXT,
  clan_id TEXT NOT NULL,
  region TEXT NOT NULL DEFAULT 'sg',
  package_key TEXT NOT NULL,
  package_name TEXT NOT NULL,
  credit_tier TEXT NOT NULL DEFAULT 'basic' CHECK (credit_tier IN ('basic', 'premium')),
  target_glory INTEGER NOT NULL DEFAULT 0,
  start_glory INTEGER NOT NULL DEFAULT 0,
  current_glory INTEGER NOT NULL DEFAULT 0,
  ffglory_group_id TEXT,
  bot_count INTEGER NOT NULL DEFAULT 0,
  uptime TEXT,
  amount_lkr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  subtotal_lkr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  gateway_fee_lkr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  provider_cost_usd NUMERIC(12, 4) NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL,
  payment_tx_id TEXT,
  receipt_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'proof_submitted', 'running', 'completed', 'stopped', 'failed', 'refunded', 'rejected')
  ),
  auto_stop_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_polled_at TIMESTAMPTZ,
  admin_note TEXT,
  error_message TEXT,
  provider_response JSONB,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_glory_orders_status ON public.glory_orders (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_glory_orders_user ON public.glory_orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_glory_orders_group ON public.glory_orders (ffglory_group_id);
CREATE INDEX IF NOT EXISTS idx_glory_orders_tx ON public.glory_orders (payment_tx_id);

ALTER TABLE public.glory_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access glory_orders" ON public.glory_orders;
CREATE POLICY "Service role full access glory_orders"
  ON public.glory_orders FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');
