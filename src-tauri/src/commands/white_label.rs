use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::path::Path;
use tauri::State;
use uuid::Uuid;
use crate::auth::session::SessionManager;
use crate::db::DatabaseManager;
use crate::white_label::{load_brand_config, BrandConfig};

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSettingsPayload {
    pub app_name: String,
    pub company_name: String,
    pub trade_name: Option<String>,
    pub cnpj: Option<String>,
    pub ie: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub primary_color: String,
    pub accent_color: String,
    pub receipt_footer: Option<String>,
}

#[tauri::command]
pub fn get_white_label_config(db: State<'_, DatabaseManager>) -> Result<BrandConfig, String> {
    // 1. Carregar configuração padrão base
    let mut config = load_brand_config(Path::new("brand.config.json"));

    // 2. Verificar se existe registro em company_settings no SQLite
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn.prepare(
        "SELECT id, app_name, company_name, trade_name, cnpj, ie, phone, email, 
                primary_color, accent_color, receipt_footer 
         FROM company_settings LIMIT 1"
    ).map_err(|e| e.to_string())?;

    let row_res = stmt.query_row([], |row| {
        Ok((
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, Option<String>>(3)?,
            row.get::<_, Option<String>>(4)?,
            row.get::<_, Option<String>>(5)?,
            row.get::<_, Option<String>>(6)?,
            row.get::<_, Option<String>>(7)?,
            row.get::<_, String>(8)?,
            row.get::<_, String>(9)?,
            row.get::<_, Option<String>>(10)?,
        ))
    });

    if let Ok((app_name, company_name, trade_name, cnpj, ie, phone, email, primary_color, accent_color, receipt_footer)) = row_res {
        config.app_name = app_name;
        config.company_name = company_name;
        if let Some(t) = trade_name { config.trade_name = t; }
        if let Some(c) = cnpj { config.cnpj = c; }
        if let Some(i) = ie { config.ie = i; }
        if let Some(p) = phone { config.phone = p; }
        if let Some(e) = email { config.email = e; }
        config.theme.primary_color = primary_color;
        config.theme.accent_color = accent_color;
        if let Some(f) = receipt_footer { config.receipt.footer = f; }
    }

    Ok(config)
}

#[tauri::command]
pub fn save_company_settings(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    payload: UpdateSettingsPayload,
) -> Result<bool, String> {
    let actor = session.require_permission("settings.manage")?;
    if payload.app_name.trim().is_empty() || payload.company_name.trim().is_empty() {
        return Err("Nome da aplicação e razão social da empresa são obrigatórios.".to_string());
    }
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    let now = chrono::Utc::now().to_rfc3339();

    let count: i64 = conn
        .query_row("SELECT count(*) FROM company_settings", [], |r| r.get(0))
        .unwrap_or(0);

    if count == 0 {
        let new_id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO company_settings (
                id, app_name, company_name, trade_name, cnpj, ie, phone, email,
                primary_color, accent_color, receipt_footer, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
            params![
                new_id,
                payload.app_name,
                payload.company_name,
                payload.trade_name,
                payload.cnpj,
                payload.ie,
                payload.phone,
                payload.email,
                payload.primary_color,
                payload.accent_color,
                payload.receipt_footer,
                now,
                now,
            ],
        ).map_err(|e| e.to_string())?;
    } else {
        conn.execute(
            "UPDATE company_settings SET
                app_name = ?1,
                company_name = ?2,
                trade_name = ?3,
                cnpj = ?4,
                ie = ?5,
                phone = ?6,
                email = ?7,
                primary_color = ?8,
                accent_color = ?9,
                receipt_footer = ?10,
                updated_at = ?11",
            params![
                payload.app_name,
                payload.company_name,
                payload.trade_name,
                payload.cnpj,
                payload.ie,
                payload.phone,
                payload.email,
                payload.primary_color,
                payload.accent_color,
                payload.receipt_footer,
                now,
            ],
        ).map_err(|e| e.to_string())?;
    }

    // Registrar no log de auditoria
    let audit_id = Uuid::new_v4().to_string();
    let details = serde_json::to_string(&payload).unwrap_or_default();
    let _ = conn.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            audit_id,
            actor.id,
            "UPDATE_COMPANY_SETTINGS",
            "company_settings",
            "primary",
            details,
            "local",
            now,
        ],
    );

    Ok(true)
}
