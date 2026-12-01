use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::time::Duration;
use tauri::State;
use uuid::Uuid;

use crate::db::DatabaseManager;

const MAX_SYNC_ATTEMPTS: i64 = 5;
const SYNC_BATCH_LIMIT: i64 = 50;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SyncQueueItem {
    pub id: String,
    pub entity_name: String,
    pub entity_id: String,
    pub operation: String,
    pub payload_json: String,
    pub attempts: i64,
    pub last_error: Option<String>,
    pub status: String,
    pub created_at: String,
    pub processed_at: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SyncSettingsView {
    pub api_url: String,
    pub installation_id: String,
    pub has_token: bool,
    pub enabled: bool,
    pub updated_at: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SyncStatusOverview {
    pub pending_count: i64,
    pub completed_count: i64,
    pub failed_count: i64,
    pub last_sync_at: Option<String>,
    pub is_online: bool,
    pub is_configured: bool,
    pub api_url: String,
    pub recent_items: Vec<SyncQueueItem>,
}

#[derive(Debug, Deserialize)]
struct RemoteSyncResponse {
    ok: bool,
    #[serde(default)]
    accepted_ids: Vec<String>,
    #[serde(default)]
    duplicate_ids: Vec<String>,
}

struct StoredSyncConfig {
    api_url: String,
    installation_id: String,
    sync_token: String,
    enabled: bool,
    updated_at: Option<String>,
}

fn load_stored_sync_config(conn: &Connection) -> StoredSyncConfig {
    conn.query_row(
        "SELECT api_url, installation_id, sync_token, enabled, updated_at FROM sync_settings WHERE id = 1",
        [],
        |r| {
            Ok(StoredSyncConfig {
                api_url: r.get(0)?,
                installation_id: r.get(1)?,
                sync_token: r.get(2)?,
                enabled: r.get::<_, i64>(3)? != 0,
                updated_at: r.get(4).ok(),
            })
        },
    )
    .unwrap_or(StoredSyncConfig {
        api_url: String::new(),
        installation_id: String::new(),
        sync_token: String::new(),
        enabled: false,
        updated_at: None,
    })
}

/// Garante UUID canônico (36 chars) compatível com a coluna `event_id uuid` no Neon PostgreSQL.
pub fn normalize_event_uuid(raw_id: &str) -> String {
    if let Ok(u) = Uuid::parse_str(raw_id.trim()) {
        return u.to_string();
    }
    let stripped = raw_id.trim().strip_prefix("sync-").unwrap_or(raw_id.trim());
    if let Ok(u) = Uuid::parse_str(stripped) {
        return u.to_string();
    }
    // Fallback determinístico em formato UUID v4-like a partir do SHA-256 do ID legado
    use sha2::{Digest, Sha256};
    let hash = Sha256::digest(raw_id.as_bytes());
    let mut bytes = [0u8; 16];
    bytes.copy_from_slice(&hash[0..16]);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    Uuid::from_bytes(bytes).to_string()
}

fn check_remote_connectivity(api_url: &str, token: &str) -> bool {
    let base = api_url.trim().trim_end_matches('/');
    if base.is_empty() || token.trim().is_empty() {
        return false;
    }
    let url = format!("{}/api/sync/status", base);
    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(3))
        .build();
    match agent
        .get(&url)
        .set("Authorization", &format!("Bearer {}", token.trim()))
        .set("Accept", "application/json")
        .call()
    {
        Ok(resp) => resp.status() == 200,
        Err(_) => false,
    }
}

/// Processa fila local `sync_queue` contra o endpoint autenticado `POST /api/sync/events`.
/// Em caso de falha de rede ou servidor, preserva todos os eventos localmente sem bloquear o PDV.
pub fn process_sync_queue_in_conn(
    conn: &Connection,
    remote_url_override: Option<String>,
    token_override: Option<String>,
) -> Result<i64, String> {
    let stored = load_stored_sync_config(conn);

    let api_url = remote_url_override
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(stored.api_url);
    let token = token_override
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(stored.sync_token);

    if api_url.is_empty() || token.is_empty() {
        return Err(
            "Sincronização remota não configurada. Informe a URL da API e o Token Bearer da instalação."
                .to_string(),
        );
    }

    if !(api_url.starts_with("https://") || api_url.starts_with("http://")) {
        return Err("A URL da API remota deve iniciar com https:// ou http://.".to_string());
    }

    // Buscar lote de registros pendentes em ordem cronológica
    let pending_items: Vec<SyncQueueItem> = {
        let mut stmt = conn
            .prepare(
                "SELECT id, entity_name, entity_id, operation, payload_json, attempts, last_error, status, created_at, processed_at
                 FROM sync_queue
                 WHERE status = 'pending'
                 ORDER BY created_at ASC
                 LIMIT ?1",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map(params![SYNC_BATCH_LIMIT], |r| {
                Ok(SyncQueueItem {
                    id: r.get(0)?,
                    entity_name: r.get(1)?,
                    entity_id: r.get(2)?,
                    operation: r.get(3)?,
                    payload_json: r.get(4)?,
                    attempts: r.get(5)?,
                    last_error: r.get(6)?,
                    status: r.get(7)?,
                    created_at: r.get(8)?,
                    processed_at: r.get(9)?,
                })
            })
            .map_err(|e| e.to_string())?;

        rows.filter_map(Result::ok).collect()
    };

    if pending_items.is_empty() {
        return Ok(0);
    }

    // Montar lote JSON com event_id UUID idempotente
    let mut uuid_to_local_id: Vec<(String, String, i64)> = Vec::with_capacity(pending_items.len());
    let mut events_json: Vec<serde_json::Value> = Vec::with_capacity(pending_items.len());

    for item in &pending_items {
        let event_uuid = normalize_event_uuid(&item.id);
        let parsed_payload: serde_json::Value =
            serde_json::from_str(&item.payload_json).unwrap_or_else(|_| {
                serde_json::json!({ "raw": item.payload_json })
            });

        events_json.push(serde_json::json!({
            "event_id": event_uuid,
            "entity_name": item.entity_name,
            "entity_id": item.entity_id,
            "operation": item.operation,
            "created_at": item.created_at,
            "payload": parsed_payload,
        }));
        uuid_to_local_id.push((event_uuid, item.id.clone(), item.attempts));
    }

    let endpoint = format!("{}/api/sync/events", api_url.trim_end_matches('/'));
    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(15))
        .build();

    let call_result = agent
        .post(&endpoint)
        .set("Authorization", &format!("Bearer {}", token))
        .set("Content-Type", "application/json")
        .set("Accept", "application/json")
        .send_json(serde_json::json!({ "events": events_json }));

    let now = chrono::Utc::now().to_rfc3339();

    match call_result {
        Ok(resp) => {
            let parsed: RemoteSyncResponse = resp
                .into_json()
                .map_err(|e| format!("Resposta inválida da API de sincronização: {}", e))?;

            if !parsed.ok {
                return Err("A API remota recusou o lote de sincronização.".to_string());
            }

            let mut acknowledged: HashSet<String> = HashSet::new();
            for id in parsed.accepted_ids {
                acknowledged.insert(id.to_lowercase());
            }
            for id in parsed.duplicate_ids {
                acknowledged.insert(id.to_lowercase());
            }

            let mut synced_count: i64 = 0;
            for (event_uuid, local_id, _) in &uuid_to_local_id {
                if acknowledged.contains(&event_uuid.to_lowercase()) {
                    conn.execute(
                        "UPDATE sync_queue
                         SET status = 'completed', attempts = attempts + 1, last_error = NULL, processed_at = ?1
                         WHERE id = ?2",
                        params![now, local_id],
                    )
                    .map_err(|e| e.to_string())?;
                    synced_count += 1;
                }
            }

            Ok(synced_count)
        }
        Err(ureq::Error::Status(code, resp)) => {
            let body_msg = resp.into_string().unwrap_or_default();
            let err_msg = format!("HTTP {}: {}", code, body_msg.chars().take(200).collect::<String>());
            for (_, local_id, attempts) in &uuid_to_local_id {
                let next_attempts = attempts + 1;
                let next_status = if next_attempts >= MAX_SYNC_ATTEMPTS || code == 400 {
                    "failed"
                } else {
                    "pending"
                };
                let _ = conn.execute(
                    "UPDATE sync_queue SET status = ?1, attempts = ?2, last_error = ?3 WHERE id = ?4",
                    params![next_status, next_attempts, err_msg, local_id],
                );
            }
            Err(format!("Falha na API de sincronização ({}). Fila local preservada.", err_msg))
        }
        Err(ureq::Error::Transport(t)) => {
            let err_msg = format!("Sem conexão com a nuvem: {}", t);
            for (_, local_id, attempts) in &uuid_to_local_id {
                let next_attempts = attempts + 1;
                let _ = conn.execute(
                    "UPDATE sync_queue SET attempts = ?1, last_error = ?2 WHERE id = ?3",
                    params![next_attempts, err_msg, local_id],
                );
            }
            Err(format!("{}. Operação offline preservada normalmente.", err_msg))
        }
    }
}

#[tauri::command]
pub fn get_sync_settings(db: State<'_, DatabaseManager>) -> Result<SyncSettingsView, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    let stored = load_stored_sync_config(&conn);
    Ok(SyncSettingsView {
        api_url: stored.api_url,
        installation_id: stored.installation_id,
        has_token: !stored.sync_token.trim().is_empty(),
        enabled: stored.enabled,
        updated_at: stored.updated_at,
    })
}

#[tauri::command]
pub fn save_sync_settings(
    db: State<'_, DatabaseManager>,
    api_url: String,
    installation_id: String,
    sync_token: Option<String>,
    enabled: bool,
) -> Result<SyncSettingsView, String> {
    let clean_url = api_url.trim().trim_end_matches('/').to_string();
    if !clean_url.is_empty() && !(clean_url.starts_with("https://") || clean_url.starts_with("http://")) {
        return Err("A URL da API deve iniciar com https:// ou http://.".to_string());
    }

    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    let existing = load_stored_sync_config(&conn);
    let final_token = match sync_token {
        Some(t) if !t.trim().is_empty() => t.trim().to_string(),
        _ => existing.sync_token,
    };

    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO sync_settings (id, api_url, installation_id, sync_token, enabled, updated_at)
         VALUES (1, ?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(id) DO UPDATE SET
           api_url = excluded.api_url,
           installation_id = excluded.installation_id,
           sync_token = excluded.sync_token,
           enabled = excluded.enabled,
           updated_at = excluded.updated_at",
        params![
            clean_url,
            installation_id.trim(),
            final_token,
            if enabled { 1 } else { 0 },
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    let audit_id = Uuid::new_v4().to_string();
    let _ = conn.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, NULL, 'UPDATE_SYNC_SETTINGS', 'sync_settings', '1', ?2, 'local', ?3)",
        params![
            audit_id,
            serde_json::json!({ "api_url": clean_url, "enabled": enabled }).to_string(),
            now
        ],
    );

    Ok(SyncSettingsView {
        api_url: clean_url,
        installation_id: installation_id.trim().to_string(),
        has_token: !final_token.is_empty(),
        enabled,
        updated_at: Some(now),
    })
}

#[tauri::command]
pub fn get_sync_status(db: State<'_, DatabaseManager>) -> Result<SyncStatusOverview, String> {
    let (pending, completed, failed, last_sync, recent_items, stored) = {
        let conn = db.conn.lock().map_err(|e| e.to_string())?;

        let pending: i64 = conn
            .query_row("SELECT count(*) FROM sync_queue WHERE status = 'pending'", [], |r| r.get(0))
            .unwrap_or(0);

        let completed: i64 = conn
            .query_row("SELECT count(*) FROM sync_queue WHERE status = 'completed'", [], |r| r.get(0))
            .unwrap_or(0);

        let failed: i64 = conn
            .query_row("SELECT count(*) FROM sync_queue WHERE status = 'failed'", [], |r| r.get(0))
            .unwrap_or(0);

        let last_sync: Option<String> = conn
            .query_row(
                "SELECT MAX(processed_at) FROM sync_queue WHERE status = 'completed'",
                [],
                |r| r.get(0),
            )
            .ok()
            .flatten();

        let mut stmt = conn
            .prepare(
                "SELECT id, entity_name, entity_id, operation, payload_json, attempts, last_error, status, created_at, processed_at
                 FROM sync_queue
                 ORDER BY created_at DESC
                 LIMIT 20",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map([], |r| {
                Ok(SyncQueueItem {
                    id: r.get(0)?,
                    entity_name: r.get(1)?,
                    entity_id: r.get(2)?,
                    operation: r.get(3)?,
                    payload_json: r.get(4)?,
                    attempts: r.get(5)?,
                    last_error: r.get(6)?,
                    status: r.get(7)?,
                    created_at: r.get(8)?,
                    processed_at: r.get(9)?,
                })
            })
            .map_err(|e| e.to_string())?;

        let recent_items = rows.filter_map(Result::ok).collect();
        let stored = load_stored_sync_config(&conn);

        (pending, completed, failed, last_sync, recent_items, stored)
    };

    let is_configured = !stored.api_url.trim().is_empty() && !stored.sync_token.trim().is_empty();
    let is_online = if is_configured && stored.enabled {
        check_remote_connectivity(&stored.api_url, &stored.sync_token)
    } else {
        false
    };

    Ok(SyncStatusOverview {
        pending_count: pending,
        completed_count: completed,
        failed_count: failed,
        last_sync_at: last_sync,
        is_online,
        is_configured,
        api_url: stored.api_url,
        recent_items,
    })
}

#[tauri::command]
pub fn enqueue_sync_item(
    db: State<'_, DatabaseManager>,
    entity_name: String,
    entity_id: String,
    operation: String,
    payload_json: String,
) -> Result<String, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let id = Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();

    conn.execute(
        "INSERT INTO sync_queue (id, entity_name, entity_id, operation, payload_json, attempts, status, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 0, 'pending', ?6)",
        params![id, entity_name, entity_id, operation, payload_json, now],
    )
    .map_err(|e| e.to_string())?;

    Ok(id)
}

#[tauri::command]
pub fn process_sync_queue(
    db: State<'_, DatabaseManager>,
    remote_url: Option<String>,
    token: Option<String>,
) -> Result<i64, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    process_sync_queue_in_conn(&conn, remote_url, token)
}

#[tauri::command]
pub fn retry_failed_sync(db: State<'_, DatabaseManager>) -> Result<usize, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    let rows = conn
        .execute(
            "UPDATE sync_queue SET status = 'pending', attempts = 0, last_error = NULL WHERE status = 'failed'",
            [],
        )
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

#[tauri::command]
pub fn clear_completed_sync(db: State<'_, DatabaseManager>) -> Result<usize, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    let rows = conn
        .execute("DELETE FROM sync_queue WHERE status = 'completed'", [])
        .map_err(|e| e.to_string())?;
    Ok(rows)
}
