-- ============================================================================
-- Migration 010: Multi-Region Shell Accounts (MY & SG) + Per-Account Base Pricing
-- Adds shell_region ('MY' | 'SG'), buying_shell_amount, and buying_base_price
-- to public.shell_accounts so every shell account tracks its own buying pack
-- size, base cost (LKR), unit shell cost, and UC Bot routing code:
--   MY -> code: 'lkshell'   (Weekly Lite = 18 shells)
--   SG -> code: 'lksgshell' (Weekly Lite = 14 shells)
-- ============================================================================

ALTER TABLE public.shell_accounts
  ADD COLUMN IF NOT EXISTS shell_region TEXT NOT NULL DEFAULT 'MY';

ALTER TABLE public.shell_accounts
  ADD COLUMN IF NOT EXISTS buying_shell_amount INTEGER NOT NULL DEFAULT 1300;

ALTER TABLE public.shell_accounts
  ADD COLUMN IF NOT EXISTS buying_base_price NUMERIC(12, 2) NOT NULL DEFAULT 3380.00;

ALTER TABLE public.shell_accounts
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.shell_accounts
  ADD COLUMN IF NOT EXISTS notes TEXT;

-- Ensure existing rows have clean positive defaults
UPDATE public.shell_accounts
SET
  shell_region = COALESCE(NULLIF(UPPER(shell_region), ''), 'MY'),
  buying_shell_amount = CASE WHEN buying_shell_amount IS NULL OR buying_shell_amount <= 0 THEN 1300 ELSE buying_shell_amount END,
  buying_base_price = CASE WHEN buying_base_price IS NULL OR buying_base_price < 0 THEN 3380.00 ELSE buying_base_price END;

-- Safe check constraint for shell_region
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_shell_accounts_region'
  ) THEN
    ALTER TABLE public.shell_accounts
      ADD CONSTRAINT chk_shell_accounts_region CHECK (shell_region IN ('MY', 'SG'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_shell_accounts_region_active
  ON public.shell_accounts (shell_region, is_active, is_main);
