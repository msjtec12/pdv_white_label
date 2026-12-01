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
  enabled: boolean;
  updated_at?: string | null;
}

export interface SyncStatusOverview {
  pending_count: number;
  completed_count: number;
  failed_count: number;
  last_sync_at?: string | null;
  is_online: boolean;
  is_configured: boolean;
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
  enabled: boolean
): Promise<SyncSettingsView> {
  return await invoke<SyncSettingsView>("save_sync_settings", {
    apiUrl,
    installationId,
    syncToken,
    enabled,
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

export async function retryFailedSyncIpc(): Promise<number> {
  return await invoke<number>("retry_failed_sync");
}

export async function clearCompletedSyncIpc(): Promise<number> {
  return await invoke<number>("clear_completed_sync");
}
