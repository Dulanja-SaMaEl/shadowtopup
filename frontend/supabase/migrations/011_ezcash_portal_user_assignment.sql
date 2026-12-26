-- Migration 011: Link Shadow Store site user accounts to eZ Cash Partner API merchants
-- Enables customer-only read-only Partner Portal (/ezcash-portal) via normal Shadow Store login.

ALTER TABLE public.ezcash_api_merchants
  ADD COLUMN IF NOT EXISTS assigned_user_id UUID NULL,
  ADD COLUMN IF NOT EXISTS assigned_user_email TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_ezcash_api_merchants_assigned_user_id
  ON public.ezcash_api_merchants (assigned_user_id);

CREATE INDEX IF NOT EXISTS idx_ezcash_api_merchants_assigned_user_email
  ON public.ezcash_api_merchants (LOWER(assigned_user_email));
