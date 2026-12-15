-- ============================================================================
-- Migration 009: Isolated Multi-Tenant eZ Cash Auto-Verification Partner API
-- Completely separate from Shadow Store's own eZ Cash (0765604635),
-- orders, wallet_transactions, packages, and like_orders tables.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.ezcash_api_merchants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  owner_contact TEXT,
  ezcash_number TEXT,
  api_key TEXT NOT NULL UNIQUE,
  ingest_token TEXT NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  source_mode TEXT NOT NULL DEFAULT 'shared_site_feed' CHECK (source_mode IN ('shared_site_feed', 'sms_forwarder')),
  allow_any_sender BOOLEAN NOT NULL DEFAULT FALSE,
  monthly_fee_lkr NUMERIC(12, 2) NOT NULL DEFAULT 2500,
  expires_at TIMESTAMPTZ,
  total_ingested INTEGER NOT NULL DEFAULT 0,
  total_verified INTEGER NOT NULL DEFAULT 0,
  last_sms_at TIMESTAMPTZ,
  last_verify_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.ezcash_api_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES public.ezcash_api_merchants(id) ON DELETE CASCADE,
  trx_id TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  sender_phone TEXT,
  sms_sender TEXT,
  raw_message TEXT,
  sms_received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'unclaimed' CHECK (status IN ('unclaimed', 'claimed', 'revoked')),
  claimed_at TIMESTAMPTZ,
  claimed_by_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_ezcash_api_receipts_merchant_trx UNIQUE (merchant_id, trx_id)
);

CREATE INDEX IF NOT EXISTS idx_ezcash_api_merchants_api_key
  ON public.ezcash_api_merchants (api_key);

CREATE INDEX IF NOT EXISTS idx_ezcash_api_merchants_ingest_token
  ON public.ezcash_api_merchants (ingest_token);

CREATE INDEX IF NOT EXISTS idx_ezcash_api_receipts_merchant_created
  ON public.ezcash_api_receipts (merchant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ezcash_api_receipts_merchant_trx
  ON public.ezcash_api_receipts (merchant_id, trx_id);

-- Strict Row-Level Security: only server-side service_role can read/write
ALTER TABLE public.ezcash_api_merchants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ezcash_api_receipts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_role_all_ezcash_api_merchants" ON public.ezcash_api_merchants;
CREATE POLICY "service_role_all_ezcash_api_merchants"
  ON public.ezcash_api_merchants
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_ezcash_api_receipts" ON public.ezcash_api_receipts;
CREATE POLICY "service_role_all_ezcash_api_receipts"
  ON public.ezcash_api_receipts
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

-- Safe upgrade if migration 009 was already run before source_mode was added
ALTER TABLE public.ezcash_api_merchants
  ADD COLUMN IF NOT EXISTS source_mode TEXT NOT NULL DEFAULT 'shared_site_feed';
