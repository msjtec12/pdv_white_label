use rusqlite::params;
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;
use crate::db::DatabaseManager;

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct CreateSaleItemPayload {
    pub product_id: String,
    pub variant_id: Option<String>,
    pub product_name: String,
    pub unit_price_cents: i64,
    pub cost_price_cents: i64,
    pub quantity: f64,
    pub discount_cents: i64,
    pub total_cents: i64,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct CreateSalePaymentPayload {
    pub method: String, // "cash", "pix", "debit_card", "credit_card", "voucher", "store_credit"
    pub amount_cents: i64,
    pub installments: Option<i64>,
    pub reference_code: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreateSalePayload {
    pub session_id: String,
    pub cashier_id: String,
    pub customer_id: Option<String>,
    pub discount_cents: i64,
    pub notes: Option<String>,
    pub items: Vec<CreateSaleItemPayload>,
    pub payments: Vec<CreateSalePaymentPayload>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaleDetail {
    pub id: String,
    pub session_id: String,
    pub cashier_id: String,
    pub cashier_name: String,
    pub customer_id: Option<String>,
    pub sale_number: i64,
    pub subtotal_cents: i64,
    pub discount_cents: i64,
    pub total_cents: i64,
    pub change_cents: i64,
    pub status: String,
    pub notes: Option<String>,
    pub created_at: String,
    pub items: Vec<CreateSaleItemPayload>,
    pub payments: Vec<CreateSalePaymentPayload>,
}

#[derive(Debug, Deserialize)]
pub struct CancelSalePayload {
    pub sale_id: String,
    pub canceled_by_user_id: String,
    pub cancel_reason: String,
}

#[derive(Debug, Deserialize)]
pub struct SuspendSalePayload {
    pub session_id: String,
    pub cashier_id: String,
    pub customer_name: Option<String>,
    pub items: Vec<CreateSaleItemPayload>,
    pub discount_cents: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SuspendedSaleRecord {
    pub id: String,
    pub session_id: String,
    pub sale_number: i64,
    pub customer_name: Option<String>,
    pub total_cents: i64,
    pub items_count: usize,
    pub created_at: String,
    pub items: Vec<CreateSaleItemPayload>,
    pub discount_cents: i64,
}

#[tauri::command]
pub fn create_sale(
    db: State<'_, DatabaseManager>,
    payload: CreateSalePayload,
) -> Result<SaleDetail, String> {
    if payload.items.is_empty() {
        return Err("A venda deve conter pelo menos um item.".to_string());
    }

    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    let now = chrono::Utc::now().to_rfc3339();
    let sale_id = Uuid::new_v4().to_string();

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    // 1. Validar que a sessão de caixa existe e está aberta
    let session_status: String = tx
        .query_row(
            "SELECT status FROM pos_sessions WHERE id = ?1",
            params![payload.session_id],
            |r| r.get(0),
        )
        .map_err(|_| "Sessão de caixa não encontrada.".to_string())?;

    if session_status != "open" {
        return Err("A sessão de caixa não está aberta para receber vendas.".to_string());
    }

    // 2. Obter próximo número sequencial de venda
    let last_number: i64 = tx
        .query_row("SELECT COALESCE(MAX(sale_number), 0) FROM sales", [], |r| r.get(0))
        .unwrap_or(0);
    let sale_number = last_number + 1;

    // 3. Somar subtotais dos itens
    let calculated_subtotal: i64 = payload.items.iter().map(|i| i.total_cents).sum();
    let final_total = (calculated_subtotal - payload.discount_cents).max(0);

    // 4. Somar pagamentos e calcular troco
    let total_paid: i64 = payload.payments.iter().map(|p| p.amount_cents).sum();

    if total_paid < final_total {
        return Err(format!(
            "Total pago (R$ {}) insuficiente para quitar o valor da venda (R$ {}).",
            total_paid as f64 / 100.0,
            final_total as f64 / 100.0
        ));
    }

    // Se houve dinheiro, troco é a diferença; se não houve dinheiro, o pagamento deve bater exatamente
    let has_cash = payload.payments.iter().any(|p| p.method == "cash");
    let change_cents = if has_cash {
        total_paid - final_total
    } else {
        if total_paid > final_total {
            return Err("Pagamentos que não envolvem dinheiro em espécie devem ser no valor exato da venda.".to_string());
        }
        0
    };

    // 5. Inserir venda principal
    tx.execute(
        "INSERT INTO sales (
            id, session_id, cashier_id, customer_id, sale_number,
            subtotal_cents, discount_cents, total_cents, change_cents,
            status, notes, created_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'completed', ?10, ?11)",
        params![
            sale_id,
            payload.session_id,
            payload.cashier_id,
            payload.customer_id,
            sale_number,
            calculated_subtotal,
            payload.discount_cents,
            final_total,
            change_cents,
            payload.notes,
            now
        ],
    ).map_err(|e| format!("Erro ao criar registro de venda: {}", e))?;

    // 6. Inserir itens da venda e baixar estoque atomicamente
    for item in &payload.items {
        let item_id = Uuid::new_v4().to_string();

        tx.execute(
            "INSERT INTO sale_items (
                id, sale_id, product_id, product_name, unit_price_cents,
                cost_price_cents, quantity, discount_cents, total_cents
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                item_id,
                sale_id,
                item.product_id,
                item.product_name,
                item.unit_price_cents,
                item.cost_price_cents,
                item.quantity,
                item.discount_cents,
                item.total_cents
            ],
        ).map_err(|e| format!("Erro ao inserir item da venda: {}", e))?;

        // Buscar estoque atual do produto
        let current_stock: f64 = tx
            .query_row(
                "SELECT current_stock FROM products WHERE id = ?1",
                params![item.product_id],
                |r| r.get(0),
            )
            .map_err(|_| format!("Produto '{}' não encontrado para baixa de estoque.", item.product_name))?;

        let new_stock = current_stock - item.quantity;

        // Atualizar produto
        tx.execute(
            "UPDATE products SET current_stock = ?1, updated_at = ?2 WHERE id = ?3",
            params![new_stock, now, item.product_id],
        ).map_err(|e| e.to_string())?;

        // Se for variante, baixar também na variante
        if let Some(var_id) = &item.variant_id {
            let var_stock: f64 = tx
                .query_row(
                    "SELECT current_stock FROM product_variants WHERE id = ?1",
                    params![var_id],
                    |r| r.get(0),
                )
                .unwrap_or(0.0);

            tx.execute(
                "UPDATE product_variants SET current_stock = ?1, updated_at = ?2 WHERE id = ?3",
                params![var_stock - item.quantity, now, var_id],
            ).map_err(|e| e.to_string())?;
        }

        // Registrar movimentação de estoque auditável
        let mov_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO stock_movements (
                id, product_id, sale_id, type, quantity, previous_stock, new_stock, reason, user_id, created_at
            ) VALUES (?1, ?2, ?3, 'sale', ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                mov_id,
                item.product_id,
                sale_id,
                item.quantity,
                current_stock,
                new_stock,
                format!("Venda #{}", sale_number),
                payload.cashier_id,
                now
            ],
        ).map_err(|e| e.to_string())?;
    }

    // 7. Inserir pagamentos
    for payment in &payload.payments {
        let pmt_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO sale_payments (
                id, sale_id, method, amount_cents, installments, reference_code, created_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                pmt_id,
                sale_id,
                payment.method,
                payment.amount_cents,
                payment.installments.unwrap_or(1),
                payment.reference_code,
                now
            ],
        ).map_err(|e| format!("Erro ao registrar pagamento: {}", e))?;
    }

    // 8. Obter nome do operador
    let cashier_name: String = tx
        .query_row(
            "SELECT name FROM users WHERE id = ?1",
            params![payload.cashier_id],
            |r| r.get(0),
        )
        .unwrap_or_else(|_| "Operador".to_string());

    // 9. Registrar Auditoria
    let audit_id = Uuid::new_v4().to_string();
    let _ = tx.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'COMPLETE_SALE', 'sales', ?3, ?4, 'local', ?5)",
        params![
            audit_id,
            payload.cashier_id,
            sale_id,
            format!(
                "{{\"sale_number\":{},\"total_cents\":{},\"items_count\":{}}}",
                sale_number, final_total, payload.items.len()
            ),
            now
        ],
    );

    // 10. Registrar na fila de sincronização (outbox)
    let sync_id = Uuid::new_v4().to_string();
    let _ = tx.execute(
        "INSERT INTO sync_queue (id, entity_name, entity_id, operation, payload_json, attempts, status, created_at)
         VALUES (?1, 'sales', ?2, 'INSERT', ?3, 0, 'pending', ?4)",
        params![
            sync_id,
            sale_id,
            format!("{{\"sale_number\":{},\"total\":{}}}", sale_number, final_total),
            now
        ],
    );

    tx.commit().map_err(|e| e.to_string())?;

    Ok(SaleDetail {
        id: sale_id,
        session_id: payload.session_id,
        cashier_id: payload.cashier_id,
        cashier_name,
        customer_id: payload.customer_id,
        sale_number,
        subtotal_cents: calculated_subtotal,
        discount_cents: payload.discount_cents,
        total_cents: final_total,
        change_cents,
        status: "completed".to_string(),
        notes: payload.notes,
        created_at: now,
        items: payload.items,
        payments: payload.payments,
    })
}

#[tauri::command]
pub fn cancel_sale(
    db: State<'_, DatabaseManager>,
    payload: CancelSalePayload,
) -> Result<bool, String> {
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    let now = chrono::Utc::now().to_rfc3339();

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    // 1. Verificar status da venda
    let (status, sale_number): (String, i64) = tx
        .query_row(
            "SELECT status, sale_number FROM sales WHERE id = ?1",
            params![payload.sale_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|_| "Venda não encontrada.".to_string())?;

    if status != "completed" {
        return Err(format!("A venda não pode ser cancelada pois seu status atual é '{}'.", status));
    }

    // 2. Estornar estoque de todos os itens da venda
    let items_to_return: Vec<(String, f64)> = {
        let mut item_stmt = tx
            .prepare("SELECT product_id, quantity FROM sale_items WHERE sale_id = ?1")
            .map_err(|e| e.to_string())?;

        let res = item_stmt
            .query_map(params![payload.sale_id], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .collect();
        res
    };

    for (product_id, qty) in items_to_return {
        let current_stock: f64 = tx
            .query_row("SELECT current_stock FROM products WHERE id = ?1", params![product_id], |r| r.get(0))
            .unwrap_or(0.0);

        let new_stock = current_stock + qty;

        tx.execute(
            "UPDATE products SET current_stock = ?1, updated_at = ?2 WHERE id = ?3",
            params![new_stock, now, product_id],
        ).map_err(|e| e.to_string())?;

        let mov_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO stock_movements (
                id, product_id, sale_id, type, quantity, previous_stock, new_stock, reason, user_id, created_at
            ) VALUES (?1, ?2, ?3, 'cancel_sale', ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                mov_id,
                product_id,
                payload.sale_id,
                qty,
                current_stock,
                new_stock,
                format!("Estorno de cancelamento da Venda #{}", sale_number),
                payload.canceled_by_user_id,
                now
            ],
        ).map_err(|e| e.to_string())?;
    }

    // 3. Atualizar status da venda para 'canceled'
    tx.execute(
        "UPDATE sales SET
            status = 'canceled',
            canceled_at = ?1,
            cancel_reason = ?2,
            canceled_by_user_id = ?3
         WHERE id = ?4",
        params![now, payload.cancel_reason, payload.canceled_by_user_id, payload.sale_id],
    ).map_err(|e| e.to_string())?;

    // 4. Auditoria
    let audit_id = Uuid::new_v4().to_string();
    let _ = tx.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'CANCEL_SALE', 'sales', ?3, ?4, 'local', ?5)",
        params![
            audit_id,
            payload.canceled_by_user_id,
            payload.sale_id,
            format!("{{\"sale_number\":{},\"reason\":\"{}\"}}", sale_number, payload.cancel_reason),
            now
        ],
    );

    tx.commit().map_err(|e| e.to_string())?;

    Ok(true)
}

#[tauri::command]
pub fn suspend_sale(
    db: State<'_, DatabaseManager>,
    payload: SuspendSalePayload,
) -> Result<String, String> {
    if payload.items.is_empty() {
        return Err("Não há itens para suspender na venda.".to_string());
    }

    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    let now = chrono::Utc::now().to_rfc3339();
    let sale_id = Uuid::new_v4().to_string();

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let last_number: i64 = tx
        .query_row("SELECT COALESCE(MAX(sale_number), 0) FROM sales", [], |r| r.get(0))
        .unwrap_or(0);
    let sale_number = last_number + 1;

    let subtotal: i64 = payload.items.iter().map(|i| i.total_cents).sum();
    let total = (subtotal - payload.discount_cents).max(0);

    tx.execute(
        "INSERT INTO sales (
            id, session_id, cashier_id, sale_number, subtotal_cents,
            discount_cents, total_cents, change_cents, status, notes, created_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, 'suspended', ?8, ?9)",
        params![
            sale_id,
            payload.session_id,
            payload.cashier_id,
            sale_number,
            subtotal,
            payload.discount_cents,
            total,
            payload.customer_name,
            now
        ],
    ).map_err(|e| e.to_string())?;

    for item in &payload.items {
        let item_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO sale_items (
                id, sale_id, product_id, product_name, unit_price_cents,
                cost_price_cents, quantity, discount_cents, total_cents
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                item_id,
                sale_id,
                item.product_id,
                item.product_name,
                item.unit_price_cents,
                item.cost_price_cents,
                item.quantity,
                item.discount_cents,
                item.total_cents
            ],
        ).map_err(|e| e.to_string())?;
    }

    tx.commit().map_err(|e| e.to_string())?;

    Ok(sale_id)
}

#[tauri::command]
pub fn list_suspended_sales(
    db: State<'_, DatabaseManager>,
    session_id: String,
) -> Result<Vec<SuspendedSaleRecord>, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare(
            "SELECT id, session_id, sale_number, notes, total_cents, discount_cents, created_at
             FROM sales
             WHERE session_id = ?1 AND status = 'suspended'
             ORDER BY created_at DESC",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map(params![session_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, Option<String>>(3)?,
                row.get::<_, i64>(4)?,
                row.get::<_, i64>(5)?,
                row.get::<_, String>(6)?,
            ))
        })
        .map_err(|e| e.to_string())?;

    let mut list = Vec::new();

    for r in rows.filter_map(Result::ok) {
        let (id, s_id, s_num, notes, total_cents, discount_cents, created_at) = r;

        let mut item_stmt = conn
            .prepare(
                "SELECT product_id, product_name, unit_price_cents, cost_price_cents, quantity, discount_cents, total_cents
                 FROM sale_items WHERE sale_id = ?1",
            )
            .map_err(|e| e.to_string())?;

        let items: Vec<CreateSaleItemPayload> = item_stmt
            .query_map(params![id], |ir| {
                Ok(CreateSaleItemPayload {
                    product_id: ir.get(0)?,
                    variant_id: None,
                    product_name: ir.get(1)?,
                    unit_price_cents: ir.get(2)?,
                    cost_price_cents: ir.get(3)?,
                    quantity: ir.get(4)?,
                    discount_cents: ir.get(5)?,
                    total_cents: ir.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .collect();

        list.push(SuspendedSaleRecord {
            id,
            session_id: s_id,
            sale_number: s_num,
            customer_name: notes,
            total_cents,
            items_count: items.len(),
            created_at,
            items,
            discount_cents,
        });
    }

    Ok(list)
}

#[tauri::command]
pub fn resume_suspended_sale(
    db: State<'_, DatabaseManager>,
    sale_id: String,
) -> Result<SuspendedSaleRecord, String> {
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let (id, s_id, s_num, notes, total_cents, discount_cents, created_at): (String, String, i64, Option<String>, i64, i64, String) = tx
        .query_row(
            "SELECT id, session_id, sale_number, notes, total_cents, discount_cents, created_at
             FROM sales WHERE id = ?1 AND status = 'suspended'",
            params![sale_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?)),
        )
        .map_err(|_| "Venda suspensa não encontrada.".to_string())?;

    let items: Vec<CreateSaleItemPayload> = {
        let mut item_stmt = tx
            .prepare(
                "SELECT product_id, product_name, unit_price_cents, cost_price_cents, quantity, discount_cents, total_cents
                 FROM sale_items WHERE sale_id = ?1",
            )
            .map_err(|e| e.to_string())?;

        let res = item_stmt
            .query_map(params![sale_id], |ir| {
                Ok(CreateSaleItemPayload {
                    product_id: ir.get(0)?,
                    variant_id: None,
                    product_name: ir.get(1)?,
                    unit_price_cents: ir.get(2)?,
                    cost_price_cents: ir.get(3)?,
                    quantity: ir.get(4)?,
                    discount_cents: ir.get(5)?,
                    total_cents: ir.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .collect();
        res
    };

    // Deletar o registro de suspensão para ser recriado como completed ao finalizar
    tx.execute("DELETE FROM sale_items WHERE sale_id = ?1", params![sale_id])
        .map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM sales WHERE id = ?1", params![sale_id])
        .map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;

    Ok(SuspendedSaleRecord {
        id,
        session_id: s_id,
        sale_number: s_num,
        customer_name: notes,
        total_cents,
        items_count: items.len(),
        created_at,
        items,
        discount_cents,
    })
}

#[tauri::command]
pub fn list_recent_sales(
    db: State<'_, DatabaseManager>,
    limit: i64,
) -> Result<Vec<SaleDetail>, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare(
            "SELECT s.id, s.session_id, s.cashier_id, u.name as cashier_name,
                    s.customer_id, s.sale_number, s.subtotal_cents, s.discount_cents,
                    s.total_cents, s.change_cents, s.status, s.notes, s.created_at
             FROM sales s
             LEFT JOIN users u ON s.cashier_id = u.id
             ORDER BY s.created_at DESC
             LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map(params![limit], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<String>>(3)?.unwrap_or_else(|| "Operador".to_string()),
                r.get::<_, Option<String>>(4)?,
                r.get::<_, i64>(5)?,
                r.get::<_, i64>(6)?,
                r.get::<_, i64>(7)?,
                r.get::<_, i64>(8)?,
                r.get::<_, i64>(9)?,
                r.get::<_, String>(10)?,
                r.get::<_, Option<String>>(11)?,
                r.get::<_, String>(12)?,
            ))
        })
        .map_err(|e| e.to_string())?;

    let mut sales = Vec::new();

    for row in rows.filter_map(Result::ok) {
        let (id, session_id, cashier_id, cashier_name, customer_id, sale_number,
             subtotal_cents, discount_cents, total_cents, change_cents, status, notes, created_at) = row;

        // Buscar itens da venda
        let mut item_stmt = conn
            .prepare("SELECT product_id, product_name, unit_price_cents, cost_price_cents, quantity, discount_cents, total_cents FROM sale_items WHERE sale_id = ?1")
            .map_err(|e| e.to_string())?;

        let items: Vec<CreateSaleItemPayload> = item_stmt
            .query_map(params![id], |ir| {
                Ok(CreateSaleItemPayload {
                    product_id: ir.get(0)?,
                    variant_id: None,
                    product_name: ir.get(1)?,
                    unit_price_cents: ir.get(2)?,
                    cost_price_cents: ir.get(3)?,
                    quantity: ir.get(4)?,
                    discount_cents: ir.get(5)?,
                    total_cents: ir.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .collect();

        // Buscar pagamentos da venda
        let mut pmt_stmt = conn
            .prepare("SELECT method, amount_cents, installments, reference_code FROM sale_payments WHERE sale_id = ?1")
            .map_err(|e| e.to_string())?;

        let payments: Vec<CreateSalePaymentPayload> = pmt_stmt
            .query_map(params![id], |pr| {
                Ok(CreateSalePaymentPayload {
                    method: pr.get(0)?,
                    amount_cents: pr.get(1)?,
                    installments: pr.get(2)?,
                    reference_code: pr.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .collect();

        sales.push(SaleDetail {
            id,
            session_id,
            cashier_id,
            cashier_name,
            customer_id,
            sale_number,
            subtotal_cents,
            discount_cents,
            total_cents,
            change_cents,
            status,
            notes,
            created_at,
            items,
            payments,
        });
    }

    Ok(sales)
}
