-- Security hardening migration:
-- 1. Idempotency table for payment webhooks (service-role only)
-- 2. Immutable audit log table (service-role writes, admin reads)
-- 3. Withdrawal requests table (owner reads, service-role writes)
-- 4. Tighten permissive RLS policies on benchmark_items & price_proposals
-- 5. Enforce bucket size/MIME limits & folder-scoped avatar storage policies

-- 1. Processed Payment Webhooks (PayMongo replay deduplication)
CREATE TABLE IF NOT EXISTS processed_payment_webhooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id text UNIQUE NOT NULL,
  provider text NOT NULL,
  wallet_address text NOT NULL,
  amount numeric NOT NULL,
  tx_hash text,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE processed_payment_webhooks ENABLE ROW LEVEL SECURITY;
-- Intentionally no public RLS policies: service-role client only.

-- 2. Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id text NOT NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  metadata jsonb DEFAULT '{}',
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can read audit logs" ON audit_logs;
CREATE POLICY "Admins can read audit logs"
ON audit_logs FOR SELECT
USING (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()::text AND role = 'admin'
  )
);

-- 3. Withdrawal Requests
CREATE TABLE IF NOT EXISTS withdrawal_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES profiles(id),
  wallet_address text NOT NULL,
  amount numeric NOT NULL CHECK (amount >= 100),
  channel_code text NOT NULL,
  account_number text NOT NULL,
  status text NOT NULL DEFAULT 'pending_review',
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_withdrawal_requests_user_id ON withdrawal_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_withdrawal_requests_status ON withdrawal_requests(status);

ALTER TABLE withdrawal_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own withdrawal requests" ON withdrawal_requests;
CREATE POLICY "Users can view own withdrawal requests"
ON withdrawal_requests FOR SELECT
USING (user_id = auth.uid()::text);

-- 4. Tighten permissive policies from 20260731_price_benchmark.sql
DROP POLICY IF EXISTS "Enable insert access for all on benchmark_items" ON benchmark_items;
DROP POLICY IF EXISTS "Enable update access for all on benchmark_items" ON benchmark_items;
DROP POLICY IF EXISTS "Enable read access for all on price_proposals" ON price_proposals;
DROP POLICY IF EXISTS "Enable insert access for all on price_proposals" ON price_proposals;
DROP POLICY IF EXISTS "Enable update access for all on price_proposals" ON price_proposals;

DROP POLICY IF EXISTS "Admins can insert benchmark_items" ON benchmark_items;
CREATE POLICY "Admins can insert benchmark_items"
ON benchmark_items FOR INSERT
WITH CHECK (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()::text AND role = 'admin'
  )
);

DROP POLICY IF EXISTS "Admins can update benchmark_items" ON benchmark_items;
CREATE POLICY "Admins can update benchmark_items"
ON benchmark_items FOR UPDATE
USING (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()::text AND role = 'admin'
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()::text AND role = 'admin'
  )
);

DROP POLICY IF EXISTS "Owners and admins can read price_proposals" ON price_proposals;
CREATE POLICY "Owners and admins can read price_proposals"
ON price_proposals FOR SELECT
USING (
  supplier_id = auth.uid()::text
  OR EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()::text AND role IN ('admin', 'ict_head')
  )
);

DROP POLICY IF EXISTS "Users can insert own price_proposals" ON price_proposals;
CREATE POLICY "Users can insert own price_proposals"
ON price_proposals FOR INSERT
WITH CHECK (supplier_id = auth.uid()::text);

DROP POLICY IF EXISTS "Admins can update price_proposals" ON price_proposals;
CREATE POLICY "Admins can update price_proposals"
ON price_proposals FOR UPDATE
USING (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()::text AND role = 'admin'
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()::text AND role = 'admin'
  )
);

-- 5. Storage bucket restrictions & folder-scoped avatar policies
UPDATE storage.buckets
SET file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp']
WHERE id = 'avatars';

UPDATE storage.buckets
SET file_size_limit = 10485760,
    allowed_mime_types = ARRAY['application/pdf', 'image/png', 'image/jpeg']
WHERE id = 'kyc_documents';

DROP POLICY IF EXISTS "Users can upload their own avatars." ON storage.objects;
DROP POLICY IF EXISTS "Users can update their own avatars." ON storage.objects;

CREATE POLICY "Users can upload their own avatars."
ON storage.objects FOR INSERT
WITH CHECK (
  bucket_id = 'avatars'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

CREATE POLICY "Users can update their own avatars."
ON storage.objects FOR UPDATE
USING (
  bucket_id = 'avatars'
  AND (storage.foldername(name))[1] = auth.uid()::text
)
WITH CHECK (
  bucket_id = 'avatars'
  AND (storage.foldername(name))[1] = auth.uid()::text
);
