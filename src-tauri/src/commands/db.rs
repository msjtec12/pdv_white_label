use serde::{Deserialize, Serialize};
use tauri::State;
use crate::db::DatabaseManager;

#[derive(Debug, Serialize, Deserialize)]
pub struct SystemStatus {
    pub app_version: String,
    pub os: String,
    pub sqlite_version: String,
    pub current_time_utc: String,
    pub is_healthy: bool,
}

#[tauri::command]
pub fn get_system_status(db: State<'_, DatabaseManager>) -> Result<SystemStatus, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    
    let sqlite_ver: String = conn
        .query_row("SELECT sqlite_version()", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;

    let now = chrono::Utc::now().to_rfc3339();

    Ok(SystemStatus {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        os: std::env::consts::OS.to_string(),
        sqlite_version: sqlite_ver,
        current_time_utc: now,
        is_healthy: true,
    })
}
