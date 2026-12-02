BEGIN;

-- Migration 004 (P2 Performance): índices aditivos e não destrutivos para pull multi-caixas e consultas de licença/instalação
CREATE INDEX IF NOT EXISTS idx_sync_events_company_pull
  ON sync_events(company_id, received_at ASC, event_id ASC);

CREATE INDEX IF NOT EXISTS idx_installations_company_active
  ON installations(company_id, active);

CREATE INDEX IF NOT EXISTS idx_licenses_installation_active
  ON licenses(installation_id, active, expires_at);

COMMIT;
