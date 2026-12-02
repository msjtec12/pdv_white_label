use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::auth::session::SessionManager;
use crate::commands::license::require_licensed_module_write;
use crate::db::DatabaseManager;

#[derive(Debug, Serialize, Deserialize)]
pub struct FinancialCategory {
    pub id: String,
    pub name: String,
    pub category_type: String,
    pub color_hex: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct AccountPayableDetail {
    pub id: String,
    pub description: String,
    pub supplier_id: Option<String>,
    pub supplier_name: Option<String>,
    pub category_id: Option<String>,
    pub category_name: Option<String>,
    pub purchase_id: Option<String>,
    pub amount_cents: i64,
    pub due_date: String,
    pub paid_amount_cents: i64,
    pub paid_at: Option<String>,
    pub status: String,
    pub notes: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateAccountPayablePayload {
    pub description: String,
    pub supplier_id: Option<String>,
    pub category_id: Option<String>,
    pub amount_cents: i64,
    pub due_date: String,
    pub notes: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct AccountReceivableDetail {
    pub id: String,
    pub description: String,
    pub customer_id: Option<String>,
    pub customer_name: Option<String>,
    pub sale_id: Option<String>,
    pub amount_cents: i64,
    pub due_date: String,
    pub received_amount_cents: i64,
    pub received_at: Option<String>,
    pub status: String,
    pub notes: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateAccountReceivablePayload {
    pub description: String,
    pub customer_id: Option<String>,
    pub amount_cents: i64,
    pub due_date: String,
    pub notes: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct FinancialSummary {
    pub total_payable_pending_cents: i64,
    pub total_payable_paid_cents: i64,
    pub total_payable_overdue_cents: i64,
    pub total_receivable_pending_cents: i64,
    pub total_receivable_received_cents: i64,
    pub total_receivable_overdue_cents: i64,
}

#[tauri::command]
pub fn list_financial_categories(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
) -> Result<Vec<FinancialCategory>, String> {
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare("SELECT id, name, type, color_hex FROM financial_categories ORDER BY type, name")
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |r| {
            Ok(FinancialCategory {
                id: r.get(0)?,
                name: r.get(1)?,
                category_type: r.get(2)?,
                color_hex: r.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?;

    Ok(rows.filter_map(Result::ok).collect())
}

#[tauri::command]
pub fn list_accounts_payable(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    status: Option<String>,
) -> Result<Vec<AccountPayableDetail>, String> {
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let today = chrono::Local::now().format("%Y-%m-%d").to_string();

    let query = match status {
        Some(s) if !s.is_empty() && s != "all" => {
            let mut stmt = conn
                .prepare(
                    "SELECT p.id, p.description, p.supplier_id, s.name, p.category_id, c.name, 
                            p.purchase_id, p.amount_cents, p.due_date, p.paid_amount_cents, p.paid_at, 
                            CASE 
                                WHEN p.status = 'pending' AND p.due_date < ?1 THEN 'overdue' 
                                ELSE p.status 
                            END as dynamic_status,
                            p.notes, p.created_at
                     FROM accounts_payable p
                     LEFT JOIN suppliers s ON p.supplier_id = s.id
                     LEFT JOIN financial_categories c ON p.category_id = c.id
                     WHERE p.status != 'canceled' AND (
                        (?2 = 'overdue' AND p.status = 'pending' AND p.due_date < ?1) OR
                        (?2 = 'pending' AND p.status = 'pending' AND p.due_date >= ?1) OR
                        (?2 = 'paid' AND p.status = 'paid')
                     )
                     ORDER BY p.due_date ASC",
                )
                .map_err(|e| e.to_string())?;

            let rows = stmt
                .query_map(rusqlite::params![today, s], |r| {
                    Ok(AccountPayableDetail {
                        id: r.get(0)?,
                        description: r.get(1)?,
                        supplier_id: r.get(2)?,
                        supplier_name: r.get(3)?,
                        category_id: r.get(4)?,
                        category_name: r.get(5)?,
                        purchase_id: r.get(6)?,
                        amount_cents: r.get(7)?,
                        due_date: r.get(8)?,
                        paid_amount_cents: r.get(9)?,
                        paid_at: r.get(10)?,
                        status: r.get(11)?,
                        notes: r.get(12)?,
                        created_at: r.get(13)?,
                    })
                })
                .map_err(|e| e.to_string())?;

            rows.filter_map(Result::ok).collect()
        }
        _ => {
            let mut stmt = conn
                .prepare(
                    "SELECT p.id, p.description, p.supplier_id, s.name, p.category_id, c.name, 
                            p.purchase_id, p.amount_cents, p.due_date, p.paid_amount_cents, p.paid_at, 
                            CASE 
                                WHEN p.status = 'pending' AND p.due_date < ?1 THEN 'overdue' 
                                ELSE p.status 
                            END as dynamic_status,
                            p.notes, p.created_at
                     FROM accounts_payable p
                     LEFT JOIN suppliers s ON p.supplier_id = s.id
                     LEFT JOIN financial_categories c ON p.category_id = c.id
                     WHERE p.status != 'canceled'
                     ORDER BY p.due_date ASC",
                )
                .map_err(|e| e.to_string())?;

            let rows = stmt
                .query_map([today], |r| {
                    Ok(AccountPayableDetail {
                        id: r.get(0)?,
                        description: r.get(1)?,
                        supplier_id: r.get(2)?,
                        supplier_name: r.get(3)?,
                        category_id: r.get(4)?,
                        category_name: r.get(5)?,
                        purchase_id: r.get(6)?,
                        amount_cents: r.get(7)?,
                        due_date: r.get(8)?,
                        paid_amount_cents: r.get(9)?,
                        paid_at: r.get(10)?,
                        status: r.get(11)?,
                        notes: r.get(12)?,
                        created_at: r.get(13)?,
                    })
                })
                .map_err(|e| e.to_string())?;

            rows.filter_map(Result::ok).collect()
        }
    };

    Ok(query)
}

#[tauri::command]
pub fn create_account_payable(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payload: CreateAccountPayablePayload,
) -> Result<AccountPayableDetail, String> {
    session.require_permission("financial.manage")?;
    require_licensed_module_write(&db, &app_handle, "financial")?;

    if payload.description.trim().is_empty() {
        return Err("A descrição da conta a pagar é obrigatória".to_string());
    }
    if payload.amount_cents <= 0 {
        return Err("O valor deve ser positivo".to_string());
    }

    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let id = format!("pay-{}", Uuid::new_v4().simple());
    let now = chrono::Local::now().to_rfc3339();

    conn.execute(
        "INSERT INTO accounts_payable (id, description, supplier_id, category_id, amount_cents, due_date, status, notes, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'pending', ?7, ?8)",
        rusqlite::params![
            id,
            payload.description.trim(),
            payload.supplier_id.as_deref(),
            payload.category_id.as_deref(),
            payload.amount_cents,
            payload.due_date.trim(),
            payload.notes.as_deref().map(|s| s.trim()),
            now
        ],
    )
    .map_err(|e| format!("Erro ao criar conta a pagar: {}", e))?;

    let supplier_name = if let Some(ref sid) = payload.supplier_id {
        conn.query_row("SELECT name FROM suppliers WHERE id = ?1", [sid], |r| r.get(0)).ok()
    } else {
        None
    };

    let category_name = if let Some(ref cid) = payload.category_id {
        conn.query_row("SELECT name FROM financial_categories WHERE id = ?1", [cid], |r| r.get(0)).ok()
    } else {
        None
    };

    Ok(AccountPayableDetail {
        id,
        description: payload.description.trim().to_string(),
        supplier_id: payload.supplier_id,
        supplier_name,
        category_id: payload.category_id,
        category_name,
        purchase_id: None,
        amount_cents: payload.amount_cents,
        due_date: payload.due_date.trim().to_string(),
        paid_amount_cents: 0,
        paid_at: None,
        status: "pending".to_string(),
        notes: payload.notes,
        created_at: now,
    })
}

#[tauri::command]
pub fn pay_account_payable(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payable_id: String,
    paid_amount_cents: Option<i64>,
) -> Result<bool, String> {
    let actor = session.require_permission("financial.manage")?;
    require_licensed_module_write(&db, &app_handle, "financial")?;

    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let (current_amount, status): (i64, String) = conn
        .query_row(
            "SELECT amount_cents, status FROM accounts_payable WHERE id = ?1",
            [&payable_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|_| "Conta a pagar não encontrada".to_string())?;

    if status == "paid" {
        return Err("Esta conta já foi liquidada".to_string());
    }
    if status == "canceled" {
        return Err("Esta conta foi cancelada e não pode ser paga".to_string());
    }

    let final_paid = paid_amount_cents.unwrap_or(current_amount);
    if final_paid <= 0 {
        return Err("O valor pago deve ser maior que zero".to_string());
    }

    let now = chrono::Local::now().to_rfc3339();

    let rows = conn
        .execute(
            "UPDATE accounts_payable 
             SET status = 'paid', paid_amount_cents = ?1, paid_at = ?2
             WHERE id = ?3",
            rusqlite::params![final_paid, now, payable_id],
        )
        .map_err(|e| e.to_string())?;

    let _ = conn.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'PAY_ACCOUNT_PAYABLE', 'accounts_payable', ?3, ?4, 'local', ?5)",
        rusqlite::params![
            Uuid::new_v4().to_string(),
            actor.id,
            payable_id,
            serde_json::json!({ "paid_amount_cents": final_paid }).to_string(),
            now
        ],
    );

    Ok(rows > 0)
}

#[tauri::command]
pub fn cancel_account_payable(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payable_id: String,
) -> Result<bool, String> {
    let actor = session.require_permission("financial.manage")?;
    require_licensed_module_write(&db, &app_handle, "financial")?;

    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let rows = conn
        .execute(
            "UPDATE accounts_payable SET status = 'canceled' WHERE id = ?1",
            [&payable_id],
        )
        .map_err(|e| e.to_string())?;

    let _ = conn.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'CANCEL_ACCOUNT_PAYABLE', 'accounts_payable', ?3, '{}', 'local', ?4)",
        rusqlite::params![
            Uuid::new_v4().to_string(),
            actor.id,
            payable_id,
            chrono::Utc::now().to_rfc3339()
        ],
    );

    Ok(rows > 0)
}

#[tauri::command]
pub fn list_accounts_receivable(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    status: Option<String>,
) -> Result<Vec<AccountReceivableDetail>, String> {
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let today = chrono::Local::now().format("%Y-%m-%d").to_string();

    let query = match status {
        Some(s) if !s.is_empty() && s != "all" => {
            let mut stmt = conn
                .prepare(
                    "SELECT r.id, r.description, r.customer_id, c.name, r.sale_id, r.amount_cents, 
                            r.due_date, r.received_amount_cents, r.received_at,
                            CASE 
                                WHEN r.status = 'pending' AND r.due_date < ?1 THEN 'overdue' 
                                ELSE r.status 
                            END as dynamic_status,
                            r.notes, r.created_at
                     FROM accounts_receivable r
                     LEFT JOIN customers c ON r.customer_id = c.id
                     WHERE r.status != 'canceled' AND (
                        (?2 = 'overdue' AND r.status = 'pending' AND r.due_date < ?1) OR
                        (?2 = 'pending' AND r.status = 'pending' AND r.due_date >= ?1) OR
                        (?2 = 'received' AND r.status = 'received')
                     )
                     ORDER BY r.due_date ASC",
                )
                .map_err(|e| e.to_string())?;

            let rows = stmt
                .query_map(rusqlite::params![today, s], |r| {
                    Ok(AccountReceivableDetail {
                        id: r.get(0)?,
                        description: r.get(1)?,
                        customer_id: r.get(2)?,
                        customer_name: r.get(3)?,
                        sale_id: r.get(4)?,
                        amount_cents: r.get(5)?,
                        due_date: r.get(6)?,
                        received_amount_cents: r.get(7)?,
                        received_at: r.get(8)?,
                        status: r.get(9)?,
                        notes: r.get(10)?,
                        created_at: r.get(11)?,
                    })
                })
                .map_err(|e| e.to_string())?;

            rows.filter_map(Result::ok).collect()
        }
        _ => {
            let mut stmt = conn
                .prepare(
                    "SELECT r.id, r.description, r.customer_id, c.name, r.sale_id, r.amount_cents, 
                            r.due_date, r.received_amount_cents, r.received_at,
                            CASE 
                                WHEN r.status = 'pending' AND r.due_date < ?1 THEN 'overdue' 
                                ELSE r.status 
                            END as dynamic_status,
                            r.notes, r.created_at
                     FROM accounts_receivable r
                     LEFT JOIN customers c ON r.customer_id = c.id
                     WHERE r.status != 'canceled'
                     ORDER BY r.due_date ASC",
                )
                .map_err(|e| e.to_string())?;

            let rows = stmt
                .query_map([today], |r| {
                    Ok(AccountReceivableDetail {
                        id: r.get(0)?,
                        description: r.get(1)?,
                        customer_id: r.get(2)?,
                        customer_name: r.get(3)?,
                        sale_id: r.get(4)?,
                        amount_cents: r.get(5)?,
                        due_date: r.get(6)?,
                        received_amount_cents: r.get(7)?,
                        received_at: r.get(8)?,
                        status: r.get(9)?,
                        notes: r.get(10)?,
                        created_at: r.get(11)?,
                    })
                })
                .map_err(|e| e.to_string())?;

            rows.filter_map(Result::ok).collect()
        }
    };

    Ok(query)
}

#[tauri::command]
pub fn create_account_receivable(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payload: CreateAccountReceivablePayload,
) -> Result<AccountReceivableDetail, String> {
    session.require_permission("financial.manage")?;
    require_licensed_module_write(&db, &app_handle, "financial")?;

    if payload.description.trim().is_empty() {
        return Err("A descrição da conta a receber é obrigatória".to_string());
    }
    if payload.amount_cents <= 0 {
        return Err("O valor deve ser positivo".to_string());
    }

    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let id = format!("rec-{}", Uuid::new_v4().simple());
    let now = chrono::Local::now().to_rfc3339();

    conn.execute(
        "INSERT INTO accounts_receivable (id, description, customer_id, amount_cents, due_date, status, notes, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 'pending', ?6, ?7)",
        rusqlite::params![
            id,
            payload.description.trim(),
            payload.customer_id.as_deref(),
            payload.amount_cents,
            payload.due_date.trim(),
            payload.notes.as_deref().map(|s| s.trim()),
            now
        ],
    )
    .map_err(|e| format!("Erro ao criar conta a receber: {}", e))?;

    let customer_name = if let Some(ref cid) = payload.customer_id {
        conn.query_row("SELECT name FROM customers WHERE id = ?1", [cid], |r| r.get(0)).ok()
    } else {
        None
    };

    Ok(AccountReceivableDetail {
        id,
        description: payload.description.trim().to_string(),
        customer_id: payload.customer_id,
        customer_name,
        sale_id: None,
        amount_cents: payload.amount_cents,
        due_date: payload.due_date.trim().to_string(),
        received_amount_cents: 0,
        received_at: None,
        status: "pending".to_string(),
        notes: payload.notes,
        created_at: now,
    })
}

#[tauri::command]
pub fn receive_account_receivable(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    receivable_id: String,
    received_amount_cents: Option<i64>,
) -> Result<bool, String> {
    let actor = session.require_permission("financial.manage")?;
    require_licensed_module_write(&db, &app_handle, "financial")?;

    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let (current_amount, status): (i64, String) = conn
        .query_row(
            "SELECT amount_cents, status FROM accounts_receivable WHERE id = ?1",
            [&receivable_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|_| "Conta a receber não encontrada".to_string())?;

    if status == "received" {
        return Err("Esta conta já foi recebida".to_string());
    }
    if status == "canceled" {
        return Err("Esta conta foi cancelada e não pode ser recebida".to_string());
    }

    let final_received = received_amount_cents.unwrap_or(current_amount);
    if final_received <= 0 {
        return Err("O valor recebido deve ser maior que zero".to_string());
    }

    let now = chrono::Local::now().to_rfc3339();

    let rows = conn
        .execute(
            "UPDATE accounts_receivable 
             SET status = 'received', received_amount_cents = ?1, received_at = ?2
             WHERE id = ?3",
            rusqlite::params![final_received, now, receivable_id],
        )
        .map_err(|e| e.to_string())?;

    let _ = conn.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'RECEIVE_ACCOUNT_RECEIVABLE', 'accounts_receivable', ?3, ?4, 'local', ?5)",
        rusqlite::params![
            Uuid::new_v4().to_string(),
            actor.id,
            receivable_id,
            serde_json::json!({ "received_amount_cents": final_received }).to_string(),
            now
        ],
    );

    Ok(rows > 0)
}

#[tauri::command]
pub fn cancel_account_receivable(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    receivable_id: String,
) -> Result<bool, String> {
    let actor = session.require_permission("financial.manage")?;
    require_licensed_module_write(&db, &app_handle, "financial")?;

    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let rows = conn
        .execute(
            "UPDATE accounts_receivable SET status = 'canceled' WHERE id = ?1",
            [&receivable_id],
        )
        .map_err(|e| e.to_string())?;

    let _ = conn.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'CANCEL_ACCOUNT_RECEIVABLE', 'accounts_receivable', ?3, '{}', 'local', ?4)",
        rusqlite::params![
            Uuid::new_v4().to_string(),
            actor.id,
            receivable_id,
            chrono::Utc::now().to_rfc3339()
        ],
    );

    Ok(rows > 0)
}

#[tauri::command]
pub fn get_financial_summary(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
) -> Result<FinancialSummary, String> {
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let today = chrono::Local::now().format("%Y-%m-%d").to_string();

    let payable_pending: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(amount_cents), 0) FROM accounts_payable WHERE status = 'pending' AND due_date >= ?1",
            [&today],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let payable_paid: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(paid_amount_cents), 0) FROM accounts_payable WHERE status = 'paid'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let payable_overdue: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(amount_cents), 0) FROM accounts_payable WHERE status = 'pending' AND due_date < ?1",
            [&today],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let receivable_pending: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(amount_cents), 0) FROM accounts_receivable WHERE status = 'pending' AND due_date >= ?1",
            [&today],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let receivable_received: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(received_amount_cents), 0) FROM accounts_receivable WHERE status = 'received'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let receivable_overdue: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(amount_cents), 0) FROM accounts_receivable WHERE status = 'pending' AND due_date < ?1",
            [&today],
            |r| r.get(0),
        )
        .unwrap_or(0);

    Ok(FinancialSummary {
        total_payable_pending_cents: payable_pending,
        total_payable_paid_cents: payable_paid,
        total_payable_overdue_cents: payable_overdue,
        total_receivable_pending_cents: receivable_pending,
        total_receivable_received_cents: receivable_received,
        total_receivable_overdue_cents: receivable_overdue,
    })
}
