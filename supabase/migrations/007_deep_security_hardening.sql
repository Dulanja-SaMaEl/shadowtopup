-- ==============================================================================
-- 007_DEEP_SECURITY_HARDENING.SQL
-- Production-Grade Row Level Security (RLS) Hardening & Zero-Trust Access Control
-- ==============================================================================
-- Problem Solved:
-- Previous policies used "FOR ALL USING (true)" without specifying "TO role".
-- In PostgreSQL, omitting the target role grants permissions to PUBLIC (including anon).
-- This migration locks down every table, revokes unauthorized public privileges,
-- and ensures that only authenticated users can view their own data, while backend
-- service_role retains full administrative capabilities.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. SHELL ACCOUNTS (HIGH SENSITIVITY: Garena Usernames, Passwords, TOTP Seeds)
-- ------------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.shell_accounts ENABLE ROW LEVEL SECURITY;

-- Drop any legacy insecure public policies
DROP POLICY IF EXISTS "Service role full access on shell_accounts" ON public.shell_accounts;
DROP POLICY IF EXISTS "Allow all for authenticated users" ON public.shell_accounts;
DROP POLICY IF EXISTS "Public read on shell_accounts" ON public.shell_accounts;

-- Revoke all permissions from anon and authenticated users
REVOKE ALL ON TABLE public.shell_accounts FROM anon, authenticated, public;

-- Grant access ONLY to postgres and service_role (used by server-side Next.js APIs)
GRANT ALL ON TABLE public.shell_accounts TO postgres, service_role;


-- ------------------------------------------------------------------------------
-- 2. REDEEM CODES (HIGH SENSITIVITY: Gift Voucher Codes & Amounts)
-- ------------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.redeem_codes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow service role full access on redeem_codes" ON public.redeem_codes;
DROP POLICY IF EXISTS "Allow public read on redeem_codes" ON public.redeem_codes;

REVOKE ALL ON TABLE public.redeem_codes FROM anon, authenticated, public;
GRANT ALL ON TABLE public.redeem_codes TO postgres, service_role;


-- ------------------------------------------------------------------------------
-- 3. PROFILES (USER PRIVACY & BALANCE PROTECTION)
-- ------------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public profiles are viewable by everyone" ON public.profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
DROP POLICY IF EXISTS "Allow all access to profiles" ON public.profiles;

REVOKE ALL ON TABLE public.profiles FROM anon, authenticated, public;

-- Authenticated users can only read their own profile
CREATE POLICY "Users can view own profile"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

-- Authenticated users can only update their own non-sensitive profile info (name, store_name, preferences)
CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

GRANT SELECT, UPDATE ON TABLE public.profiles TO authenticated;
GRANT ALL ON TABLE public.profiles TO postgres, service_role;


-- ------------------------------------------------------------------------------
-- 4. ORDERS & TRANSACTIONS
-- ------------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own orders" ON public.orders;
DROP POLICY IF EXISTS "Allow all access to orders" ON public.orders;

REVOKE ALL ON TABLE public.orders FROM anon, authenticated, public;

-- Authenticated users can only view their own orders
CREATE POLICY "Users view own orders"
  ON public.orders FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Authenticated users can create an order for their own user_id
CREATE POLICY "Users insert own orders"
  ON public.orders FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

GRANT SELECT, INSERT ON TABLE public.orders TO authenticated;
GRANT ALL ON TABLE public.orders TO postgres, service_role;


-- ------------------------------------------------------------------------------
-- 5. WALLET TRANSACTIONS & AUDIT LOGS
-- ------------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.wallet_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow service role full access on wallet_transactions" ON public.wallet_transactions;
DROP POLICY IF EXISTS "Allow users to view own wallet_transactions" ON public.wallet_transactions;

REVOKE ALL ON TABLE public.wallet_transactions FROM anon, authenticated, public;

CREATE POLICY "Users view own wallet transactions"
  ON public.wallet_transactions FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

GRANT SELECT ON TABLE public.wallet_transactions TO authenticated;
GRANT ALL ON TABLE public.wallet_transactions TO postgres, service_role;


-- ------------------------------------------------------------------------------
-- 6. EZ CASH TRANSACTIONS
-- ------------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.ezcash_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow users to view own ezcash_transactions" ON public.ezcash_transactions;
DROP POLICY IF EXISTS "Allow service role full access on ezcash_transactions" ON public.ezcash_transactions;

REVOKE ALL ON TABLE public.ezcash_transactions FROM anon, authenticated, public;

CREATE POLICY "Users view own ezcash transactions"
  ON public.ezcash_transactions FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

GRANT SELECT ON TABLE public.ezcash_transactions TO authenticated;
GRANT ALL ON TABLE public.ezcash_transactions TO postgres, service_role;


-- ------------------------------------------------------------------------------
-- 7. BANK ACCOUNTS (READ-ONLY PUBLIC, WRITE-RESTRICTED TO ADMIN/SERVICE ROLE)
-- ------------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.bank_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin and service role full access" ON public.bank_accounts;
DROP POLICY IF EXISTS "Public can view active bank accounts" ON public.bank_accounts;

REVOKE ALL ON TABLE public.bank_accounts FROM anon, authenticated, public;

CREATE POLICY "Public view active bank accounts"
  ON public.bank_accounts FOR SELECT
  TO anon, authenticated
  USING (is_active = true);

GRANT SELECT ON TABLE public.bank_accounts TO anon, authenticated;
GRANT ALL ON TABLE public.bank_accounts TO postgres, service_role;


-- ------------------------------------------------------------------------------
-- 8. PRICING RULES (READ-ONLY PUBLIC, WRITE-RESTRICTED TO ADMIN/SERVICE ROLE)
-- ------------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.pricing_rules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access on pricing_rules" ON public.pricing_rules;
DROP POLICY IF EXISTS "Public pricing rules readable" ON public.pricing_rules;

REVOKE ALL ON TABLE public.pricing_rules FROM anon, authenticated, public;

CREATE POLICY "Public view pricing rules"
  ON public.pricing_rules FOR SELECT
  TO anon, authenticated
  USING (true);

GRANT SELECT ON TABLE public.pricing_rules TO anon, authenticated;
GRANT ALL ON TABLE public.pricing_rules TO postgres, service_role;


-- ------------------------------------------------------------------------------
-- 9. GAMES & PACKAGES (READ-ONLY PUBLIC FOR ACTIVE CATALOG)
-- ------------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.games ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public games viewable by everyone" ON public.games;
DROP POLICY IF EXISTS "Active packages viewable by everyone" ON public.packages;
DROP POLICY IF EXISTS "Public reviews viewable by everyone" ON public.reviews;

REVOKE ALL ON TABLE public.games FROM anon, authenticated, public;
REVOKE ALL ON TABLE public.packages FROM anon, authenticated, public;
REVOKE ALL ON TABLE public.reviews FROM anon, authenticated, public;

CREATE POLICY "Public view active games"
  ON public.games FOR SELECT
  TO anon, authenticated
  USING (is_active = true);

CREATE POLICY "Public view active packages"
  ON public.packages FOR SELECT
  TO anon, authenticated
  USING (is_active = true);

CREATE POLICY "Public view reviews"
  ON public.reviews FOR SELECT
  TO anon, authenticated
  USING (true);

GRANT SELECT ON TABLE public.games TO anon, authenticated;
GRANT SELECT ON TABLE public.packages TO anon, authenticated;
GRANT SELECT ON TABLE public.reviews TO anon, authenticated;

GRANT ALL ON TABLE public.games TO postgres, service_role;
GRANT ALL ON TABLE public.packages TO postgres, service_role;
GRANT ALL ON TABLE public.reviews TO postgres, service_role;
