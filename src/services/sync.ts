import { invoke } from "@tauri-apps/api/core";

export interface SyncQueueItem {
  id: string;
  entity_name: string;
  entity_id: string;
  operation: "INSERT" | "UPDATE" | "DELETE";
  payload_json: string;
  attempts: number;
  last_error?: string | null;
  status: "pending" | "processing" | "completed" | "failed";
  created_at: string;
  processed_at?: string | null;
}

export interface SyncSettingsView {
  api_url: string;
  installation_id: string;
  has_token: boolean;
  token_protected_dpapi?: boolean;
  enabled: boolean;
  multi_terminal_enabled: boolean;
  last_pull_cursor: string;
  updated_at?: string | null;
}

export interface SyncConflictItem {
  id: string;
  event_id: string;
  entity_name: string;
  entity_id: string;
  conflict_reason: string;
  remote_payload_json: string;
  resolved: boolean;
  created_at: string;
}

export interface PullSyncResult {
  fetched_count: number;
  applied_count: number;
  skipped_count: number;
  conflicts_count: number;
  next_cursor: string;
  has_more: boolean;
}

export interface SyncStatusOverview {
  pending_count: number;
  completed_count: number;
  failed_count: number;
  unresolved_conflicts_count: number;
  last_sync_at?: string | null;
  last_pull_cursor: string;
  is_online: boolean;
  is_configured: boolean;
  is_syncing?: boolean;
  worker_active?: boolean;
  consecutive_failures?: number;
  next_retry_at?: string | null;
  last_error?: string | null;
  token_protected_dpapi?: boolean;
  multi_terminal_enabled: boolean;
  api_url: string;
  recent_items: SyncQueueItem[];
}

export async function getSyncSettingsIpc(): Promise<SyncSettingsView> {
  return await invoke<SyncSettingsView>("get_sync_settings");
}

export async function saveSyncSettingsIpc(
  apiUrl: string,
  installationId: string,
  syncToken: string | null,
  enabled: boolean,
  multiTerminalEnabled: boolean
): Promise<SyncSettingsView> {
  return await invoke<SyncSettingsView>("save_sync_settings", {
    apiUrl,
    installationId,
    syncToken,
    enabled,
    multiTerminalEnabled,
  });
}

export async function getSyncStatusIpc(): Promise<SyncStatusOverview> {
  return await invoke<SyncStatusOverview>("get_sync_status");
}

export async function enqueueSyncItemIpc(
  entityName: string,
  entityId: string,
  operation: "INSERT" | "UPDATE" | "DELETE",
  payloadJson: string
): Promise<string> {
  return await invoke<string>("enqueue_sync_item", {
    entityName,
    entityId,
    operation,
    payloadJson,
  });
}

export async function processSyncQueueIpc(remoteUrl?: string, token?: string): Promise<number> {
  return await invoke<number>("process_sync_queue", {
    remoteUrl: remoteUrl || null,
    token: token || null,
  });
}

export async function pullRemoteSyncEventsIpc(
  remoteUrl?: string,
  token?: string
): Promise<PullSyncResult> {
  return await invoke<PullSyncResult>("pull_remote_sync_events", {
    remoteUrl: remoteUrl || null,
    token: token || null,
  });
}

export async function listSyncConflictsIpc(): Promise<SyncConflictItem[]> {
  return await invoke<SyncConflictItem[]>("list_sync_conflicts");
}

export async function resolveSyncConflictIpc(conflictId: string): Promise<boolean> {
  return await invoke<boolean>("resolve_sync_conflict", { conflictId });
}

export async function retryFailedSyncIpc(): Promise<number> {
  return await invoke<number>("retry_failed_sync");
}

export async function clearCompletedSyncIpc(): Promise<number> {
  return await invoke<number>("clear_completed_sync");
}
