use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::auth::session::SessionManager;
use crate::commands::license::require_licensed_module_write;
use crate::commands::sales::calculate_line_gross_cents;
use crate::db::DatabaseManager;

#[derive(Debug, Serialize, Deserialize)]
pub struct PurchaseItemDetail {
    pub id: String,
    pub purchase_id: String,
    pub product_id: String,
    pub product_name: String,
    pub quantity: f64,
    pub unit_cost_cents: i64,
    pub total_cents: i64,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct PurchaseDetail {
    pub id: String,
    pub purchase_number: i64,
    pub supplier_id: Option<String>,
    pub supplier_name: Option<String>,
    pub invoice_number: Option<String>,
    pub total_cents: i64,
    pub status: String,
    pub notes: Option<String>,
    pub created_at: String,
    pub received_at: Option<String>,
    pub items: Vec<PurchaseItemDetail>,
}

#[derive(Debug, Deserialize)]
pub struct CreatePurchaseItemData {
    pub product_id: String,
    pub quantity: f64,
    pub unit_cost_cents: i64,
}

#[derive(Debug, Deserialize)]
pub struct CreatePurchasePayload {
    pub supplier_id: Option<String>,
    pub invoice_number: Option<String>,
    pub notes: Option<String>,
    pub items: Vec<CreatePurchaseItemData>,
}

#[derive(Debug, Deserialize)]
pub struct ReceivePurchasePayload {
    pub purchase_id: String,
    pub user_id: String,
    pub generate_account_payable: bool,
    pub due_date: Option<String>,
}

#[tauri::command]
pub fn list_purchases(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    limit: Option<i64>,
) -> Result<Vec<PurchaseDetail>, String> {
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let lim = limit.unwrap_or(50).clamp(1, 500);
    let mut stmt = conn
        .prepare(
            "SELECT p.id, p.purchase_number, p.supplier_id, s.name, p.invoice_number, 
                    p.total_cents, p.status, p.notes, p.created_at, p.received_at
             FROM purchases p
             LEFT JOIN suppliers s ON p.supplier_id = s.id
             ORDER BY p.purchase_number DESC
             LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;

    let purchase_rows = stmt
        .query_map([lim], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, Option<String>>(4)?,
                r.get::<_, i64>(5)?,
                r.get::<_, String>(6)?,
                r.get::<_, Option<String>>(7)?,
                r.get::<_, String>(8)?,
                r.get::<_, Option<String>>(9)?,
            ))
        })
        .map_err(|e| e.to_string())?;

    let mut purchases = Vec::new();

    for res in purchase_rows {
        let (id, p_num, sup_id, sup_name, inv_num, total, status, notes, created, received) =
            res.map_err(|e| e.to_string())?;

        let mut item_stmt = conn
            .prepare(
                "SELECT pi.id, pi.purchase_id, pi.product_id, p.name, pi.quantity, pi.unit_cost_cents, pi.total_cents
                 FROM purchase_items pi
                 JOIN products p ON pi.product_id = p.id
                 WHERE pi.purchase_id = ?1",
            )
            .map_err(|e| e.to_string())?;

        let items = item_stmt
            .query_map([&id], |ir| {
                Ok(PurchaseItemDetail {
                    id: ir.get(0)?,
                    purchase_id: ir.get(1)?,
                    product_id: ir.get(2)?,
                    product_name: ir.get(3)?,
                    quantity: ir.get(4)?,
                    unit_cost_cents: ir.get(5)?,
                    total_cents: ir.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .collect();

        purchases.push(PurchaseDetail {
            id,
            purchase_number: p_num,
            supplier_id: sup_id,
            supplier_name: sup_name,
            invoice_number: inv_num,
            total_cents: total,
            status,
            notes,
            created_at: created,
            received_at: received,
            items,
        });
    }

    Ok(purchases)
}

#[tauri::command]
pub fn create_purchase(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payload: CreatePurchasePayload,
) -> Result<PurchaseDetail, String> {
    session.require_permission("purchases.manage")?;
    require_licensed_module_write(&db, &app_handle, "purchases")?;
    if payload.items.is_empty() {
        return Err("A compra deve conter ao menos um item".to_string());
    }

    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let purchase_id = format!("pur-{}", Uuid::new_v4().simple());
    let now = chrono::Local::now().to_rfc3339();

    let next_num: i64 = tx
        .query_row(
            "SELECT COALESCE(MAX(purchase_number), 0) + 1 FROM purchases",
            [],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;

    let mut total_cents = 0i64;
    let mut items_detail = Vec::new();

    for it in &payload.items {
        if it.quantity <= 0.0 {
            return Err("A quantidade do item deve ser positiva".to_string());
        }
        if it.unit_cost_cents < 0 {
            return Err("O custo unitário não pode ser negativo".to_string());
        }

        let item_total = calculate_line_gross_cents(it.unit_cost_cents, it.quantity)?;
        total_cents = total_cents
            .checked_add(item_total)
            .ok_or_else(|| "Overflow no valor total da compra".to_string())?;

        let item_id = format!("pit-{}", Uuid::new_v4().simple());

        let product_name: String = tx
            .query_row(
                "SELECT name FROM products WHERE id = ?1",
                [&it.product_id],
                |r| r.get(0),
            )
            .map_err(|_| format!("Produto '{}' não encontrado", it.product_id))?;

        tx.execute(
            "INSERT INTO purchase_items (id, purchase_id, product_id, quantity, unit_cost_cents, total_cents)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            rusqlite::params![
                item_id,
                purchase_id,
                it.product_id,
                it.quantity,
                it.unit_cost_cents,
                item_total
            ],
        )
        .map_err(|e| e.to_string())?;

        items_detail.push(PurchaseItemDetail {
            id: item_id,
            purchase_id: purchase_id.clone(),
            product_id: it.product_id.clone(),
            product_name,
            quantity: it.quantity,
            unit_cost_cents: it.unit_cost_cents,
            total_cents: item_total,
        });
    }

    tx.execute(
        "INSERT INTO purchases (id, purchase_number, supplier_id, invoice_number, total_cents, status, notes, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 'pending', ?6, ?7)",
        rusqlite::params![
            purchase_id,
            next_num,
            payload.supplier_id.as_deref(),
            payload.invoice_number.as_deref().map(|s| s.trim()),
            total_cents,
            payload.notes.as_deref().map(|s| s.trim()),
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    let supplier_name = if let Some(ref sid) = payload.supplier_id {
        tx.query_row("SELECT name FROM suppliers WHERE id = ?1", [sid], |r| r.get(0)).ok()
    } else {
        None
    };

    tx.commit().map_err(|e| e.to_string())?;

    Ok(PurchaseDetail {
        id: purchase_id,
        purchase_number: next_num,
        supplier_id: payload.supplier_id,
        supplier_name,
        invoice_number: payload.invoice_number,
        total_cents,
        status: "pending".to_string(),
        notes: payload.notes,
        created_at: now,
        received_at: None,
        items: items_detail,
    })
}

#[tauri::command]
pub fn receive_purchase(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payload: ReceivePurchasePayload,
) -> Result<PurchaseDetail, String> {
    session.require_permission("purchases.manage")?;
    session.require_actor_matches_or_manager(&payload.user_id)?;
    require_licensed_module_write(&db, &app_handle, "purchases")?;
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let (p_num, sup_id, inv_num, total_cents, status): (i64, Option<String>, Option<String>, i64, String) = tx
        .query_row(
            "SELECT purchase_number, supplier_id, invoice_number, total_cents, status FROM purchases WHERE id = ?1",
            [&payload.purchase_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )
        .map_err(|_| "Compra não encontrada".to_string())?;

    if status != "pending" {
        return Err(format!("A compra não pode ser recebida pois está no status '{}'", status));
    }

    let now = chrono::Local::now().to_rfc3339();

    let items: Vec<(String, String, f64, i64, i64)> = {
        let mut stmt = tx
            .prepare(
                "SELECT pi.id, pi.product_id, pi.quantity, pi.unit_cost_cents, pi.total_cents
                 FROM purchase_items pi
                 WHERE pi.purchase_id = ?1",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map([&payload.purchase_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, f64>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, i64>(4)?,
                ))
            })
            .map_err(|e| e.to_string())?;

        rows.filter_map(Result::ok).collect()
    };

    let mut items_detail = Vec::new();

    for (_item_id, prod_id, qty, unit_cost, it_total) in items {
        let (prod_name, current_stock): (String, f64) = tx
            .query_row(
                "SELECT name, current_stock FROM products WHERE id = ?1",
                [&prod_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(|e| e.to_string())?;

        let new_stock = current_stock + qty;

        tx.execute(
            "UPDATE products 
             SET current_stock = ?1, cost_price_cents = ?2, updated_at = ?3 
             WHERE id = ?4",
            rusqlite::params![new_stock, unit_cost, now, prod_id],
        )
        .map_err(|e| e.to_string())?;

        let mov_id = format!("mov-{}", Uuid::new_v4().simple());
        tx.execute(
            "INSERT INTO stock_movements (id, product_id, type, quantity, previous_stock, new_stock, reason, user_id, created_at)
             VALUES (?1, ?2, 'purchase', ?3, ?4, ?5, ?6, ?7, ?8)",
            rusqlite::params![
                mov_id,
                prod_id,
                qty,
                current_stock,
                new_stock,
                format!("Entrada por Compra #{}", p_num),
                payload.user_id,
                now
            ],
        )
        .map_err(|e| e.to_string())?;

        items_detail.push(PurchaseItemDetail {
            id: _item_id,
            purchase_id: payload.purchase_id.clone(),
            product_id: prod_id,
            product_name: prod_name,
            quantity: qty,
            unit_cost_cents: unit_cost,
            total_cents: it_total,
        });
    }

    tx.execute(
        "UPDATE purchases SET status = 'received', received_at = ?1 WHERE id = ?2",
        rusqlite::params![now, payload.purchase_id],
    )
    .map_err(|e| e.to_string())?;

    if payload.generate_account_payable {
        let payable_id = format!("pay-{}", Uuid::new_v4().simple());
        let default_due = (chrono::Local::now() + chrono::Duration::days(30)).format("%Y-%m-%d").to_string();
        let due_date = payload.due_date.unwrap_or(default_due);
        let desc = format!("Compra #{} - NF {}", p_num, inv_num.as_deref().unwrap_or("S/N"));

        tx.execute(
            "INSERT INTO accounts_payable (id, description, supplier_id, category_id, purchase_id, amount_cents, due_date, status, created_at)
             VALUES (?1, ?2, ?3, 'cat-fin-03', ?4, ?5, ?6, 'pending', ?7)",
            rusqlite::params![
                payable_id,
                desc,
                sup_id.as_deref(),
                payload.purchase_id,
                total_cents,
                due_date,
                now
            ],
        )
        .map_err(|e| e.to_string())?;
    }

    let audit_id = format!("aud-{}", Uuid::new_v4().simple());
    tx.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, created_at)
         VALUES (?1, ?2, 'RECEIVE_PURCHASE', 'purchases', ?3, ?4, ?5)",
        rusqlite::params![
            audit_id,
            payload.user_id,
            payload.purchase_id,
            format!("{{\"purchase_number\": {}, \"total_cents\": {}}}", p_num, total_cents),
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    let supplier_name = if let Some(ref sid) = sup_id {
        tx.query_row("SELECT name FROM suppliers WHERE id = ?1", [sid], |r| r.get(0)).ok()
    } else {
        None
    };

    tx.commit().map_err(|e| e.to_string())?;

    Ok(PurchaseDetail {
        id: payload.purchase_id,
        purchase_number: p_num,
        supplier_id: sup_id,
        supplier_name,
        invoice_number: inv_num,
        total_cents,
        status: "received".to_string(),
        notes: None,
        created_at: now.clone(),
        received_at: Some(now),
        items: items_detail,
    })
}

#[tauri::command]
pub fn cancel_purchase(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    purchase_id: String,
) -> Result<bool, String> {
    session.require_permission("purchases.manage")?;
    require_licensed_module_write(&db, &app_handle, "purchases")?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let status: String = conn
        .query_row(
            "SELECT status FROM purchases WHERE id = ?1",
            [&purchase_id],
            |r| r.get(0),
        )
        .map_err(|_| "Compra não encontrada".to_string())?;

    if status != "pending" {
        return Err("Apenas compras pendentes podem ser canceladas sem estorno".to_string());
    }

    let rows = conn
        .execute(
            "UPDATE purchases SET status = 'canceled' WHERE id = ?1",
            [&purchase_id],
        )
        .map_err(|e| e.to_string())?;

    Ok(rows > 0)
}
