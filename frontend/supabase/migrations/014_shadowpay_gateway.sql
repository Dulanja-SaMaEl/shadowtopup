-- Migration 014: ShadowPay LK Gateway (Own eZ Cash + All Sri Lankan Banks Auto-Verification)
-- Run in Supabase SQL Editor. All stores also include automatic pricing_settings fallback until migrated.

-- 1. Extend ezcash_api_merchants with subscription channel plan & manual verify column
ALTER TABLE IF EXISTS public.ezcash_api_merchants
  ADD COLUMN IF NOT EXISTS plan_channels TEXT NOT NULL DEFAULT 'both'
    CHECK (plan_channels IN ('ezcash_only', 'bank_only', 'both')),
  ADD COLUMN IF NOT EXISTS allow_manual_verify BOOLEAN NOT NULL DEFAULT TRUE;

-- 2. Paired Android Devices running the ShadowPay LK APK
CREATE TABLE IF NOT EXISTS public.gateway_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  device_name TEXT NOT NULL DEFAULT 'Android Device',
  device_model TEXT,
  android_version TEXT,
  app_version TEXT,
  device_token_hash TEXT UNIQUE NOT NULL,
  device_secret TEXT NOT NULL,
  enabled_ezcash BOOLEAN NOT NULL DEFAULT TRUE,
  enabled_bank BOOLEAN NOT NULL DEFAULT TRUE,
  battery_percent INTEGER,
  is_charging BOOLEAN NOT NULL DEFAULT FALSE,
  network_type TEXT,
  total_synced INTEGER NOT NULL DEFAULT 0,
  last_heartbeat_at TIMESTAMPTZ,
  last_sync_at TIMESTAMPTZ,
  is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_gateway_devices_merchant ON public.gateway_devices (merchant_id, is_revoked);
CREATE INDEX IF NOT EXISTS idx_gateway_devices_token ON public.gateway_devices (device_token_hash);

-- 3. Active Bank Transfer Payment Intents (Reference Code + Unique Sub-Amount matching, zero slip required)
CREATE TABLE IF NOT EXISTS public.bank_payment_intents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL,
  reference_code TEXT NOT NULL,
  base_amount_lkr NUMERIC(12, 2) NOT NULL CHECK (base_amount_lkr > 0),
  expected_amount_lkr NUMERIC(12, 2) NOT NULL CHECK (expected_amount_lkr > 0),
  bank_hint TEXT,
  external_ref TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'matched', 'expired', 'cancelled')),
  matched_receipt_id UUID,
  matched_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (merchant_id, reference_code)
);

CREATE INDEX IF NOT EXISTS idx_bank_intents_active ON public.bank_payment_intents (merchant_id, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_bank_intents_amount ON public.bank_payment_intents (merchant_id, expected_amount_lkr, status);

-- 4. Permanent Multi-Tenant Incoming Bank Transfer Credit Receipts (Never expires after 2h!)
CREATE TABLE IF NOT EXISTS public.bank_payment_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL,
  device_id UUID,
  dedupe_hash TEXT NOT NULL,
  bank_code TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  reference_code TEXT,
  bank_tx_ref TEXT,
  account_last4 TEXT,
  sender_name TEXT,
  sms_sender TEXT NOT NULL,
  source_channel TEXT NOT NULL DEFAULT 'sms' CHECK (source_channel IN ('sms', 'notification', 'manual')),
  sanitized_message TEXT,
  sms_received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'unclaimed' CHECK (status IN ('unclaimed', 'claimed', 'revoked')),
  claimed_at TIMESTAMPTZ,
  claimed_by_ref TEXT,
  matched_intent_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (merchant_id, dedupe_hash)
);

CREATE INDEX IF NOT EXISTS idx_bank_receipts_merchant_status ON public.bank_payment_receipts (merchant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bank_receipts_ref ON public.bank_payment_receipts (merchant_id, reference_code);
CREATE INDEX IF NOT EXISTS idx_bank_receipts_amount ON public.bank_payment_receipts (merchant_id, amount, status);

-- Enable RLS (All API routes use service_role; direct anon client access locked down)
ALTER TABLE public.gateway_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_payment_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_payment_receipts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access gateway_devices" ON public.gateway_devices;
CREATE POLICY "Service role full access gateway_devices"
  ON public.gateway_devices FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Service role full access bank_payment_intents" ON public.bank_payment_intents;
CREATE POLICY "Service role full access bank_payment_intents"
  ON public.bank_payment_intents FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Service role full access bank_payment_receipts" ON public.bank_payment_receipts;
CREATE POLICY "Service role full access bank_payment_receipts"
  ON public.bank_payment_receipts FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');
