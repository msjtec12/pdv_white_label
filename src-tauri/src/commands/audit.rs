use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::auth::session::SessionManager;
use crate::db::DatabaseManager;

#[derive(Debug, Serialize, Deserialize)]
pub struct AuditLogEntry {
    pub id: String,
    pub user_id: Option<String>,
    pub user_name: Option<String>,
    pub action: String,
    pub entity_name: Option<String>,
    pub entity_id: Option<String>,
    pub details_json: Option<String>,
    pub ip_or_terminal: Option<String>,
    pub created_at: String,
}

#[tauri::command]
pub fn list_audit_logs(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    limit: Option<i64>,
    action_filter: Option<String>,
) -> Result<Vec<AuditLogEntry>, String> {
    // Consulta de auditoria exige autenticação; nunca é bloqueada por licença
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let lim = limit.unwrap_or(100).clamp(1, 500);

    let query = match action_filter {
        Some(act) if !act.trim().is_empty() && act != "all" => {
            let mut stmt = conn
                .prepare(
                    "SELECT a.id, a.user_id, u.name, a.action, a.entity_name, a.entity_id, 
                            a.details_json, a.ip_or_terminal, a.created_at
                     FROM audit_logs a
                     LEFT JOIN users u ON a.user_id = u.id
                     WHERE a.action = ?1
                     ORDER BY a.created_at DESC
                     LIMIT ?2",
                )
                .map_err(|e| e.to_string())?;

            let rows = stmt
                .query_map(rusqlite::params![act.trim(), lim], |r| {
                    Ok(AuditLogEntry {
                        id: r.get(0)?,
                        user_id: r.get(1)?,
                        user_name: r.get(2)?,
                        action: r.get(3)?,
                        entity_name: r.get(4)?,
                        entity_id: r.get(5)?,
                        details_json: r.get(6)?,
                        ip_or_terminal: r.get(7)?,
                        created_at: r.get(8)?,
                    })
                })
                .map_err(|e| e.to_string())?;

            rows.filter_map(Result::ok).collect()
        }
        _ => {
            let mut stmt = conn
                .prepare(
                    "SELECT a.id, a.user_id, u.name, a.action, a.entity_name, a.entity_id, 
                            a.details_json, a.ip_or_terminal, a.created_at
                     FROM audit_logs a
                     LEFT JOIN users u ON a.user_id = u.id
                     ORDER BY a.created_at DESC
                     LIMIT ?1",
                )
                .map_err(|e| e.to_string())?;

            let rows = stmt
                .query_map([lim], |r| {
                    Ok(AuditLogEntry {
                        id: r.get(0)?,
                        user_id: r.get(1)?,
                        user_name: r.get(2)?,
                        action: r.get(3)?,
                        entity_name: r.get(4)?,
                        entity_id: r.get(5)?,
                        details_json: r.get(6)?,
                        ip_or_terminal: r.get(7)?,
                        created_at: r.get(8)?,
                    })
                })
                .map_err(|e| e.to_string())?;

            rows.filter_map(Result::ok).collect()
        }
    };

    Ok(query)
}

#[tauri::command]
pub fn record_custom_audit_log(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    _user_id: Option<String>,
    action: String,
    entity_name: Option<String>,
    entity_id: Option<String>,
    details_json: Option<String>,
) -> Result<String, String> {
    let actor = session.require_authenticated()?;
    if action.trim().is_empty() {
        return Err("Ação de auditoria não pode ser vazia.".to_string());
    }
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let id = format!("aud-{}", Uuid::new_v4().simple());
    let now = chrono::Local::now().to_rfc3339();

    conn.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'local', ?7)",
        rusqlite::params![
            id,
            actor.id,
            action.trim(),
            entity_name.as_deref(),
            entity_id.as_deref(),
            details_json.as_deref(),
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    Ok(id)
}
