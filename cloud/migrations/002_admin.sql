BEGIN;
CREATE TABLE IF NOT EXISTS admin_sessions (token_hash text PRIMARY KEY, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS admin_login_limits (bucket text PRIMARY KEY, attempts integer NOT NULL DEFAULT 0, window_start timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS admin_audit_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), action text NOT NULL, entity_id uuid, created_at timestamptz NOT NULL DEFAULT now());
COMMIT;
