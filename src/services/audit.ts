import { invoke } from "@tauri-apps/api/core";

export interface AuditLogEntry {
  id: string;
  user_id?: string | null;
  user_name?: string | null;
  action: string;
  entity_name?: string | null;
  entity_id?: string | null;
  details_json?: string | null;
  ip_or_terminal?: string | null;
  created_at: string;
}

export async function listAuditLogsIpc(limit?: number, actionFilter?: string): Promise<AuditLogEntry[]> {
  return await invoke<AuditLogEntry[]>("list_audit_logs", {
    limit: limit || null,
    actionFilter: actionFilter || null,
  });
}

export async function recordCustomAuditLogIpc(
  action: string,
  entityName?: string,
  entityId?: string,
  detailsJson?: string,
  userId?: string
): Promise<string> {
  return await invoke<string>("record_custom_audit_log", {
    action,
    entityName: entityName || null,
    entityId: entityId || null,
    detailsJson: detailsJson || null,
    userId: userId || null,
  });
}
