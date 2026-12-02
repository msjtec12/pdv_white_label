import { invoke } from "@tauri-apps/api/core";

export interface BackupMetadata {
  filename: string;
  filepath: string;
  size_bytes: number;
  sha256_hash: string;
  created_at: string;
  total_products: number;
  total_sales: number;
}

export interface BackupScheduleSettings {
  auto_enabled: boolean;
  interval_hours: number;
  retention_count: number;
  custom_dir: string;
  last_auto_backup_at?: string | null;
  updated_at?: string | null;
}

export async function createBackupIpc(customDestination?: string): Promise<BackupMetadata> {
  return await invoke<BackupMetadata>("create_backup", {
    customDestination: customDestination || null,
  });
}

export async function listBackupsIpc(): Promise<BackupMetadata[]> {
  return await invoke<BackupMetadata[]>("list_backups");
}

export async function validateAndRestoreBackupIpc(backupFilePath: string): Promise<boolean> {
  return await invoke<boolean>("validate_and_restore_backup", { backupFilePath });
}

export async function getBackupSettingsIpc(): Promise<BackupScheduleSettings> {
  return await invoke<BackupScheduleSettings>("get_backup_settings");
}

export async function saveBackupSettingsIpc(
  autoEnabled: boolean,
  intervalHours: number,
  retentionCount: number,
  customDir?: string
): Promise<BackupScheduleSettings> {
  return await invoke<BackupScheduleSettings>("save_backup_settings", {
    autoEnabled,
    intervalHours,
    retentionCount,
    customDir: customDir || null,
  });
}
