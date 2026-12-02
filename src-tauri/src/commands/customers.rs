use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::auth::session::SessionManager;
use crate::commands::license::require_licensed_module_write;
use crate::db::DatabaseManager;

#[derive(Debug, Serialize, Deserialize)]
pub struct Customer {
    pub id: String,
    pub name: String,
    pub cpf_cnpj: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub loyalty_points: i64,
    pub credit_balance_cents: i64,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateCustomerPayload {
    pub name: String,
    pub cpf_cnpj: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateCustomerPayload {
    pub id: String,
    pub name: String,
    pub cpf_cnpj: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub notes: Option<String>,
}

#[tauri::command]
pub fn list_customers(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    search: Option<String>,
) -> Result<Vec<Customer>, String> {
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let query = match search {
        Some(s) if !s.trim().is_empty() => {
            let term = format!("%{}%", s.trim());
            let mut stmt = conn
                .prepare(
                    "SELECT id, name, cpf_cnpj, email, phone, address, loyalty_points, credit_balance_cents, notes, created_at, updated_at
                     FROM customers
                     WHERE deleted_at IS NULL AND (name LIKE ?1 OR cpf_cnpj LIKE ?1 OR phone LIKE ?1)
                     ORDER BY name ASC",
                )
                .map_err(|e| e.to_string())?;

            let rows = stmt
                .query_map([term], |r| {
                    Ok(Customer {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        cpf_cnpj: r.get(2)?,
                        email: r.get(3)?,
                        phone: r.get(4)?,
                        address: r.get(5)?,
                        loyalty_points: r.get(6)?,
                        credit_balance_cents: r.get(7)?,
                        notes: r.get(8)?,
                        created_at: r.get(9)?,
                        updated_at: r.get(10)?,
                    })
                })
                .map_err(|e| e.to_string())?;

            rows.filter_map(Result::ok).collect()
        }
        _ => {
            let mut stmt = conn
                .prepare(
                    "SELECT id, name, cpf_cnpj, email, phone, address, loyalty_points, credit_balance_cents, notes, created_at, updated_at
                     FROM customers
                     WHERE deleted_at IS NULL
                     ORDER BY name ASC",
                )
                .map_err(|e| e.to_string())?;

            let rows = stmt
                .query_map([], |r| {
                    Ok(Customer {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        cpf_cnpj: r.get(2)?,
                        email: r.get(3)?,
                        phone: r.get(4)?,
                        address: r.get(5)?,
                        loyalty_points: r.get(6)?,
                        credit_balance_cents: r.get(7)?,
                        notes: r.get(8)?,
                        created_at: r.get(9)?,
                        updated_at: r.get(10)?,
                    })
                })
                .map_err(|e| e.to_string())?;

            rows.filter_map(Result::ok).collect()
        }
    };

    Ok(query)
}

#[tauri::command]
pub fn create_customer(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payload: CreateCustomerPayload,
) -> Result<Customer, String> {
    session.require_permission("crm.manage")?;
    require_licensed_module_write(&db, &app_handle, "crm")?;
    if payload.name.trim().is_empty() {
        return Err("O nome do cliente é obrigatório".to_string());
    }

    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let id = format!("cli-{}", Uuid::new_v4().simple());
    let now = chrono::Local::now().to_rfc3339();

    conn.execute(
        "INSERT INTO customers (id, name, cpf_cnpj, email, phone, address, loyalty_points, credit_balance_cents, notes, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, 0, ?7, ?8, ?8)",
        rusqlite::params![
            id,
            payload.name.trim(),
            payload.cpf_cnpj.as_deref().map(|s| s.trim()),
            payload.email.as_deref().map(|s| s.trim()),
            payload.phone.as_deref().map(|s| s.trim()),
            payload.address.as_deref().map(|s| s.trim()),
            payload.notes.as_deref().map(|s| s.trim()),
            now
        ],
    )
    .map_err(|e| format!("Erro ao criar cliente: {}", e))?;

    Ok(Customer {
        id,
        name: payload.name.trim().to_string(),
        cpf_cnpj: payload.cpf_cnpj.map(|s| s.trim().to_string()),
        email: payload.email.map(|s| s.trim().to_string()),
        phone: payload.phone.map(|s| s.trim().to_string()),
        address: payload.address.map(|s| s.trim().to_string()),
        loyalty_points: 0,
        credit_balance_cents: 0,
        notes: payload.notes.map(|s| s.trim().to_string()),
        created_at: now.clone(),
        updated_at: now,
    })
}

#[tauri::command]
pub fn update_customer(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payload: UpdateCustomerPayload,
) -> Result<Customer, String> {
    session.require_permission("crm.manage")?;
    require_licensed_module_write(&db, &app_handle, "crm")?;
    if payload.name.trim().is_empty() {
        return Err("O nome do cliente é obrigatório".to_string());
    }

    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    let now = chrono::Local::now().to_rfc3339();

    let rows_affected = conn
        .execute(
            "UPDATE customers
             SET name = ?1, cpf_cnpj = ?2, email = ?3, phone = ?4, address = ?5, notes = ?6, updated_at = ?7
             WHERE id = ?8 AND deleted_at IS NULL",
            rusqlite::params![
                payload.name.trim(),
                payload.cpf_cnpj.as_deref().map(|s| s.trim()),
                payload.email.as_deref().map(|s| s.trim()),
                payload.phone.as_deref().map(|s| s.trim()),
                payload.address.as_deref().map(|s| s.trim()),
                payload.notes.as_deref().map(|s| s.trim()),
                now,
                payload.id
            ],
        )
        .map_err(|e| format!("Erro ao atualizar cliente: {}", e))?;

    if rows_affected == 0 {
        return Err("Cliente não encontrado".to_string());
    }

    conn.query_row(
        "SELECT id, name, cpf_cnpj, email, phone, address, loyalty_points, credit_balance_cents, notes, created_at, updated_at
         FROM customers WHERE id = ?1",
        [&payload.id],
        |r| {
            Ok(Customer {
                id: r.get(0)?,
                name: r.get(1)?,
                cpf_cnpj: r.get(2)?,
                email: r.get(3)?,
                phone: r.get(4)?,
                address: r.get(5)?,
                loyalty_points: r.get(6)?,
                credit_balance_cents: r.get(7)?,
                notes: r.get(8)?,
                created_at: r.get(9)?,
                updated_at: r.get(10)?,
            })
        },
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_customer(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    customer_id: String,
) -> Result<bool, String> {
    session.require_permission("crm.manage")?;
    require_licensed_module_write(&db, &app_handle, "crm")?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    let now = chrono::Local::now().to_rfc3339();

    let rows = conn
        .execute(
            "UPDATE customers SET deleted_at = ?1 WHERE id = ?2 AND deleted_at IS NULL",
            rusqlite::params![now, customer_id],
        )
        .map_err(|e| e.to_string())?;

    Ok(rows > 0)
}

#[tauri::command]
pub fn adjust_loyalty_points(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    customer_id: String,
    points_delta: i64,
) -> Result<i64, String> {
    session.require_permission("crm.manage")?;
    require_licensed_module_write(&db, &app_handle, "crm")?;
    if points_delta.abs() > 1_000_000 {
        return Err("Ajuste de pontos fora do intervalo permitido.".to_string());
    }
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    let now = chrono::Local::now().to_rfc3339();

    conn.execute(
        "UPDATE customers 
         SET loyalty_points = MAX(0, loyalty_points + ?1), updated_at = ?2
         WHERE id = ?3 AND deleted_at IS NULL",
        rusqlite::params![points_delta, now, customer_id],
    )
    .map_err(|e| e.to_string())?;

    let new_points: i64 = conn
        .query_row(
            "SELECT loyalty_points FROM customers WHERE id = ?1",
            [&customer_id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;

    Ok(new_points)
}
