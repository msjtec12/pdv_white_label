import { invoke } from "@tauri-apps/api/core";

export interface LicenseStatusInfo {
  is_valid: boolean;
  status:
    | "active"
    | "expired"
    | "revoked"
    | "invalid_machine"
    | "no_license"
    | "tampered"
    | "public_key_missing";
  policy_mode: "full" | "grace_offline" | "read_only_historical";
  allows_commercial_writes: boolean;
  allows_historical_read_and_export: boolean;
  grace_days_remaining?: number | null;
  enforcement_active: boolean;
  policy_message: string;
  machine_id: string;
  client_name?: string | null;
  plan?: string | null;
  max_terminals?: number | null;
  modules_enabled: string[];
  expires_at?: string | null;
  days_remaining?: number | null;
}

export async function getMachineIdIpc(): Promise<string> {
  return await invoke<string>("get_machine_id");
}

export async function getLicenseStatusIpc(): Promise<LicenseStatusInfo> {
  return await invoke<LicenseStatusInfo>("get_license_status");
}

export async function installLicenseIpc(licenseContent: string): Promise<LicenseStatusInfo> {
  return await invoke<LicenseStatusInfo>("install_license", { licenseContent });
}
