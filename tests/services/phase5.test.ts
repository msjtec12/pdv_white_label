import { describe, it, expect, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { 
  getMachineIdIpc, 
  getLicenseStatusIpc, 
  installLicenseIpc 
} from "../../src/services/license";
import { 
  createBackupIpc, 
  listBackupsIpc, 
  validateAndRestoreBackupIpc 
} from "../../src/services/backup";
import { 
  getSyncStatusIpc, 
  enqueueSyncItemIpc, 
  processSyncQueueIpc, 
  clearCompletedSyncIpc 
} from "../../src/services/sync";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

describe("Phase 5 Services - License, Backup & Offline Sync", () => {
  it("deve consultar machine id e status de licença criptográfica via IPC", async () => {
    vi.mocked(invoke).mockResolvedValueOnce("KNX-1A2B-3C4D-5E6F");
    const mId = await getMachineIdIpc();
    expect(mId).toBe("KNX-1A2B-3C4D-5E6F");

    const mockLicenseStatus = {
      is_valid: true,
      status: "active" as const,
      machine_id: "KNX-1A2B-3C4D-5E6F",
      client_name: "Drogaria Central",
      plan: "Enterprise",
      max_terminals: 3,
      modules_enabled: ["pos", "financial", "reports", "purchases"],
      expires_at: "2027-12-31",
      days_remaining: 365,
    };

    vi.mocked(invoke).mockResolvedValueOnce(mockLicenseStatus);
    const status = await getLicenseStatusIpc();
    expect(status.is_valid).toBe(true);
    expect(status.plan).toBe("Enterprise");

    vi.mocked(invoke).mockResolvedValueOnce(mockLicenseStatus);
    const installed = await installLicenseIpc('{"payload":{}}');
    expect(installed.status).toBe("active");
  });

  it("deve criar snapshot de backup VACUUM INTO e listar arquivos locais", async () => {
    const mockBackup = {
      filename: "backup_konnexy_20261129_120000.kdb",
      filepath: "C:/data/backups/backup_konnexy_20261129_120000.kdb",
      size_bytes: 40960,
      sha256_hash: "a1b2c3d4e5f6...",
      created_at: "2026-11-29T12:00:00Z",
      total_products: 45,
      total_sales: 120,
    };

    vi.mocked(invoke).mockResolvedValueOnce(mockBackup);
    const created = await createBackupIpc();
    expect(created.filename).toContain(".kdb");
    expect(created.size_bytes).toBe(40960);

    vi.mocked(invoke).mockResolvedValueOnce([mockBackup]);
    const list = await listBackupsIpc();
    expect(list).toHaveLength(1);

    vi.mocked(invoke).mockResolvedValueOnce(true);
    const restored = await validateAndRestoreBackupIpc(mockBackup.filepath);
    expect(restored).toBe(true);
  });

  it("deve gerenciar fila persistente offline-first e métricas de sync", async () => {
    const mockSyncOverview = {
      pending_count: 3,
      completed_count: 50,
      failed_count: 0,
      last_sync_at: "2026-11-29T12:00:00Z",
      is_online: true,
      recent_items: [
        {
          id: "sync-01",
          entity_name: "sales",
          entity_id: "sale-101",
          operation: "INSERT" as const,
          payload_json: '{"total_cents": 2500}',
          attempts: 0,
          status: "pending" as const,
          created_at: "2026-11-29T12:00:00Z",
        },
      ],
    };

    vi.mocked(invoke).mockResolvedValueOnce(mockSyncOverview);
    const overview = await getSyncStatusIpc();
    expect(overview.pending_count).toBe(3);
    expect(overview.is_online).toBe(true);

    vi.mocked(invoke).mockResolvedValueOnce("sync-02");
    const id = await enqueueSyncItemIpc("products", "prod-01", "UPDATE", "{}");
    expect(id).toBe("sync-02");

    vi.mocked(invoke).mockResolvedValueOnce(3);
    const processed = await processSyncQueueIpc();
    expect(processed).toBe(3);

    vi.mocked(invoke).mockResolvedValueOnce(10);
    const cleared = await clearCompletedSyncIpc();
    expect(cleared).toBe(10);
  });
});
