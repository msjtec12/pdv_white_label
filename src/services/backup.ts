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
