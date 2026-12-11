-- =============================================================================
-- Migration 008: Isolated Free Fire Profile Likes Orders Table
-- Completely separate from `orders` and `purchase_transactions` so Diamond/Shell
-- revenue, profit margins, and shell stock endurance are NEVER affected.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.like_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  customer_name TEXT,
  customer_email TEXT,
  player_uid TEXT NOT NULL,
  player_nickname TEXT,
  package_key TEXT NOT NULL,
  package_name TEXT NOT NULL,
  order_type TEXT NOT NULL CHECK (order_type IN ('like_100', 'like_200', 'sub_100', 'sub_200')),
  likes_requested INTEGER NOT NULL DEFAULT 100,
  days INTEGER NOT NULL DEFAULT 1,
  likes_before INTEGER,
  likes_after INTEGER,
  likes_given INTEGER NOT NULL DEFAULT 0,
  amount_lkr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  subtotal_lkr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  gateway_fee_lkr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  provider_cost_usd NUMERIC(10, 4) NOT NULL DEFAULT 0,
  provider_units_charged INTEGER NOT NULL DEFAULT 0,
  provider_balance_after NUMERIC(10, 4),
  provider_sub_id TEXT,
  payment_method TEXT NOT NULL DEFAULT 'shadow_wallet',
  payment_tx_id TEXT,
  receipt_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'proof_submitted', 'completed', 'failed', 'refunded', 'rejected', 'cancelled')),
  admin_note TEXT,
  error_message TEXT,
  provider_response JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_like_orders_created_at ON public.like_orders (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_like_orders_user_id ON public.like_orders (user_id);
CREATE INDEX IF NOT EXISTS idx_like_orders_player_uid ON public.like_orders (player_uid);
CREATE INDEX IF NOT EXISTS idx_like_orders_status ON public.like_orders (status);

ALTER TABLE public.like_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own like orders" ON public.like_orders;
CREATE POLICY "Users can view own like orders"
  ON public.like_orders
  FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Service role full access to like_orders" ON public.like_orders;
CREATE POLICY "Service role full access to like_orders"
  ON public.like_orders
  FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');
