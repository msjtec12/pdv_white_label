use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;
use crate::auth::session::SessionManager;
use crate::commands::license::require_licensed_module_write;
use crate::db::DatabaseManager;

const VALID_PAYMENT_METHODS: &[&str] = &[
    "cash",
    "pix",
    "debit_card",
    "credit_card",
    "voucher",
    "store_credit",
];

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

fn format_brl_cents(cents: i64) -> String {
    let sign = if cents < 0 { "-" } else { "" };
    let abs = cents.abs();
    format!("{}R$ {},{:02}", sign, abs / 100, abs % 100)
}

/// Calcula valor bruto de um item em centavos inteiros usando milésimos de unidade (sem erro de float).
pub fn calculate_line_gross_cents(unit_price_cents: i64, quantity: f64) -> Result<i64, String> {
    if !quantity.is_finite() || quantity <= 0.0 {
        return Err("Quantidade do item deve ser maior que zero.".to_string());
    }
    if unit_price_cents < 0 {
        return Err("Preço unitário inválido.".to_string());
    }
    let qty_millis = (quantity * 1000.0).round() as i128;
    if qty_millis <= 0 {
        return Err("Quantidade do item inválida.".to_string());
    }
    let gross = (unit_price_cents as i128)
        .checked_mul(qty_millis)
        .and_then(|v| v.checked_add(500))
        .map(|v| v / 1000)
        .ok_or_else(|| "Overflow no cálculo do subtotal do item.".to_string())?;

    i64::try_from(gross).map_err(|_| "Valor do item excede o limite suportado.".to_string())
}

/// Núcleo transacional de criação de venda (validado no backend contra o catálogo SQLite).
pub fn create_sale_in_conn(
    conn: &mut Connection,
    payload: CreateSalePayload,
) -> Result<SaleDetail, String> {
    if payload.items.is_empty() {
        return Err("A venda deve conter pelo menos um item.".to_string());
    }
    if payload.discount_cents < 0 {
        return Err("O desconto global não pode ser negativo.".to_string());
    }

    let now = chrono::Utc::now().to_rfc3339();
    let sale_id = Uuid::new_v4().to_string();

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    // 1. Validar sessão de caixa aberta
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

    // 2. Validar operador ativo
    let (cashier_name, cashier_active): (String, i64) = tx
        .query_row(
            "SELECT name, active FROM users WHERE id = ?1 AND deleted_at IS NULL",
            params![payload.cashier_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|_| "Operador de caixa não encontrado.".to_string())?;

    if cashier_active == 0 {
        return Err("Operador de caixa está inativo.".to_string());
    }

    // 3. Próximo número sequencial de venda
    let last_number: i64 = tx
        .query_row("SELECT COALESCE(MAX(sale_number), 0) FROM sales", [], |r| r.get(0))
        .unwrap_or(0);
    let sale_number = last_number + 1;

    // 4. Validar itens contra catálogo real (preço, custo, fracionamento, variante, desconto e estoque)
    struct VerifiedItem {
        product_id: String,
        variant_id: Option<String>,
        product_name: String,
        unit_price_cents: i64,
        cost_price_cents: i64,
        quantity: f64,
        discount_cents: i64,
        total_cents: i64,
    }

    let mut verified_items: Vec<VerifiedItem> = Vec::with_capacity(payload.items.len());
    let mut calculated_subtotal: i64 = 0;

    for item in &payload.items {
        if !item.quantity.is_finite() || item.quantity <= 0.0 {
            return Err(format!(
                "Quantidade inválida para o item '{}'.",
                item.product_name
            ));
        }
        if item.discount_cents < 0 {
            return Err(format!(
                "Desconto negativo inválido para o item '{}'.",
                item.product_name
            ));
        }

        let (prod_name, prod_sale_price, prod_cost_price, allow_fractional, prod_active): (
            String,
            i64,
            i64,
            i64,
            i64,
        ) = tx
            .query_row(
                "SELECT name, sale_price_cents, cost_price_cents, allow_fractional, active
                 FROM products WHERE id = ?1 AND deleted_at IS NULL",
                params![item.product_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .map_err(|_| format!("Produto '{}' não encontrado no catálogo.", item.product_name))?;

        if prod_active == 0 {
            return Err(format!("O produto '{}' está inativo para venda.", prod_name));
        }

        if allow_fractional == 0 && (item.quantity - item.quantity.round()).abs() > 1e-6 {
            return Err(format!(
                "O produto '{}' não permite venda em quantidade fracionada.",
                prod_name
            ));
        }

        let (auth_name, auth_unit_price, auth_cost_price) = if let Some(var_id) = &item.variant_id {
            let (var_name, var_sale_price, var_cost_price, var_active): (
                String,
                Option<i64>,
                Option<i64>,
                i64,
            ) = tx
                .query_row(
                    "SELECT name, sale_price_cents, cost_price_cents, active
                     FROM product_variants
                     WHERE id = ?1 AND product_id = ?2 AND deleted_at IS NULL",
                    params![var_id, item.product_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                )
                .map_err(|_| {
                    format!(
                        "Variante '{}' não encontrada ou não pertence ao produto '{}'.",
                        var_id, prod_name
                    )
                })?;

            if var_active == 0 {
                return Err(format!(
                    "A variante '{}' do produto '{}' está inativa.",
                    var_name, prod_name
                ));
            }

            (
                format!("{} - {}", prod_name, var_name),
                var_sale_price.unwrap_or(prod_sale_price),
                var_cost_price.unwrap_or(prod_cost_price),
            )
        } else {
            (prod_name, prod_sale_price, prod_cost_price)
        };

        let line_gross = calculate_line_gross_cents(auth_unit_price, item.quantity)?;
        if item.discount_cents > line_gross {
            return Err(format!(
                "O desconto ({}) do item '{}' excede seu valor bruto ({}).",
                format_brl_cents(item.discount_cents),
                auth_name,
                format_brl_cents(line_gross)
            ));
        }
        let line_total = line_gross - item.discount_cents;
        calculated_subtotal = calculated_subtotal
            .checked_add(line_total)
            .ok_or_else(|| "Overflow no subtotal da venda.".to_string())?;

        verified_items.push(VerifiedItem {
            product_id: item.product_id.clone(),
            variant_id: item.variant_id.clone(),
            product_name: auth_name,
            unit_price_cents: auth_unit_price,
            cost_price_cents: auth_cost_price,
            quantity: item.quantity,
            discount_cents: item.discount_cents,
            total_cents: line_total,
        });
    }

    if payload.discount_cents > calculated_subtotal {
        return Err(format!(
            "O desconto global ({}) não pode exceder o subtotal da venda ({}).",
            format_brl_cents(payload.discount_cents),
            format_brl_cents(calculated_subtotal)
        ));
    }

    let final_total = calculated_subtotal - payload.discount_cents;

    // 5. Validar pagamentos e troco com aritmética estrita em centavos
    if final_total > 0 && payload.payments.is_empty() {
        return Err("Informe pelo menos uma forma de pagamento para concluir a venda.".to_string());
    }

    let mut cash_paid: i64 = 0;
    let mut non_cash_paid: i64 = 0;

    for p in &payload.payments {
        if !VALID_PAYMENT_METHODS.contains(&p.method.as_str()) {
            return Err(format!("Forma de pagamento inválida: '{}'.", p.method));
        }
        if p.amount_cents <= 0 {
            return Err("Todos os pagamentos devem ter valor maior que zero.".to_string());
        }
        if let Some(inst) = p.installments {
            if inst < 1 || inst > 24 {
                return Err("Número de parcelas deve estar entre 1 e 24.".to_string());
            }
        }
        if p.method == "cash" {
            cash_paid = cash_paid
                .checked_add(p.amount_cents)
                .ok_or_else(|| "Overflow no total pago em dinheiro.".to_string())?;
        } else {
            non_cash_paid = non_cash_paid
                .checked_add(p.amount_cents)
                .ok_or_else(|| "Overflow no total pago.".to_string())?;
        }
    }

    let total_paid = cash_paid
        .checked_add(non_cash_paid)
        .ok_or_else(|| "Overflow no total de pagamentos.".to_string())?;

    if total_paid < final_total {
        return Err(format!(
            "Total pago ({}) insuficiente para quitar o valor da venda ({}).",
            format_brl_cents(total_paid),
            format_brl_cents(final_total)
        ));
    }

    if non_cash_paid > final_total {
        return Err(
            "Pagamentos eletrônicos (Pix, cartão, voucher ou crédito) não podem exceder o valor total da venda."
                .to_string(),
        );
    }

    let change_cents = total_paid - final_total;
    if change_cents > cash_paid {
        return Err("O troco não pode exceder o valor recebido em dinheiro.".to_string());
    }

    // 6. Inserir venda principal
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
    )
    .map_err(|e| format!("Erro ao criar registro de venda: {}", e))?;

    // 7. Inserir itens, validar disponibilidade real e baixar estoque atomicamente
    let mut returned_items: Vec<CreateSaleItemPayload> = Vec::with_capacity(verified_items.len());

    for item in verified_items {
        let item_id = Uuid::new_v4().to_string();

        // Validar e baixar estoque da variante (se houver)
        if let Some(var_id) = &item.variant_id {
            let var_stock: f64 = tx
                .query_row(
                    "SELECT current_stock FROM product_variants WHERE id = ?1",
                    params![var_id],
                    |r| r.get(0),
                )
                .map_err(|_| format!("Variante do item '{}' não encontrada.", item.product_name))?;

            if var_stock + 1e-9 < item.quantity {
                return Err(format!(
                    "Estoque insuficiente para '{}'. Disponível: {}, solicitado: {}.",
                    item.product_name, var_stock, item.quantity
                ));
            }

            tx.execute(
                "UPDATE product_variants SET current_stock = ?1, updated_at = ?2 WHERE id = ?3",
                params![var_stock - item.quantity, now, var_id],
            )
            .map_err(|e| e.to_string())?;
        }

        // Validar e baixar estoque do produto principal
        let current_stock: f64 = tx
            .query_row(
                "SELECT current_stock FROM products WHERE id = ?1",
                params![item.product_id],
                |r| r.get(0),
            )
            .map_err(|_| format!("Produto '{}' não encontrado para baixa de estoque.", item.product_name))?;

        if current_stock + 1e-9 < item.quantity {
            return Err(format!(
                "Estoque insuficiente para '{}'. Disponível: {}, solicitado: {}.",
                item.product_name, current_stock, item.quantity
            ));
        }

        let new_stock = current_stock - item.quantity;

        tx.execute(
            "UPDATE products SET current_stock = ?1, updated_at = ?2 WHERE id = ?3",
            params![new_stock, now, item.product_id],
        )
        .map_err(|e| e.to_string())?;

        // Persistir item da venda com variant_id
        tx.execute(
            "INSERT INTO sale_items (
                id, sale_id, product_id, variant_id, product_name, unit_price_cents,
                cost_price_cents, quantity, discount_cents, total_cents
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                item_id,
                sale_id,
                item.product_id,
                item.variant_id,
                item.product_name,
                item.unit_price_cents,
                item.cost_price_cents,
                item.quantity,
                item.discount_cents,
                item.total_cents
            ],
        )
        .map_err(|e| format!("Erro ao inserir item da venda: {}", e))?;

        // Movimentação de estoque auditável (com variant_id)
        let mov_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO stock_movements (
                id, product_id, variant_id, sale_id, type, quantity, previous_stock, new_stock, reason, user_id, created_at
            ) VALUES (?1, ?2, ?3, ?4, 'sale', ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                mov_id,
                item.product_id,
                item.variant_id,
                sale_id,
                item.quantity,
                current_stock,
                new_stock,
                format!("Venda #{}", sale_number),
                payload.cashier_id,
                now
            ],
        )
        .map_err(|e| e.to_string())?;

        returned_items.push(CreateSaleItemPayload {
            product_id: item.product_id,
            variant_id: item.variant_id,
            product_name: item.product_name,
            unit_price_cents: item.unit_price_cents,
            cost_price_cents: item.cost_price_cents,
            quantity: item.quantity,
            discount_cents: item.discount_cents,
            total_cents: item.total_cents,
        });
    }

    // 8. Inserir pagamentos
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
        )
        .map_err(|e| format!("Erro ao registrar pagamento: {}", e))?;
    }

    // 9. Auditoria obrigatória (dentro da mesma transação atômica)
    let audit_id = Uuid::new_v4().to_string();
    tx.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'COMPLETE_SALE', 'sales', ?3, ?4, 'local', ?5)",
        params![
            audit_id,
            payload.cashier_id,
            sale_id,
            serde_json::json!({
                "sale_number": sale_number,
                "subtotal_cents": calculated_subtotal,
                "discount_cents": payload.discount_cents,
                "total_cents": final_total,
                "change_cents": change_cents,
                "items_count": returned_items.len()
            })
            .to_string(),
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    // 10. Enfileirar evento na sync_queue com UUID canônico (idempotência no Neon)
    let sync_id = Uuid::new_v4().to_string();
    tx.execute(
        "INSERT INTO sync_queue (id, entity_name, entity_id, operation, payload_json, attempts, status, created_at)
         VALUES (?1, 'sales', ?2, 'INSERT', ?3, 0, 'pending', ?4)",
        params![
            sync_id,
            sale_id,
            serde_json::json!({
                "sale_id": sale_id,
                "sale_number": sale_number,
                "session_id": payload.session_id,
                "cashier_id": payload.cashier_id,
                "customer_id": payload.customer_id,
                "subtotal_cents": calculated_subtotal,
                "discount_cents": payload.discount_cents,
                "total_cents": final_total,
                "change_cents": change_cents,
                "items": returned_items,
                "payments": payload.payments
            })
            .to_string(),
            now
        ],
    )
    .map_err(|e| e.to_string())?;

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
        items: returned_items,
        payments: payload.payments,
    })
}

/// Núcleo transacional de cancelamento de venda com estorno atômico de produto e variante.
pub fn cancel_sale_in_conn(
    conn: &mut Connection,
    payload: CancelSalePayload,
) -> Result<bool, String> {
    if payload.cancel_reason.trim().len() < 3 {
        return Err("Informe um motivo válido para o cancelamento da venda.".to_string());
    }

    let now = chrono::Utc::now().to_rfc3339();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    // Validar usuário autorizador ativo e com permissão RBAC para cancelamento de venda
    let (user_active, user_role): (i64, String) = tx
        .query_row(
            "SELECT active, role FROM users WHERE id = ?1 AND deleted_at IS NULL",
            params![payload.canceled_by_user_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|_| "Usuário autorizador não encontrado.".to_string())?;
    if user_active == 0 {
        return Err("Usuário autorizador está inativo.".to_string());
    }
    if user_role != "admin" && user_role != "manager" {
        let has_perm: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM permissions WHERE user_id = ?1 AND permission_key = 'pos.cancel_sale' AND granted = 1",
                params![payload.canceled_by_user_id],
                |r| r.get(0),
            )
            .unwrap_or(0);
        if has_perm == 0 {
            return Err("Usuário autorizador não possui permissão 'pos.cancel_sale'.".to_string());
        }
    }

    // 1. Verificar status da venda
    let (status, sale_number): (String, i64) = tx
        .query_row(
            "SELECT status, sale_number FROM sales WHERE id = ?1",
            params![payload.sale_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|_| "Venda não encontrada.".to_string())?;

    if status != "completed" {
        return Err(format!(
            "A venda não pode ser cancelada pois seu status atual é '{}'.",
            status
        ));
    }

    // 2. Estornar estoque de todos os itens e suas variantes
    let items_to_return: Vec<(String, Option<String>, f64)> = {
        let mut item_stmt = tx
            .prepare("SELECT product_id, variant_id, quantity FROM sale_items WHERE sale_id = ?1")
            .map_err(|e| e.to_string())?;

        let res = item_stmt
            .query_map(params![payload.sale_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .collect();
        res
    };

    let mut returned_items_sync: Vec<serde_json::Value> = Vec::with_capacity(items_to_return.len());

    for (product_id, variant_id, qty) in items_to_return {
        returned_items_sync.push(serde_json::json!({
            "product_id": product_id,
            "variant_id": variant_id,
            "quantity": qty
        }));
        let current_stock: f64 = tx
            .query_row(
                "SELECT current_stock FROM products WHERE id = ?1",
                params![product_id],
                |r| r.get(0),
            )
            .unwrap_or(0.0);

        let new_stock = current_stock + qty;

        tx.execute(
            "UPDATE products SET current_stock = ?1, updated_at = ?2 WHERE id = ?3",
            params![new_stock, now, product_id],
        )
        .map_err(|e| e.to_string())?;

        if let Some(ref var_id) = variant_id {
            let var_stock: f64 = tx
                .query_row(
                    "SELECT current_stock FROM product_variants WHERE id = ?1",
                    params![var_id],
                    |r| r.get(0),
                )
                .unwrap_or(0.0);

            tx.execute(
                "UPDATE product_variants SET current_stock = ?1, updated_at = ?2 WHERE id = ?3",
                params![var_stock + qty, now, var_id],
            )
            .map_err(|e| e.to_string())?;
        }

        let mov_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO stock_movements (
                id, product_id, variant_id, sale_id, type, quantity, previous_stock, new_stock, reason, user_id, created_at
            ) VALUES (?1, ?2, ?3, ?4, 'cancel_sale', ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                mov_id,
                product_id,
                variant_id,
                payload.sale_id,
                qty,
                current_stock,
                new_stock,
                format!("Estorno de cancelamento da Venda #{}", sale_number),
                payload.canceled_by_user_id,
                now
            ],
        )
        .map_err(|e| e.to_string())?;
    }

    // 3. Atualizar status da venda para 'canceled'
    tx.execute(
        "UPDATE sales SET
            status = 'canceled',
            canceled_at = ?1,
            cancel_reason = ?2,
            canceled_by_user_id = ?3
         WHERE id = ?4",
        params![
            now,
            payload.cancel_reason.trim(),
            payload.canceled_by_user_id,
            payload.sale_id
        ],
    )
    .map_err(|e| e.to_string())?;

    // 4. Auditoria
    let audit_id = Uuid::new_v4().to_string();
    tx.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'CANCEL_SALE', 'sales', ?3, ?4, 'local', ?5)",
        params![
            audit_id,
            payload.canceled_by_user_id,
            payload.sale_id,
            serde_json::json!({
                "sale_number": sale_number,
                "reason": payload.cancel_reason.trim()
            })
            .to_string(),
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    // 5. Enfileirar cancelamento na sync_queue
    let sync_id = Uuid::new_v4().to_string();
    tx.execute(
        "INSERT INTO sync_queue (id, entity_name, entity_id, operation, payload_json, attempts, status, created_at)
         VALUES (?1, 'sales', ?2, 'UPDATE', ?3, 0, 'pending', ?4)",
        params![
            sync_id,
            payload.sale_id,
            serde_json::json!({
                "sale_id": payload.sale_id,
                "sale_number": sale_number,
                "status": "canceled",
                "cancel_reason": payload.cancel_reason.trim(),
                "canceled_by_user_id": payload.canceled_by_user_id,
                "items": returned_items_sync
            })
            .to_string(),
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;

    Ok(true)
}

#[tauri::command]
pub fn create_sale(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payload: CreateSalePayload,
) -> Result<SaleDetail, String> {
    let actor = session.require_actor_matches_or_manager(&payload.cashier_id)?;
    require_licensed_module_write(&db, &app_handle, "pos")?;

    let has_any_discount = payload.discount_cents > 0
        || payload.items.iter().any(|i| i.discount_cents > 0);
    if has_any_discount
        && actor.role != "admin"
        && actor.role != "manager"
        && !actor.permissions.iter().any(|p| p == "pos.apply_discount")
    {
        return Err(
            "Acesso negado: operador não possui permissão 'pos.apply_discount' para aplicar descontos."
                .to_string(),
        );
    }

    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    create_sale_in_conn(&mut conn, payload)
}

#[tauri::command]
pub fn cancel_sale(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payload: CancelSalePayload,
) -> Result<bool, String> {
    session.require_authenticated()?;
    require_licensed_module_write(&db, &app_handle, "pos")?;
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    cancel_sale_in_conn(&mut conn, payload)
}

#[tauri::command]
pub fn suspend_sale(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payload: SuspendSalePayload,
) -> Result<String, String> {
    session.require_actor_matches_or_manager(&payload.cashier_id)?;
    require_licensed_module_write(&db, &app_handle, "pos")?;
    if payload.items.is_empty() {
        return Err("Não há itens para suspender na venda.".to_string());
    }
    if payload.discount_cents < 0 {
        return Err("Desconto negativo inválido.".to_string());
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
    )
    .map_err(|e| e.to_string())?;

    for item in &payload.items {
        let item_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO sale_items (
                id, sale_id, product_id, variant_id, product_name, unit_price_cents,
                cost_price_cents, quantity, discount_cents, total_cents
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                item_id,
                sale_id,
                item.product_id,
                item.variant_id,
                item.product_name,
                item.unit_price_cents,
                item.cost_price_cents,
                item.quantity,
                item.discount_cents,
                item.total_cents
            ],
        )
        .map_err(|e| e.to_string())?;
    }

    tx.commit().map_err(|e| e.to_string())?;

    Ok(sale_id)
}

#[tauri::command]
pub fn list_suspended_sales(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    session_id: String,
) -> Result<Vec<SuspendedSaleRecord>, String> {
    session.require_authenticated()?;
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
                "SELECT product_id, variant_id, product_name, unit_price_cents, cost_price_cents, quantity, discount_cents, total_cents
                 FROM sale_items WHERE sale_id = ?1",
            )
            .map_err(|e| e.to_string())?;

        let items: Vec<CreateSaleItemPayload> = item_stmt
            .query_map(params![id], |ir| {
                Ok(CreateSaleItemPayload {
                    product_id: ir.get(0)?,
                    variant_id: ir.get(1)?,
                    product_name: ir.get(2)?,
                    unit_price_cents: ir.get(3)?,
                    cost_price_cents: ir.get(4)?,
                    quantity: ir.get(5)?,
                    discount_cents: ir.get(6)?,
                    total_cents: ir.get(7)?,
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
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    sale_id: String,
) -> Result<SuspendedSaleRecord, String> {
    session.require_authenticated()?;
    require_licensed_module_write(&db, &app_handle, "pos")?;
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let (id, s_id, s_num, notes, total_cents, discount_cents, created_at): (
        String,
        String,
        i64,
        Option<String>,
        i64,
        i64,
        String,
    ) = tx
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
                "SELECT product_id, variant_id, product_name, unit_price_cents, cost_price_cents, quantity, discount_cents, total_cents
                 FROM sale_items WHERE sale_id = ?1",
            )
            .map_err(|e| e.to_string())?;

        let res = item_stmt
            .query_map(params![sale_id], |ir| {
                Ok(CreateSaleItemPayload {
                    product_id: ir.get(0)?,
                    variant_id: ir.get(1)?,
                    product_name: ir.get(2)?,
                    unit_price_cents: ir.get(3)?,
                    cost_price_cents: ir.get(4)?,
                    quantity: ir.get(5)?,
                    discount_cents: ir.get(6)?,
                    total_cents: ir.get(7)?,
                })
            })
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .collect();
        res
    };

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
    session: State<'_, SessionManager>,
    limit: i64,
) -> Result<Vec<SaleDetail>, String> {
    session.require_authenticated()?;
    let safe_limit = limit.clamp(1, 500);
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
        .query_map(params![safe_limit], |r| {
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
        let (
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
        ) = row;

        let mut item_stmt = conn
            .prepare(
                "SELECT product_id, variant_id, product_name, unit_price_cents, cost_price_cents, quantity, discount_cents, total_cents
                 FROM sale_items WHERE sale_id = ?1",
            )
            .map_err(|e| e.to_string())?;

        let items: Vec<CreateSaleItemPayload> = item_stmt
            .query_map(params![id], |ir| {
                Ok(CreateSaleItemPayload {
                    product_id: ir.get(0)?,
                    variant_id: ir.get(1)?,
                    product_name: ir.get(2)?,
                    unit_price_cents: ir.get(3)?,
                    cost_price_cents: ir.get(4)?,
                    quantity: ir.get(5)?,
                    discount_cents: ir.get(6)?,
                    total_cents: ir.get(7)?,
                })
            })
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .collect();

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
