use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::time::Duration;
use tauri::State;
use uuid::Uuid;

use crate::auth::session::SessionManager;
use crate::commands::license::require_licensed_module_write;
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
    pub multi_terminal_enabled: bool,
    pub last_pull_cursor: String,
    pub updated_at: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SyncConflictItem {
    pub id: String,
    pub event_id: String,
    pub entity_name: String,
    pub entity_id: String,
    pub conflict_reason: String,
    pub remote_payload_json: String,
    pub resolved: bool,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct PullSyncResult {
    pub fetched_count: i64,
    pub applied_count: i64,
    pub skipped_count: i64,
    pub conflicts_count: i64,
    pub next_cursor: String,
    pub has_more: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SyncStatusOverview {
    pub pending_count: i64,
    pub completed_count: i64,
    pub failed_count: i64,
    pub unresolved_conflicts_count: i64,
    pub last_sync_at: Option<String>,
    pub last_pull_cursor: String,
    pub is_online: bool,
    pub is_configured: bool,
    pub multi_terminal_enabled: bool,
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

#[derive(Debug, Deserialize)]
struct RemotePullEnvelope {
    event_id: String,
    source_installation_id: String,
    payload: serde_json::Value,
    received_at: String,
}

#[derive(Debug, Deserialize)]
struct RemotePullResponse {
    ok: bool,
    #[serde(default)]
    events: Vec<RemotePullEnvelope>,
    #[serde(default)]
    next_cursor: String,
    #[serde(default)]
    has_more: bool,
}

struct StoredSyncConfig {
    api_url: String,
    installation_id: String,
    sync_token: String,
    enabled: bool,
    multi_terminal_enabled: bool,
    last_pull_cursor: String,
    updated_at: Option<String>,
}

fn load_stored_sync_config(conn: &Connection) -> StoredSyncConfig {
    conn.query_row(
        "SELECT api_url, installation_id, sync_token, enabled,
                COALESCE(multi_terminal_enabled, 0), COALESCE(last_pull_cursor, ''), updated_at
         FROM sync_settings WHERE id = 1",
        [],
        |r| {
            Ok(StoredSyncConfig {
                api_url: r.get(0)?,
                installation_id: r.get(1)?,
                sync_token: r.get(2)?,
                enabled: r.get::<_, i64>(3)? != 0,
                multi_terminal_enabled: r.get::<_, i64>(4)? != 0,
                last_pull_cursor: r.get(5)?,
                updated_at: r.get(6).ok(),
            })
        },
    )
    .unwrap_or(StoredSyncConfig {
        api_url: String::new(),
        installation_id: String::new(),
        sync_token: String::new(),
        enabled: false,
        multi_terminal_enabled: false,
        last_pull_cursor: String::new(),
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

/// Pull bidirecional opcional para lojas multi-caixas (`GET /api/sync/events`).
/// Aplica alterações de catálogo e deltas de estoque de outros terminais da mesma empresa
/// com idempotência estrita (`sync_applied_events`) e registro explícito de conflitos (`sync_conflicts`).
pub fn pull_remote_sync_events_in_conn(
    conn: &mut Connection,
    remote_url_override: Option<String>,
    token_override: Option<String>,
) -> Result<PullSyncResult, String> {
    let stored = load_stored_sync_config(conn);

    let is_override = remote_url_override.is_some() && token_override.is_some();
    if !is_override && !stored.multi_terminal_enabled {
        return Err(
            "O Modo Multi-Caixa está desativado neste terminal. Ative-o nas configurações de sincronização quando utilizar múltiplos caixas."
                .to_string(),
        );
    }

    let api_url = remote_url_override
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(stored.api_url);
    let token = token_override
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(stored.sync_token);

    if api_url.is_empty() || token.is_empty() {
        return Err("Sincronização remota não configurada.".to_string());
    }

    let mut endpoint = format!("{}/api/sync/events?limit=100", api_url.trim_end_matches('/'));
    if !stored.last_pull_cursor.trim().is_empty() {
        endpoint.push_str(&format!("&since={}", stored.last_pull_cursor.trim()));
    }

    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(15))
        .build();

    let resp = agent
        .get(&endpoint)
        .set("Authorization", &format!("Bearer {}", token))
        .set("Accept", "application/json")
        .call()
        .map_err(|e| format!("Falha ao baixar eventos de outros caixas: {}", e))?;

    let parsed: RemotePullResponse = resp
        .into_json()
        .map_err(|e| format!("Resposta inválida do pull multi-caixas: {}", e))?;

    if !parsed.ok {
        return Err("A API remota recusou a consulta de pull multi-caixas.".to_string());
    }

    let fetched_count = parsed.events.len() as i64;
    let mut applied_count: i64 = 0;
    let mut skipped_count: i64 = 0;
    let mut conflicts_count: i64 = 0;

    let now = chrono::Utc::now().to_rfc3339();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let actor_user_id: String = tx
        .query_row(
            "SELECT id FROM users WHERE deleted_at IS NULL ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, created_at ASC LIMIT 1",
            [],
            |r| r.get(0),
        )
        .unwrap_or_else(|_| "usr-admin-01".to_string());

    for ev in &parsed.events {
        // 1. Idempotência estrita: nunca reaplicar o mesmo event_id duas vezes
        let already: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM sync_applied_events WHERE event_id = ?1",
                params![ev.event_id],
                |r| r.get(0),
            )
            .unwrap_or(0);
        if already > 0 {
            skipped_count += 1;
            continue;
        }

        let entity_name = ev
            .payload
            .get("entity_name")
            .and_then(|v| v.as_str())
            .unwrap_or("unknown");
        let entity_id = ev
            .payload
            .get("entity_id")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let operation = ev
            .payload
            .get("operation")
            .and_then(|v| v.as_str())
            .unwrap_or("UPDATE");
        let data = ev.payload.get("data").unwrap_or(&serde_json::Value::Null);

        match (entity_name, operation) {
            ("products", "INSERT") | ("products", "UPDATE") => {
                if let Some(name) = data.get("name").and_then(|v| v.as_str()) {
                    let exists: i64 = tx
                        .query_row("SELECT COUNT(*) FROM products WHERE id = ?1", params![entity_id], |r| r.get(0))
                        .unwrap_or(0);
                    let sku = data.get("sku").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty());
                    let barcode = data.get("barcode").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty());
                    let unit_type = data.get("unit_type").and_then(|v| v.as_str()).unwrap_or("UN");
                    let cost_cents = data.get("cost_price_cents").and_then(|v| v.as_i64()).unwrap_or(0);
                    let sale_cents = data.get("sale_price_cents").and_then(|v| v.as_i64()).unwrap_or(0);
                    let min_stock = data.get("min_stock").and_then(|v| v.as_f64()).unwrap_or(0.0);
                    let allow_frac = data.get("allow_fractional").and_then(|v| v.as_bool()).unwrap_or(false) as i64;
                    let active = data.get("active").and_then(|v| v.as_bool()).unwrap_or(true) as i64;

                    if exists == 0 {
                        let initial_stock = data.get("current_stock").and_then(|v| v.as_f64()).unwrap_or(0.0);
                        let res = tx.execute(
                            "INSERT INTO products (
                                id, name, sku, barcode, unit_type, cost_price_cents, sale_price_cents,
                                min_stock, current_stock, allow_fractional, active, created_at, updated_at
                             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12)",
                            params![
                                entity_id, name, sku, barcode, unit_type, cost_cents, sale_cents,
                                min_stock, initial_stock, allow_frac, active, now
                            ],
                        );
                        if let Err(err) = res {
                            conflicts_count += 1;
                            let _ = tx.execute(
                                "INSERT INTO sync_conflicts (id, event_id, entity_name, entity_id, conflict_reason, remote_payload_json, resolved, created_at)
                                 VALUES (?1, ?2, 'products', ?3, ?4, ?5, 0, ?6)",
                                params![
                                    Uuid::new_v4().to_string(),
                                    ev.event_id,
                                    entity_id,
                                    format!("Conflito ao replicar cadastro de produto (SKU/EAN duplicado): {}", err),
                                    ev.payload.to_string(),
                                    now
                                ],
                            );
                        }
                    } else {
                        // Em UPDATE, atualizamos catálogo/preço preservando o estoque local (ajustado por deltas)
                        let res = tx.execute(
                            "UPDATE products
                             SET name = ?1, sku = ?2, barcode = ?3, unit_type = ?4,
                                 cost_price_cents = ?5, sale_price_cents = ?6, min_stock = ?7,
                                 allow_fractional = ?8, active = ?9, updated_at = ?10
                             WHERE id = ?11",
                            params![
                                name, sku, barcode, unit_type, cost_cents, sale_cents,
                                min_stock, allow_frac, active, now, entity_id
                            ],
                        );
                        if let Err(err) = res {
                            conflicts_count += 1;
                            let _ = tx.execute(
                                "INSERT INTO sync_conflicts (id, event_id, entity_name, entity_id, conflict_reason, remote_payload_json, resolved, created_at)
                                 VALUES (?1, ?2, 'products', ?3, ?4, ?5, 0, ?6)",
                                params![
                                    Uuid::new_v4().to_string(),
                                    ev.event_id,
                                    entity_id,
                                    format!("Conflito ao atualizar produto remoto: {}", err),
                                    ev.payload.to_string(),
                                    now
                                ],
                            );
                        }
                    }
                }
            }
            ("products", "DELETE") => {
                let _ = tx.execute(
                    "UPDATE products SET active = 0, deleted_at = ?1, sku = NULL, barcode = NULL, updated_at = ?1 WHERE id = ?2",
                    params![now, entity_id],
                );
            }
            ("product_variants", "UPDATE") => {
                if let Some(name) = data.get("name").and_then(|v| v.as_str()) {
                    let sku = data.get("sku").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty());
                    let barcode = data.get("barcode").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty());
                    let cost_cents = data.get("cost_price_cents").and_then(|v| v.as_i64());
                    let sale_cents = data.get("sale_price_cents").and_then(|v| v.as_i64());
                    let min_stock = data.get("min_stock").and_then(|v| v.as_f64()).unwrap_or(0.0);
                    let active = data.get("active").and_then(|v| v.as_bool()).unwrap_or(true) as i64;
                    let _ = tx.execute(
                        "UPDATE product_variants
                         SET name = ?1, sku = ?2, barcode = ?3, cost_price_cents = ?4,
                             sale_price_cents = ?5, min_stock = ?6, active = ?7, updated_at = ?8
                         WHERE id = ?9",
                        params![name, sku, barcode, cost_cents, sale_cents, min_stock, active, now, entity_id],
                    );
                }
            }
            ("product_variants", "DELETE") => {
                let _ = tx.execute(
                    "UPDATE product_variants SET active = 0, deleted_at = ?1, sku = NULL, barcode = NULL, updated_at = ?1 WHERE id = ?2",
                    params![now, entity_id],
                );
            }
            ("sales", "INSERT") => {
                // Baixa de estoque por delta proveniente de venda em outro terminal
                if let Some(items) = data.get("items").and_then(|v| v.as_array()) {
                    let sale_num = data.get("sale_number").and_then(|v| v.as_i64()).unwrap_or(0);
                    for it in items {
                        let pid = it.get("product_id").and_then(|v| v.as_str()).unwrap_or("");
                        let vid = it.get("variant_id").and_then(|v| v.as_str());
                        let qty = it.get("quantity").and_then(|v| v.as_f64()).unwrap_or(0.0);
                        if pid.is_empty() || qty <= 0.0 {
                            continue;
                        }

                        if let Ok(prev_stock) = tx.query_row::<f64, _, _>(
                            "SELECT current_stock FROM products WHERE id = ?1",
                            params![pid],
                            |r| r.get(0),
                        ) {
                            let new_stock = prev_stock - qty;
                            let _ = tx.execute(
                                "UPDATE products SET current_stock = ?1, updated_at = ?2 WHERE id = ?3",
                                params![new_stock, now, pid],
                            );

                            if let Some(var_id) = vid {
                                if let Ok(v_prev) = tx.query_row::<f64, _, _>(
                                    "SELECT current_stock FROM product_variants WHERE id = ?1",
                                    params![var_id],
                                    |r| r.get(0),
                                ) {
                                    let _ = tx.execute(
                                        "UPDATE product_variants SET current_stock = ?1, updated_at = ?2 WHERE id = ?3",
                                        params![v_prev - qty, now, var_id],
                                    );
                                }
                            }

                            let _ = tx.execute(
                                "INSERT INTO stock_movements (id, product_id, variant_id, sale_id, type, quantity, previous_stock, new_stock, reason, user_id, created_at)
                                 VALUES (?1, ?2, ?3, NULL, 'sale', ?4, ?5, ?6, ?7, ?8, ?9)",
                                params![
                                    Uuid::new_v4().to_string(),
                                    pid,
                                    vid,
                                    qty,
                                    prev_stock,
                                    new_stock,
                                    format!("Sync multi-caixa (Venda #{} / terminal {})", sale_num, &ev.source_installation_id.chars().take(8).collect::<String>()),
                                    actor_user_id,
                                    now
                                ],
                            );

                            // Regra explícita de conflito offline multi-caixa: estoque negativo gera conflito auditável
                            if new_stock < -1e-6 {
                                conflicts_count += 1;
                                let _ = tx.execute(
                                    "INSERT INTO sync_conflicts (id, event_id, entity_name, entity_id, conflict_reason, remote_payload_json, resolved, created_at)
                                     VALUES (?1, ?2, 'products', ?3, ?4, ?5, 0, ?6)",
                                    params![
                                        Uuid::new_v4().to_string(),
                                        ev.event_id,
                                        pid,
                                        format!(
                                            "Conflito de estoque offline multi-caixa: venda simultânea resultou em saldo negativo ({:.3}). Reconciliar inventário.",
                                            new_stock
                                        ),
                                        ev.payload.to_string(),
                                        now
                                    ],
                                );
                            }
                        }
                    }
                }
            }
            ("sales", "UPDATE") => {
                // Estorno de estoque por cancelamento de venda em outro terminal
                let status = data.get("status").and_then(|v| v.as_str()).unwrap_or("");
                if status == "canceled" {
                    if let Some(items) = data.get("items").and_then(|v| v.as_array()) {
                        let sale_num = data.get("sale_number").and_then(|v| v.as_i64()).unwrap_or(0);
                        for it in items {
                            let pid = it.get("product_id").and_then(|v| v.as_str()).unwrap_or("");
                            let vid = it.get("variant_id").and_then(|v| v.as_str());
                            let qty = it.get("quantity").and_then(|v| v.as_f64()).unwrap_or(0.0);
                            if pid.is_empty() || qty <= 0.0 {
                                continue;
                            }

                            if let Ok(prev_stock) = tx.query_row::<f64, _, _>(
                                "SELECT current_stock FROM products WHERE id = ?1",
                                params![pid],
                                |r| r.get(0),
                            ) {
                                let new_stock = prev_stock + qty;
                                let _ = tx.execute(
                                    "UPDATE products SET current_stock = ?1, updated_at = ?2 WHERE id = ?3",
                                    params![new_stock, now, pid],
                                );
                                if let Some(var_id) = vid {
                                    if let Ok(v_prev) = tx.query_row::<f64, _, _>(
                                        "SELECT current_stock FROM product_variants WHERE id = ?1",
                                        params![var_id],
                                        |r| r.get(0),
                                    ) {
                                        let _ = tx.execute(
                                            "UPDATE product_variants SET current_stock = ?1, updated_at = ?2 WHERE id = ?3",
                                            params![v_prev + qty, now, var_id],
                                        );
                                    }
                                }
                                let _ = tx.execute(
                                    "INSERT INTO stock_movements (id, product_id, variant_id, sale_id, type, quantity, previous_stock, new_stock, reason, user_id, created_at)
                                     VALUES (?1, ?2, ?3, NULL, 'cancel_sale', ?4, ?5, ?6, ?7, ?8, ?9)",
                                    params![
                                        Uuid::new_v4().to_string(),
                                        pid,
                                        vid,
                                        qty,
                                        prev_stock,
                                        new_stock,
                                        format!("Sync multi-caixa (Estorno Venda #{})", sale_num),
                                        actor_user_id,
                                        now
                                    ],
                                );
                            }
                        }
                    }
                }
            }
            _ => {}
        }

        tx.execute(
            "INSERT INTO sync_applied_events (event_id, source_installation_id, entity_name, operation, applied_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![ev.event_id, ev.source_installation_id, entity_name, operation, now],
        )
        .map_err(|e| e.to_string())?;

        applied_count += 1;
    }

    let next_cursor = if !parsed.next_cursor.trim().is_empty() {
        parsed.next_cursor
    } else if let Some(last) = parsed.events.last() {
        last.received_at.clone()
    } else {
        stored.last_pull_cursor
    };

    if !next_cursor.is_empty() {
        let _ = tx.execute(
            "UPDATE sync_settings SET last_pull_cursor = ?1, updated_at = ?2 WHERE id = 1",
            params![next_cursor, now],
        );
    }

    tx.commit().map_err(|e| e.to_string())?;

    Ok(PullSyncResult {
        fetched_count,
        applied_count,
        skipped_count,
        conflicts_count,
        next_cursor,
        has_more: parsed.has_more,
    })
}

#[tauri::command]
pub fn get_sync_settings(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
) -> Result<SyncSettingsView, String> {
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    let stored = load_stored_sync_config(&conn);
    Ok(SyncSettingsView {
        api_url: stored.api_url,
        installation_id: stored.installation_id,
        has_token: !stored.sync_token.trim().is_empty(),
        enabled: stored.enabled,
        multi_terminal_enabled: stored.multi_terminal_enabled,
        last_pull_cursor: stored.last_pull_cursor,
        updated_at: stored.updated_at,
    })
}

#[tauri::command]
pub fn save_sync_settings(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    api_url: String,
    installation_id: String,
    sync_token: Option<String>,
    enabled: bool,
    multi_terminal_enabled: Option<bool>,
) -> Result<SyncSettingsView, String> {
    let actor = session.require_permission("settings.manage")?;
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
    let final_multi = multi_terminal_enabled.unwrap_or(existing.multi_terminal_enabled);

    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO sync_settings (id, api_url, installation_id, sync_token, enabled, multi_terminal_enabled, last_pull_cursor, updated_at)
         VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(id) DO UPDATE SET
           api_url = excluded.api_url,
           installation_id = excluded.installation_id,
           sync_token = excluded.sync_token,
           enabled = excluded.enabled,
           multi_terminal_enabled = excluded.multi_terminal_enabled,
           updated_at = excluded.updated_at",
        params![
            clean_url,
            installation_id.trim(),
            final_token,
            if enabled { 1 } else { 0 },
            if final_multi { 1 } else { 0 },
            existing.last_pull_cursor,
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    let audit_id = Uuid::new_v4().to_string();
    let _ = conn.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'UPDATE_SYNC_SETTINGS', 'sync_settings', '1', ?3, 'local', ?4)",
        params![
            audit_id,
            actor.id,
            serde_json::json!({
                "api_url": clean_url,
                "enabled": enabled,
                "multi_terminal_enabled": final_multi
            })
            .to_string(),
            now
        ],
    );

    Ok(SyncSettingsView {
        api_url: clean_url,
        installation_id: installation_id.trim().to_string(),
        has_token: !final_token.is_empty(),
        enabled,
        multi_terminal_enabled: final_multi,
        last_pull_cursor: existing.last_pull_cursor,
        updated_at: Some(now),
    })
}

#[tauri::command]
pub fn get_sync_status(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
) -> Result<SyncStatusOverview, String> {
    session.require_authenticated()?;
    let (pending, completed, failed, conflicts, last_sync, recent_items, stored) = {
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

        let conflicts: i64 = conn
            .query_row("SELECT count(*) FROM sync_conflicts WHERE resolved = 0", [], |r| r.get(0))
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

        (pending, completed, failed, conflicts, last_sync, recent_items, stored)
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
        unresolved_conflicts_count: conflicts,
        last_sync_at: last_sync,
        last_pull_cursor: stored.last_pull_cursor,
        is_online,
        is_configured,
        multi_terminal_enabled: stored.multi_terminal_enabled,
        api_url: stored.api_url,
        recent_items,
    })
}

#[tauri::command]
pub fn enqueue_sync_item(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    entity_name: String,
    entity_id: String,
    operation: String,
    payload_json: String,
) -> Result<String, String> {
    session.require_authenticated()?;
    require_licensed_module_write(&db, &app_handle, "sync")?;
    let valid_ops = ["INSERT", "UPDATE", "DELETE"];
    if !valid_ops.contains(&operation.as_str()) {
        return Err(format!("Operação de sincronização inválida: '{}'.", operation));
    }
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
    session: State<'_, SessionManager>,
    remote_url: Option<String>,
    token: Option<String>,
) -> Result<i64, String> {
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    process_sync_queue_in_conn(&conn, remote_url, token)
}

#[tauri::command]
pub fn pull_remote_sync_events(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    remote_url: Option<String>,
    token: Option<String>,
) -> Result<PullSyncResult, String> {
    session.require_authenticated()?;
    require_licensed_module_write(&db, &app_handle, "sync")?;
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    pull_remote_sync_events_in_conn(&mut conn, remote_url, token)
}

#[tauri::command]
pub fn list_sync_conflicts(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
) -> Result<Vec<SyncConflictItem>, String> {
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare(
            "SELECT id, event_id, entity_name, entity_id, conflict_reason, remote_payload_json, resolved, created_at
             FROM sync_conflicts
             ORDER BY resolved ASC, created_at DESC
             LIMIT 50",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |r| {
            Ok(SyncConflictItem {
                id: r.get(0)?,
                event_id: r.get(1)?,
                entity_name: r.get(2)?,
                entity_id: r.get(3)?,
                conflict_reason: r.get(4)?,
                remote_payload_json: r.get(5)?,
                resolved: r.get::<_, i64>(6)? != 0,
                created_at: r.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?;

    Ok(rows.filter_map(Result::ok).collect())
}

#[tauri::command]
pub fn resolve_sync_conflict(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    conflict_id: String,
) -> Result<bool, String> {
    session.require_permission("settings.manage")?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    let rows = conn
        .execute(
            "UPDATE sync_conflicts SET resolved = 1 WHERE id = ?1",
            params![conflict_id],
        )
        .map_err(|e| e.to_string())?;
    Ok(rows > 0)
}

#[tauri::command]
pub fn retry_failed_sync(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
) -> Result<usize, String> {
    session.require_permission("settings.manage")?;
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
pub fn clear_completed_sync(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
) -> Result<usize, String> {
    session.require_permission("settings.manage")?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    let rows = conn
        .execute("DELETE FROM sync_queue WHERE status = 'completed'", [])
        .map_err(|e| e.to_string())?;
    Ok(rows)
}
