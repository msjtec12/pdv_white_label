BEGIN;

-- Extensões aditivas e retrocompatíveis para homologação comercial (sem recriar tabelas existentes)
ALTER TABLE installations ADD COLUMN IF NOT EXISTS label text;
ALTER TABLE installations ADD COLUMN IF NOT EXISTS sync_token_hash text;
ALTER TABLE installations ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;

ALTER TABLE licenses ADD COLUMN IF NOT EXISTS installation_id uuid REFERENCES installations(id);
ALTER TABLE licenses ADD COLUMN IF NOT EXISTS max_terminals integer NOT NULL DEFAULT 1;
ALTER TABLE licenses ADD COLUMN IF NOT EXISTS modules_enabled jsonb NOT NULL DEFAULT '["pos","products","inventory","financial","customers","purchases","reports"]'::jsonb;
ALTER TABLE licenses ADD COLUMN IF NOT EXISTS signed_payload jsonb;
ALTER TABLE licenses ADD COLUMN IF NOT EXISTS signature_ed25519 text;

ALTER TABLE admin_sessions ADD COLUMN IF NOT EXISTS ip_address text;
ALTER TABLE admin_sessions ADD COLUMN IF NOT EXISTS user_agent text;

ALTER TABLE admin_audit_logs ADD COLUMN IF NOT EXISTS actor_email text;
ALTER TABLE admin_audit_logs ADD COLUMN IF NOT EXISTS ip_address text;
ALTER TABLE admin_audit_logs ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_installations_company ON installations(company_id);
CREATE INDEX IF NOT EXISTS idx_installations_sync_token ON installations(sync_token_hash) WHERE sync_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_licenses_company ON licenses(company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sync_events_company_received ON sync_events(company_id, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created ON admin_audit_logs(created_at DESC);

COMMIT;
