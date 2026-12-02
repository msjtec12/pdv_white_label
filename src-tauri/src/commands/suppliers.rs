use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::auth::session::SessionManager;
use crate::commands::license::require_licensed_module_write;
use crate::db::DatabaseManager;

#[derive(Debug, Serialize, Deserialize)]
pub struct Supplier {
    pub id: String,
    pub name: String,
    pub company_name: Option<String>,
    pub cnpj: Option<String>,
    pub contact_name: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub notes: Option<String>,
    pub active: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateSupplierPayload {
    pub name: String,
    pub company_name: Option<String>,
    pub cnpj: Option<String>,
    pub contact_name: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateSupplierPayload {
    pub id: String,
    pub name: String,
    pub company_name: Option<String>,
    pub cnpj: Option<String>,
    pub contact_name: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub notes: Option<String>,
    pub active: bool,
}

#[tauri::command]
pub fn list_suppliers(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    search: Option<String>,
) -> Result<Vec<Supplier>, String> {
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let query = match search {
        Some(s) if !s.trim().is_empty() => {
            let term = format!("%{}%", s.trim());
            let mut stmt = conn
                .prepare(
                    "SELECT id, name, company_name, cnpj, contact_name, email, phone, address, notes, active, created_at, updated_at
                     FROM suppliers
                     WHERE deleted_at IS NULL AND (name LIKE ?1 OR company_name LIKE ?1 OR cnpj LIKE ?1)
                     ORDER BY name ASC",
                )
                .map_err(|e| e.to_string())?;

            let rows = stmt
                .query_map([term], |r| {
                    Ok(Supplier {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        company_name: r.get(2)?,
                        cnpj: r.get(3)?,
                        contact_name: r.get(4)?,
                        email: r.get(5)?,
                        phone: r.get(6)?,
                        address: r.get(7)?,
                        notes: r.get(8)?,
                        active: r.get::<_, i64>(9)? == 1,
                        created_at: r.get(10)?,
                        updated_at: r.get(11)?,
                    })
                })
                .map_err(|e| e.to_string())?;

            rows.filter_map(Result::ok).collect()
        }
        _ => {
            let mut stmt = conn
                .prepare(
                    "SELECT id, name, company_name, cnpj, contact_name, email, phone, address, notes, active, created_at, updated_at
                     FROM suppliers
                     WHERE deleted_at IS NULL
                     ORDER BY name ASC",
                )
                .map_err(|e| e.to_string())?;

            let rows = stmt
                .query_map([], |r| {
                    Ok(Supplier {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        company_name: r.get(2)?,
                        cnpj: r.get(3)?,
                        contact_name: r.get(4)?,
                        email: r.get(5)?,
                        phone: r.get(6)?,
                        address: r.get(7)?,
                        notes: r.get(8)?,
                        active: r.get::<_, i64>(9)? == 1,
                        created_at: r.get(10)?,
                        updated_at: r.get(11)?,
                    })
                })
                .map_err(|e| e.to_string())?;

            rows.filter_map(Result::ok).collect()
        }
    };

    Ok(query)
}

#[tauri::command]
pub fn create_supplier(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payload: CreateSupplierPayload,
) -> Result<Supplier, String> {
    session.require_permission("purchases.manage")?;
    require_licensed_module_write(&db, &app_handle, "purchases")?;
    if payload.name.trim().is_empty() {
        return Err("A razão social ou nome do fornecedor é obrigatório".to_string());
    }

    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let id = format!("sup-{}", Uuid::new_v4().simple());
    let now = chrono::Local::now().to_rfc3339();

    conn.execute(
        "INSERT INTO suppliers (id, name, company_name, cnpj, contact_name, email, phone, address, notes, active, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1, ?10, ?10)",
        rusqlite::params![
            id,
            payload.name.trim(),
            payload.company_name.as_deref().map(|s| s.trim()),
            payload.cnpj.as_deref().map(|s| s.trim()),
            payload.contact_name.as_deref().map(|s| s.trim()),
            payload.email.as_deref().map(|s| s.trim()),
            payload.phone.as_deref().map(|s| s.trim()),
            payload.address.as_deref().map(|s| s.trim()),
            payload.notes.as_deref().map(|s| s.trim()),
            now
        ],
    )
    .map_err(|e| format!("Erro ao criar fornecedor: {}", e))?;

    Ok(Supplier {
        id,
        name: payload.name.trim().to_string(),
        company_name: payload.company_name.map(|s| s.trim().to_string()),
        cnpj: payload.cnpj.map(|s| s.trim().to_string()),
        contact_name: payload.contact_name.map(|s| s.trim().to_string()),
        email: payload.email.map(|s| s.trim().to_string()),
        phone: payload.phone.map(|s| s.trim().to_string()),
        address: payload.address.map(|s| s.trim().to_string()),
        notes: payload.notes.map(|s| s.trim().to_string()),
        active: true,
        created_at: now.clone(),
        updated_at: now,
    })
}

#[tauri::command]
pub fn update_supplier(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payload: UpdateSupplierPayload,
) -> Result<Supplier, String> {
    session.require_permission("purchases.manage")?;
    require_licensed_module_write(&db, &app_handle, "purchases")?;
    if payload.name.trim().is_empty() {
        return Err("O nome do fornecedor é obrigatório".to_string());
    }

    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    let now = chrono::Local::now().to_rfc3339();

    let rows_affected = conn
        .execute(
            "UPDATE suppliers
             SET name = ?1, company_name = ?2, cnpj = ?3, contact_name = ?4, email = ?5, phone = ?6, address = ?7, notes = ?8, active = ?9, updated_at = ?10
             WHERE id = ?11 AND deleted_at IS NULL",
            rusqlite::params![
                payload.name.trim(),
                payload.company_name.as_deref().map(|s| s.trim()),
                payload.cnpj.as_deref().map(|s| s.trim()),
                payload.contact_name.as_deref().map(|s| s.trim()),
                payload.email.as_deref().map(|s| s.trim()),
                payload.phone.as_deref().map(|s| s.trim()),
                payload.address.as_deref().map(|s| s.trim()),
                payload.notes.as_deref().map(|s| s.trim()),
                if payload.active { 1 } else { 0 },
                now,
                payload.id
            ],
        )
        .map_err(|e| format!("Erro ao atualizar fornecedor: {}", e))?;

    if rows_affected == 0 {
        return Err("Fornecedor não encontrado".to_string());
    }

    conn.query_row(
        "SELECT id, name, company_name, cnpj, contact_name, email, phone, address, notes, active, created_at, updated_at
         FROM suppliers WHERE id = ?1",
        [&payload.id],
        |r| {
            Ok(Supplier {
                id: r.get(0)?,
                name: r.get(1)?,
                company_name: r.get(2)?,
                cnpj: r.get(3)?,
                contact_name: r.get(4)?,
                email: r.get(5)?,
                phone: r.get(6)?,
                address: r.get(7)?,
                notes: r.get(8)?,
                active: r.get::<_, i64>(9)? == 1,
                created_at: r.get(10)?,
                updated_at: r.get(11)?,
            })
        },
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_supplier(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    supplier_id: String,
) -> Result<bool, String> {
    session.require_permission("purchases.manage")?;
    require_licensed_module_write(&db, &app_handle, "purchases")?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    let now = chrono::Local::now().to_rfc3339();

    let rows = conn
        .execute(
            "UPDATE suppliers SET deleted_at = ?1 WHERE id = ?2 AND deleted_at IS NULL",
            rusqlite::params![now, supplier_id],
        )
        .map_err(|e| e.to_string())?;

    Ok(rows > 0)
}
