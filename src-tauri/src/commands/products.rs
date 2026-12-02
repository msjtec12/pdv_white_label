use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;
use crate::auth::session::SessionManager;
use crate::commands::license::require_licensed_module_write;
use crate::db::DatabaseManager;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CategoryItem {
    pub id: String,
    pub name: String,
    pub color_hex: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VariantDetail {
    pub id: String,
    pub product_id: String,
    pub name: String,
    pub sku: Option<String>,
    pub barcode: Option<String>,
    pub cost_price_cents: Option<i64>,
    pub sale_price_cents: Option<i64>,
    pub current_stock: f64,
    pub min_stock: f64,
    pub active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProductDetail {
    pub id: String,
    pub category_id: Option<String>,
    pub category_name: Option<String>,
    pub name: String,
    pub description: Option<String>,
    pub sku: Option<String>,
    pub barcode: Option<String>,
    pub unit_type: String,
    pub cost_price_cents: i64,
    pub sale_price_cents: i64,
    pub min_stock: f64,
    pub current_stock: f64,
    pub allow_fractional: bool,
    pub active: bool,
    pub variants: Vec<VariantDetail>,
}

#[derive(Debug, Deserialize)]
pub struct CreateProductPayload {
    pub category_id: Option<String>,
    pub name: String,
    pub description: Option<String>,
    pub sku: Option<String>,
    pub barcode: Option<String>,
    pub unit_type: String,
    pub cost_price_cents: i64,
    pub sale_price_cents: i64,
    pub min_stock: f64,
    pub initial_stock: f64,
    pub allow_fractional: bool,
}

#[derive(Debug, Deserialize)]
pub struct CreateVariantPayload {
    pub product_id: String,
    pub name: String,
    pub sku: Option<String>,
    pub barcode: Option<String>,
    pub cost_price_cents: Option<i64>,
    pub sale_price_cents: Option<i64>,
    pub initial_stock: f64,
    pub min_stock: f64,
}

#[derive(Debug, Deserialize)]
pub struct UpdateProductPayload {
    pub id: String,
    pub category_id: Option<String>,
    pub name: String,
    pub description: Option<String>,
    pub sku: Option<String>,
    pub barcode: Option<String>,
    pub unit_type: String,
    pub cost_price_cents: i64,
    pub sale_price_cents: i64,
    pub min_stock: f64,
    pub allow_fractional: bool,
    pub active: Option<bool>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateVariantPayload {
    pub id: String,
    pub name: String,
    pub sku: Option<String>,
    pub barcode: Option<String>,
    pub cost_price_cents: Option<i64>,
    pub sale_price_cents: Option<i64>,
    pub min_stock: f64,
    pub active: Option<bool>,
}

#[derive(Debug, Deserialize)]
pub struct StockMovementPayload {
    pub product_id: String,
    pub variant_id: Option<String>,
    pub movement_type: String, // purchase, adjustment_positive, adjustment_negative, return
    pub quantity: f64,
    pub reason: String,
    pub user_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StockMovementRecord {
    pub id: String,
    pub product_id: String,
    pub product_name: String,
    pub movement_type: String,
    pub quantity: f64,
    pub previous_stock: f64,
    pub new_stock: f64,
    pub reason: Option<String>,
    pub user_name: String,
    pub created_at: String,
}

#[tauri::command]
pub fn list_categories(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
) -> Result<Vec<CategoryItem>, String> {
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare("SELECT id, name, color_hex FROM categories WHERE deleted_at IS NULL ORDER BY name ASC")
        .map_err(|e| e.to_string())?;

    let iter = stmt
        .query_map([], |row| {
            Ok(CategoryItem {
                id: row.get(0)?,
                name: row.get(1)?,
                color_hex: row.get(2)?,
            })
        })
        .map_err(|e| e.to_string())?;

    Ok(iter.filter_map(Result::ok).collect())
}

#[tauri::command]
pub fn create_category(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    name: String,
    color_hex: Option<String>,
) -> Result<CategoryItem, String> {
    session.require_permission("inventory.adjust")?;
    require_licensed_module_write(&db, &app_handle, "products")?;
    if name.trim().is_empty() {
        return Err("O nome da categoria é obrigatório.".to_string());
    }
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    let id = Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();

    conn.execute(
        "INSERT INTO categories (id, name, color_hex, active, created_at, updated_at) VALUES (?1, ?2, ?3, 1, ?4, ?5)",
        params![id, name, color_hex, now, now],
    ).map_err(|e| e.to_string())?;

    Ok(CategoryItem { id, name, color_hex })
}

#[tauri::command]
pub fn list_products(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
) -> Result<Vec<ProductDetail>, String> {
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare(
            "SELECT p.id, p.category_id, c.name as category_name, p.name, p.description, 
                    p.sku, p.barcode, p.unit_type, p.cost_price_cents, p.sale_price_cents, 
                    p.min_stock, p.current_stock, p.allow_fractional, p.active
             FROM products p
             LEFT JOIN categories c ON p.category_id = c.id
             WHERE p.deleted_at IS NULL
             ORDER BY p.name ASC",
        )
        .map_err(|e| e.to_string())?;

    let prod_iter = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, Option<String>>(5)?,
                row.get::<_, Option<String>>(6)?,
                row.get::<_, String>(7)?,
                row.get::<_, i64>(8)?,
                row.get::<_, i64>(9)?,
                row.get::<_, f64>(10)?,
                row.get::<_, f64>(11)?,
                row.get::<_, i64>(12)? == 1,
                row.get::<_, i64>(13)? == 1,
            ))
        })
        .map_err(|e| e.to_string())?;

    let mut prod_rows: Vec<_> = prod_iter.filter_map(Result::ok).collect();
    drop(stmt);

    // Eliminar N+1 (P2): carregar todas as variantes ativas em uma única consulta agrupada por product_id
    let mut variants_by_product: std::collections::HashMap<String, Vec<VariantDetail>> =
        std::collections::HashMap::new();
    {
        let mut var_stmt = conn
            .prepare(
                "SELECT id, product_id, name, sku, barcode, cost_price_cents, sale_price_cents, current_stock, min_stock, active
                 FROM product_variants
                 WHERE deleted_at IS NULL
                 ORDER BY product_id ASC, name ASC",
            )
            .map_err(|e| e.to_string())?;

        let var_iter = var_stmt
            .query_map([], |r| {
                Ok(VariantDetail {
                    id: r.get(0)?,
                    product_id: r.get(1)?,
                    name: r.get(2)?,
                    sku: r.get(3)?,
                    barcode: r.get(4)?,
                    cost_price_cents: r.get(5)?,
                    sale_price_cents: r.get(6)?,
                    current_stock: r.get(7)?,
                    min_stock: r.get(8)?,
                    active: r.get::<_, i64>(9)? == 1,
                })
            })
            .map_err(|e| e.to_string())?;

        for v in var_iter.filter_map(Result::ok) {
            variants_by_product
                .entry(v.product_id.clone())
                .or_default()
                .push(v);
        }
    }

    let mut products = Vec::with_capacity(prod_rows.len());

    for p in prod_rows.drain(..) {
        let (id, category_id, category_name, name, description, sku, barcode, unit_type,
             cost_price_cents, sale_price_cents, min_stock, current_stock, allow_fractional, active) = p;

        let variants = variants_by_product.remove(&id).unwrap_or_default();

        products.push(ProductDetail {
            id,
            category_id,
            category_name,
            name,
            description,
            sku,
            barcode,
            unit_type,
            cost_price_cents,
            sale_price_cents,
            min_stock,
            current_stock,
            allow_fractional,
            active,
            variants,
        });
    }

    Ok(products)
}

fn normalize_opt(value: Option<String>) -> Option<String> {
    value
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

pub fn create_product_in_conn(
    conn: &mut Connection,
    payload: CreateProductPayload,
) -> Result<ProductDetail, String> {
    let name = payload.name.trim().to_string();
    if name.is_empty() {
        return Err("O nome do produto é obrigatório.".to_string());
    }
    if payload.sale_price_cents < 0 || payload.cost_price_cents < 0 {
        return Err("Preços de custo e venda não podem ser negativos.".to_string());
    }
    if !payload.initial_stock.is_finite() || payload.initial_stock < 0.0 {
        return Err("Estoque inicial inválido.".to_string());
    }

    let category_id = normalize_opt(payload.category_id);
    let description = normalize_opt(payload.description);
    let sku = normalize_opt(payload.sku);
    let barcode = normalize_opt(payload.barcode);
    let unit_type = if payload.unit_type.trim().is_empty() {
        "UN".to_string()
    } else {
        payload.unit_type.trim().to_uppercase()
    };

    let product_id = Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    tx.execute(
        "INSERT INTO products (
            id, category_id, name, description, sku, barcode, unit_type,
            cost_price_cents, sale_price_cents, min_stock, current_stock,
            allow_fractional, active, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 1, ?13, ?14)",
        params![
            product_id,
            category_id,
            name,
            description,
            sku,
            barcode,
            unit_type,
            payload.cost_price_cents,
            payload.sale_price_cents,
            payload.min_stock,
            payload.initial_stock,
            payload.allow_fractional as i64,
            now,
            now
        ],
    )
    .map_err(|e| format!("Erro ao criar produto: {}", e))?;

    // Se houver estoque inicial > 0, registrar movimentação auditável vinculada a um usuário real (FK users.id)
    if payload.initial_stock > 0.0 {
        let actor_user_id: String = tx
            .query_row(
                "SELECT id FROM users WHERE deleted_at IS NULL ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, created_at ASC LIMIT 1",
                [],
                |r| r.get(0),
            )
            .map_err(|_| "Nenhum usuário ativo encontrado para registrar o estoque inicial.".to_string())?;

        let mov_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO stock_movements (id, product_id, type, quantity, previous_stock, new_stock, reason, user_id, created_at)
             VALUES (?1, ?2, 'adjustment_positive', ?3, 0.0, ?4, 'Estoque inicial no cadastro', ?5, ?6)",
            params![
                mov_id,
                product_id,
                payload.initial_stock,
                payload.initial_stock,
                actor_user_id,
                now
            ],
        )
        .map_err(|e| format!("Erro ao registrar estoque inicial: {}", e))?;
    }

    // Enfileirar criação do produto na sync_queue
    let sync_id = Uuid::new_v4().to_string();
    tx.execute(
        "INSERT INTO sync_queue (id, entity_name, entity_id, operation, payload_json, attempts, status, created_at)
         VALUES (?1, 'products', ?2, 'INSERT', ?3, 0, 'pending', ?4)",
        params![
            sync_id,
            product_id,
            serde_json::json!({
                "id": product_id,
                "name": name,
                "sku": sku,
                "barcode": barcode,
                "unit_type": unit_type,
                "cost_price_cents": payload.cost_price_cents,
                "sale_price_cents": payload.sale_price_cents,
                "current_stock": payload.initial_stock
            })
            .to_string(),
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;

    Ok(ProductDetail {
        id: product_id,
        category_id,
        category_name: None,
        name,
        description,
        sku,
        barcode,
        unit_type,
        cost_price_cents: payload.cost_price_cents,
        sale_price_cents: payload.sale_price_cents,
        min_stock: payload.min_stock,
        current_stock: payload.initial_stock,
        allow_fractional: payload.allow_fractional,
        active: true,
        variants: Vec::new(),
    })
}

#[tauri::command]
pub fn create_product(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payload: CreateProductPayload,
) -> Result<ProductDetail, String> {
    session.require_permission("inventory.adjust")?;
    require_licensed_module_write(&db, &app_handle, "products")?;
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    create_product_in_conn(&mut conn, payload)
}

#[tauri::command]
pub fn create_variant(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payload: CreateVariantPayload,
) -> Result<VariantDetail, String> {
    session.require_permission("inventory.adjust")?;
    require_licensed_module_write(&db, &app_handle, "products")?;
    if payload.name.trim().is_empty() {
        return Err("O nome da variante é obrigatório.".to_string());
    }
    if payload.sale_price_cents.unwrap_or(0) < 0 || payload.cost_price_cents.unwrap_or(0) < 0 {
        return Err("Preços da variante não podem ser negativos.".to_string());
    }
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    let variant_id = Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();
    let sku = normalize_opt(payload.sku);
    let barcode = normalize_opt(payload.barcode);

    conn.execute(
        "INSERT INTO product_variants (
            id, product_id, name, sku, barcode, cost_price_cents, sale_price_cents,
            current_stock, min_stock, active, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1, ?10, ?11)",
        params![
            variant_id,
            payload.product_id,
            payload.name.trim(),
            sku,
            barcode,
            payload.cost_price_cents,
            payload.sale_price_cents,
            payload.initial_stock,
            payload.min_stock,
            now,
            now
        ],
    ).map_err(|e| format!("Erro ao criar variante: {}", e))?;

    Ok(VariantDetail {
        id: variant_id,
        product_id: payload.product_id,
        name: payload.name.trim().to_string(),
        sku,
        barcode,
        cost_price_cents: payload.cost_price_cents,
        sale_price_cents: payload.sale_price_cents,
        current_stock: payload.initial_stock,
        min_stock: payload.min_stock,
        active: true,
    })
}

#[tauri::command]
pub fn record_stock_movement(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payload: StockMovementPayload,
) -> Result<bool, String> {
    session.require_permission("inventory.adjust")?;
    session.require_actor_matches_or_manager(&payload.user_id)?;
    require_licensed_module_write(&db, &app_handle, "inventory")?;
    if !payload.quantity.is_finite() || payload.quantity <= 0.0 {
        return Err("Quantidade da movimentação deve ser maior que zero.".to_string());
    }
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    let now = chrono::Utc::now().to_rfc3339();

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    // 1. Obter estoque atual do produto
    let current_stock: f64 = tx
        .query_row(
            "SELECT current_stock FROM products WHERE id = ?1",
            params![payload.product_id],
            |r| r.get(0),
        )
        .map_err(|_| "Produto não encontrado".to_string())?;

    // 2. Calcular novo estoque
    let delta = match payload.movement_type.as_str() {
        "purchase" | "adjustment_positive" | "return" => payload.quantity.abs(),
        "adjustment_negative" | "sale" | "loss" => -payload.quantity.abs(),
        _ => return Err(format!("Tipo de movimentação inválido: {}", payload.movement_type)),
    };

    let new_stock = current_stock + delta;

    // Regra de integridade: prevenção de inconsistências
    if new_stock < 0.0 && (payload.movement_type == "loss" || payload.movement_type == "adjustment_negative") {
        return Err(format!(
            "Operação rejeitada: Estoque insuficiente (Atual: {}, Solicitado: -{})",
            current_stock, payload.quantity.abs()
        ));
    }

    // 3. Atualizar produto
    tx.execute(
        "UPDATE products SET current_stock = ?1, updated_at = ?2 WHERE id = ?3",
        params![new_stock, now, payload.product_id],
    ).map_err(|e| e.to_string())?;

    // 4. Se houver variante, atualizar a variante também
    if let Some(var_id) = &payload.variant_id {
        let var_stock: f64 = tx
            .query_row(
                "SELECT current_stock FROM product_variants WHERE id = ?1",
                params![var_id],
                |r| r.get(0),
            )
            .map_err(|_| "Variante não encontrada".to_string())?;

        let new_var_stock = var_stock + delta;
        tx.execute(
            "UPDATE product_variants SET current_stock = ?1, updated_at = ?2 WHERE id = ?3",
            params![new_var_stock, now, var_id],
        ).map_err(|e| e.to_string())?;
    }

    // 5. Registrar movimentação auditável
    let mov_id = Uuid::new_v4().to_string();
    tx.execute(
        "INSERT INTO stock_movements (id, product_id, type, quantity, previous_stock, new_stock, reason, user_id, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            mov_id,
            payload.product_id,
            payload.movement_type,
            payload.quantity.abs(),
            current_stock,
            new_stock,
            payload.reason,
            payload.user_id,
            now
        ],
    ).map_err(|e| e.to_string())?;

    // 6. Registrar em audit_logs
    let audit_id = Uuid::new_v4().to_string();
    let _ = tx.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            audit_id,
            payload.user_id,
            "STOCK_MOVEMENT",
            "stock_movements",
            mov_id,
            format!(
                "{{\"type\":\"{}\",\"qty\":{},\"prev\":{},\"new\":{},\"reason\":\"{}\"}}",
                payload.movement_type, payload.quantity.abs(), current_stock, new_stock, payload.reason
            ),
            "local",
            now
        ],
    );

    tx.commit().map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
pub fn list_stock_movements(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    product_id: Option<String>,
) -> Result<Vec<StockMovementRecord>, String> {
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let sql = match product_id {
        Some(_) => {
            "SELECT sm.id, sm.product_id, p.name as product_name, sm.type, sm.quantity,
                    sm.previous_stock, sm.new_stock, sm.reason, u.name as user_name, sm.created_at
             FROM stock_movements sm
             JOIN products p ON sm.product_id = p.id
             LEFT JOIN users u ON sm.user_id = u.id
             WHERE sm.product_id = ?1
             ORDER BY sm.created_at DESC
             LIMIT 100"
        }
        None => {
            "SELECT sm.id, sm.product_id, p.name as product_name, sm.type, sm.quantity,
                    sm.previous_stock, sm.new_stock, sm.reason, u.name as user_name, sm.created_at
             FROM stock_movements sm
             JOIN products p ON sm.product_id = p.id
             LEFT JOIN users u ON sm.user_id = u.id
             ORDER BY sm.created_at DESC
             LIMIT 100"
        }
    };

    let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;

    let mut results = Vec::new();

    if let Some(pid) = product_id {
        let iter = stmt.query_map(params![pid], |row| {
            Ok(StockMovementRecord {
                id: row.get(0)?,
                product_id: row.get(1)?,
                product_name: row.get(2)?,
                movement_type: row.get(3)?,
                quantity: row.get(4)?,
                previous_stock: row.get(5)?,
                new_stock: row.get(6)?,
                reason: row.get(7)?,
                user_name: row.get::<_, Option<String>>(8)?.unwrap_or_else(|| "Sistema".to_string()),
                created_at: row.get(9)?,
            })
        }).map_err(|e| e.to_string())?;

        for item in iter {
            if let Ok(rec) = item {
                results.push(rec);
            }
        }
    } else {
        let iter = stmt.query_map([], |row| {
            Ok(StockMovementRecord {
                id: row.get(0)?,
                product_id: row.get(1)?,
                product_name: row.get(2)?,
                movement_type: row.get(3)?,
                quantity: row.get(4)?,
                previous_stock: row.get(5)?,
                new_stock: row.get(6)?,
                reason: row.get(7)?,
                user_name: row.get::<_, Option<String>>(8)?.unwrap_or_else(|| "Sistema".to_string()),
                created_at: row.get(9)?,
            })
        }).map_err(|e| e.to_string())?;

        for item in iter {
            if let Ok(rec) = item {
                results.push(rec);
            }
        }
    }

    Ok(results)
}

pub fn delete_product_in_conn(
    conn: &mut Connection,
    product_id: &str,
) -> Result<bool, String> {
    let now = chrono::Utc::now().to_rfc3339();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let (name, sku, barcode): (String, Option<String>, Option<String>) = tx
        .query_row(
            "SELECT name, sku, barcode FROM products WHERE id = ?1 AND deleted_at IS NULL",
            params![product_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(|_| "Produto não encontrado ou já excluído.".to_string())?;

    // Soft-delete preserva histórico de vendas e movimentações de estoque e libera SKU/código de barras
    tx.execute(
        "UPDATE products
         SET active = 0, deleted_at = ?1, sku = NULL, barcode = NULL, updated_at = ?1
         WHERE id = ?2",
        params![now, product_id],
    )
    .map_err(|e| format!("Erro ao excluir produto: {}", e))?;

    tx.execute(
        "UPDATE product_variants
         SET active = 0, deleted_at = ?1, sku = NULL, barcode = NULL, updated_at = ?1
         WHERE product_id = ?2 AND deleted_at IS NULL",
        params![now, product_id],
    )
    .map_err(|e| format!("Erro ao excluir variantes do produto: {}", e))?;

    let actor_user_id: Option<String> = tx
        .query_row(
            "SELECT id FROM users WHERE deleted_at IS NULL ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, created_at ASC LIMIT 1",
            [],
            |r| r.get(0),
        )
        .ok();

    let audit_id = Uuid::new_v4().to_string();
    let _ = tx.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'DELETE_PRODUCT', 'products', ?3, ?4, 'local', ?5)",
        params![
            audit_id,
            actor_user_id,
            product_id,
            serde_json::json!({ "name": name, "sku": sku, "barcode": barcode }).to_string(),
            now
        ],
    );

    let sync_id = Uuid::new_v4().to_string();
    tx.execute(
        "INSERT INTO sync_queue (id, entity_name, entity_id, operation, payload_json, attempts, status, created_at)
         VALUES (?1, 'products', ?2, 'DELETE', ?3, 0, 'pending', ?4)",
        params![
            sync_id,
            product_id,
            serde_json::json!({ "id": product_id, "name": name, "deleted_at": now }).to_string(),
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
pub fn delete_product(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    product_id: String,
) -> Result<bool, String> {
    session.require_permission("inventory.adjust")?;
    require_licensed_module_write(&db, &app_handle, "products")?;
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    delete_product_in_conn(&mut conn, &product_id)
}

pub fn delete_variant_in_conn(
    conn: &mut Connection,
    variant_id: &str,
) -> Result<bool, String> {
    let now = chrono::Utc::now().to_rfc3339();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let (product_id, name): (String, String) = tx
        .query_row(
            "SELECT product_id, name FROM product_variants WHERE id = ?1 AND deleted_at IS NULL",
            params![variant_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|_| "Variante não encontrada ou já excluída.".to_string())?;

    tx.execute(
        "UPDATE product_variants
         SET active = 0, deleted_at = ?1, sku = NULL, barcode = NULL, updated_at = ?1
         WHERE id = ?2",
        params![now, variant_id],
    )
    .map_err(|e| format!("Erro ao excluir variante: {}", e))?;

    let actor_user_id: Option<String> = tx
        .query_row(
            "SELECT id FROM users WHERE deleted_at IS NULL ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, created_at ASC LIMIT 1",
            [],
            |r| r.get(0),
        )
        .ok();

    let audit_id = Uuid::new_v4().to_string();
    let _ = tx.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'DELETE_VARIANT', 'product_variants', ?3, ?4, 'local', ?5)",
        params![
            audit_id,
            actor_user_id,
            variant_id,
            serde_json::json!({ "product_id": product_id, "name": name }).to_string(),
            now
        ],
    );

    let sync_id = Uuid::new_v4().to_string();
    tx.execute(
        "INSERT INTO sync_queue (id, entity_name, entity_id, operation, payload_json, attempts, status, created_at)
         VALUES (?1, 'product_variants', ?2, 'DELETE', ?3, 0, 'pending', ?4)",
        params![
            sync_id,
            variant_id,
            serde_json::json!({ "id": variant_id, "product_id": product_id, "deleted_at": now }).to_string(),
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
pub fn delete_variant(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    variant_id: String,
) -> Result<bool, String> {
    session.require_permission("inventory.adjust")?;
    require_licensed_module_write(&db, &app_handle, "products")?;
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    delete_variant_in_conn(&mut conn, &variant_id)
}

pub fn update_product_in_conn(
    conn: &mut Connection,
    payload: UpdateProductPayload,
) -> Result<ProductDetail, String> {
    let name = payload.name.trim().to_string();
    if name.is_empty() {
        return Err("O nome do produto é obrigatório.".to_string());
    }
    if payload.sale_price_cents < 0 || payload.cost_price_cents < 0 {
        return Err("Preços de custo e venda não podem ser negativos.".to_string());
    }
    if !payload.min_stock.is_finite() || payload.min_stock < 0.0 {
        return Err("Estoque mínimo inválido.".to_string());
    }

    let category_id = normalize_opt(payload.category_id);
    let description = normalize_opt(payload.description);
    let sku = normalize_opt(payload.sku);
    let barcode = normalize_opt(payload.barcode);
    let unit_type = if payload.unit_type.trim().is_empty() {
        "UN".to_string()
    } else {
        payload.unit_type.trim().to_uppercase()
    };
    let active = payload.active.unwrap_or(true);
    let now = chrono::Utc::now().to_rfc3339();

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let current_stock: f64 = tx
        .query_row(
            "SELECT current_stock FROM products WHERE id = ?1 AND deleted_at IS NULL",
            params![payload.id],
            |r| r.get(0),
        )
        .map_err(|_| "Produto não encontrado.".to_string())?;

    tx.execute(
        "UPDATE products
         SET category_id = ?1,
             name = ?2,
             description = ?3,
             sku = ?4,
             barcode = ?5,
             unit_type = ?6,
             cost_price_cents = ?7,
             sale_price_cents = ?8,
             min_stock = ?9,
             allow_fractional = ?10,
             active = ?11,
             updated_at = ?12
         WHERE id = ?13",
        params![
            category_id,
            name,
            description,
            sku,
            barcode,
            unit_type,
            payload.cost_price_cents,
            payload.sale_price_cents,
            payload.min_stock,
            payload.allow_fractional as i64,
            active as i64,
            now,
            payload.id
        ],
    )
    .map_err(|e| format!("Erro ao atualizar produto: {}", e))?;

    let category_name: Option<String> = match &category_id {
        Some(cid) => tx
            .query_row("SELECT name FROM categories WHERE id = ?1", params![cid], |r| r.get(0))
            .ok(),
        None => None,
    };

    let actor_user_id: Option<String> = tx
        .query_row(
            "SELECT id FROM users WHERE deleted_at IS NULL ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, created_at ASC LIMIT 1",
            [],
            |r| r.get(0),
        )
        .ok();

    let audit_id = Uuid::new_v4().to_string();
    let _ = tx.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'UPDATE_PRODUCT', 'products', ?3, ?4, 'local', ?5)",
        params![
            audit_id,
            actor_user_id,
            payload.id,
            serde_json::json!({
                "name": name,
                "sku": sku,
                "barcode": barcode,
                "cost_price_cents": payload.cost_price_cents,
                "sale_price_cents": payload.sale_price_cents
            })
            .to_string(),
            now
        ],
    );

    let sync_id = Uuid::new_v4().to_string();
    tx.execute(
        "INSERT INTO sync_queue (id, entity_name, entity_id, operation, payload_json, attempts, status, created_at)
         VALUES (?1, 'products', ?2, 'UPDATE', ?3, 0, 'pending', ?4)",
        params![
            sync_id,
            payload.id,
            serde_json::json!({
                "id": payload.id,
                "category_id": category_id,
                "name": name,
                "description": description,
                "sku": sku,
                "barcode": barcode,
                "unit_type": unit_type,
                "cost_price_cents": payload.cost_price_cents,
                "sale_price_cents": payload.sale_price_cents,
                "min_stock": payload.min_stock,
                "allow_fractional": payload.allow_fractional,
                "active": active
            })
            .to_string(),
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    let variants: Vec<VariantDetail> = {
        let mut var_stmt = tx
            .prepare(
                "SELECT id, product_id, name, sku, barcode, cost_price_cents, sale_price_cents, current_stock, min_stock, active
                 FROM product_variants
                 WHERE product_id = ?1 AND deleted_at IS NULL
                 ORDER BY name ASC",
            )
            .map_err(|e| e.to_string())?;

        let list = var_stmt
            .query_map(params![payload.id], |r| {
                Ok(VariantDetail {
                    id: r.get(0)?,
                    product_id: r.get(1)?,
                    name: r.get(2)?,
                    sku: r.get(3)?,
                    barcode: r.get(4)?,
                    cost_price_cents: r.get(5)?,
                    sale_price_cents: r.get(6)?,
                    current_stock: r.get(7)?,
                    min_stock: r.get(8)?,
                    active: r.get::<_, i64>(9)? == 1,
                })
            })
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .collect();
        list
    };

    tx.commit().map_err(|e| e.to_string())?;

    Ok(ProductDetail {
        id: payload.id,
        category_id,
        category_name,
        name,
        description,
        sku,
        barcode,
        unit_type,
        cost_price_cents: payload.cost_price_cents,
        sale_price_cents: payload.sale_price_cents,
        min_stock: payload.min_stock,
        current_stock,
        allow_fractional: payload.allow_fractional,
        active,
        variants,
    })
}

#[tauri::command]
pub fn update_product(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payload: UpdateProductPayload,
) -> Result<ProductDetail, String> {
    session.require_permission("inventory.adjust")?;
    require_licensed_module_write(&db, &app_handle, "products")?;
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    update_product_in_conn(&mut conn, payload)
}

pub fn update_variant_in_conn(
    conn: &mut Connection,
    payload: UpdateVariantPayload,
) -> Result<VariantDetail, String> {
    let name = payload.name.trim().to_string();
    if name.is_empty() {
        return Err("O nome da variante é obrigatório.".to_string());
    }
    if payload.sale_price_cents.unwrap_or(0) < 0 || payload.cost_price_cents.unwrap_or(0) < 0 {
        return Err("Preços da variante não podem ser negativos.".to_string());
    }

    let sku = normalize_opt(payload.sku);
    let barcode = normalize_opt(payload.barcode);
    let active = payload.active.unwrap_or(true);
    let now = chrono::Utc::now().to_rfc3339();

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let (product_id, current_stock): (String, f64) = tx
        .query_row(
            "SELECT product_id, current_stock FROM product_variants WHERE id = ?1 AND deleted_at IS NULL",
            params![payload.id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|_| "Variante não encontrada.".to_string())?;

    tx.execute(
        "UPDATE product_variants
         SET name = ?1,
             sku = ?2,
             barcode = ?3,
             cost_price_cents = ?4,
             sale_price_cents = ?5,
             min_stock = ?6,
             active = ?7,
             updated_at = ?8
         WHERE id = ?9",
        params![
            name,
            sku,
            barcode,
            payload.cost_price_cents,
            payload.sale_price_cents,
            payload.min_stock,
            active as i64,
            now,
            payload.id
        ],
    )
    .map_err(|e| format!("Erro ao atualizar variante: {}", e))?;

    let actor_user_id: Option<String> = tx
        .query_row(
            "SELECT id FROM users WHERE deleted_at IS NULL ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, created_at ASC LIMIT 1",
            [],
            |r| r.get(0),
        )
        .ok();

    let audit_id = Uuid::new_v4().to_string();
    let _ = tx.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'UPDATE_VARIANT', 'product_variants', ?3, ?4, 'local', ?5)",
        params![
            audit_id,
            actor_user_id,
            payload.id,
            serde_json::json!({
                "product_id": product_id,
                "name": name,
                "sale_price_cents": payload.sale_price_cents
            })
            .to_string(),
            now
        ],
    );

    let sync_id = Uuid::new_v4().to_string();
    tx.execute(
        "INSERT INTO sync_queue (id, entity_name, entity_id, operation, payload_json, attempts, status, created_at)
         VALUES (?1, 'product_variants', ?2, 'UPDATE', ?3, 0, 'pending', ?4)",
        params![
            sync_id,
            payload.id,
            serde_json::json!({
                "id": payload.id,
                "product_id": product_id,
                "name": name,
                "sku": sku,
                "barcode": barcode,
                "cost_price_cents": payload.cost_price_cents,
                "sale_price_cents": payload.sale_price_cents,
                "min_stock": payload.min_stock,
                "active": active
            })
            .to_string(),
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;

    Ok(VariantDetail {
        id: payload.id,
        product_id,
        name,
        sku,
        barcode,
        cost_price_cents: payload.cost_price_cents,
        sale_price_cents: payload.sale_price_cents,
        current_stock,
        min_stock: payload.min_stock,
        active,
    })
}

#[tauri::command]
pub fn update_variant(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payload: UpdateVariantPayload,
) -> Result<VariantDetail, String> {
    session.require_permission("inventory.adjust")?;
    require_licensed_module_write(&db, &app_handle, "products")?;
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    update_variant_in_conn(&mut conn, payload)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CsvImportSummary {
    pub imported_count: usize,
    pub skipped_count: usize,
    pub errors: Vec<String>,
}

/// Converte string monetária BRL ("10,50" / "10.50" / "R$ 1.234,56" / "1050") para centavos inteiros
/// sem utilizar aritmética de ponto flutuante.
pub fn parse_brl_str_to_cents(raw: &str) -> Result<i64, String> {
    let cleaned = raw
        .trim()
        .replace("R$", "")
        .replace("r$", "")
        .replace(' ', "");
    if cleaned.is_empty() {
        return Ok(0);
    }
    if cleaned.starts_with('-') {
        return Err(format!("Valor monetário negativo não permitido: '{}'", raw));
    }

    // Detectar separador decimal (',' ou '.')
    let (int_part, frac_part) = if let Some(pos) = cleaned.rfind(',') {
        let int_s = cleaned[..pos].replace('.', "");
        let frac_s = &cleaned[pos + 1..];
        (int_s, Some(frac_s))
    } else if let Some(pos) = cleaned.rfind('.') {
        let after = &cleaned[pos + 1..];
        if after.len() <= 2 {
            let int_s = cleaned[..pos].replace('.', "");
            (int_s, Some(after))
        } else {
            (cleaned.replace('.', ""), None)
        }
    } else {
        (cleaned.clone(), None)
    };

    let reais: i64 = if int_part.is_empty() {
        0
    } else {
        int_part
            .parse::<i64>()
            .map_err(|_| format!("Valor monetário inválido: '{}'", raw))?
    };

    let centavos: i64 = match frac_part {
        None => 0,
        Some(f) if f.is_empty() => 0,
        Some(f) if f.len() == 1 => {
            f.parse::<i64>()
                .map_err(|_| format!("Centavos inválidos em '{}'", raw))?
                * 10
        }
        Some(f) => f[..2]
            .parse::<i64>()
            .map_err(|_| format!("Centavos inválidos em '{}'", raw))?,
    };

    reais
        .checked_mul(100)
        .and_then(|v| v.checked_add(centavos))
        .ok_or_else(|| format!("Overflow monetário em '{}'", raw))
}

/// Importa catálogo de produtos e estoque inicial a partir de CSV (`;` ou `,`).
/// Colunas esperadas: `name;sku;barcode;unit_type;cost_price;sale_price;initial_stock;min_stock`
pub fn import_products_csv_in_conn(
    conn: &mut Connection,
    csv_content: &str,
    actor_user_id: &str,
) -> Result<CsvImportSummary, String> {
    let lines: Vec<&str> = csv_content
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect();

    if lines.is_empty() {
        return Err("Arquivo CSV vazio.".to_string());
    }

    let delimiter = if lines[0].contains(';') { ';' } else { ',' };
    let first_lower = lines[0].to_lowercase();
    let start_idx = if first_lower.contains("name") || first_lower.contains("nome") || first_lower.contains("produto") {
        1
    } else {
        0
    };

    let now = chrono::Utc::now().to_rfc3339();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let mut imported_count = 0usize;
    let mut skipped_count = 0usize;
    let mut errors = Vec::new();

    for (idx, line) in lines.iter().enumerate().skip(start_idx) {
        let line_num = idx + 1;
        let cols: Vec<&str> = line.split(delimiter).map(|c| c.trim().trim_matches('"')).collect();
        if cols.is_empty() || cols[0].is_empty() {
            skipped_count += 1;
            continue;
        }

        let name = cols[0].to_string();
        let sku = cols.get(1).copied().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
        let barcode = cols.get(2).copied().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
        let unit_type = cols
            .get(3)
            .copied()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("UN")
            .to_uppercase();

        let cost_price_cents = match parse_brl_str_to_cents(cols.get(4).copied().unwrap_or("0")) {
            Ok(v) => v,
            Err(e) => {
                errors.push(format!("Linha {}: {}", line_num, e));
                skipped_count += 1;
                continue;
            }
        };
        let sale_price_cents = match parse_brl_str_to_cents(cols.get(5).copied().unwrap_or("0")) {
            Ok(v) => v,
            Err(e) => {
                errors.push(format!("Linha {}: {}", line_num, e));
                skipped_count += 1;
                continue;
            }
        };
        let initial_stock: f64 = cols
            .get(6)
            .copied()
            .unwrap_or("0")
            .replace(',', ".")
            .parse::<f64>()
            .unwrap_or(0.0);
        let min_stock: f64 = cols
            .get(7)
            .copied()
            .unwrap_or("0")
            .replace(',', ".")
            .parse::<f64>()
            .unwrap_or(0.0);

        if !initial_stock.is_finite() || initial_stock < 0.0 || !min_stock.is_finite() || min_stock < 0.0 {
            errors.push(format!("Linha {}: estoque inválido para '{}'", line_num, name));
            skipped_count += 1;
            continue;
        }

        let product_id = Uuid::new_v4().to_string();
        let allow_frac = matches!(unit_type.as_str(), "KG" | "G" | "L" | "ML" | "M");

        let insert_res = tx.execute(
            "INSERT INTO products (
                id, category_id, name, description, sku, barcode, unit_type,
                cost_price_cents, sale_price_cents, min_stock, current_stock,
                allow_fractional, active, created_at, updated_at
             ) VALUES (?1, NULL, ?2, NULL, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 1, ?11, ?11)",
            params![
                product_id,
                name,
                sku,
                barcode,
                unit_type,
                cost_price_cents,
                sale_price_cents,
                min_stock,
                initial_stock,
                allow_frac as i64,
                now
            ],
        );

        match insert_res {
            Ok(_) => {
                if initial_stock > 0.0 {
                    let _ = tx.execute(
                        "INSERT INTO stock_movements (id, product_id, type, quantity, previous_stock, new_stock, reason, user_id, created_at)
                         VALUES (?1, ?2, 'adjustment_positive', ?3, 0.0, ?3, 'Importação inicial CSV', ?4, ?5)",
                        params![
                            Uuid::new_v4().to_string(),
                            product_id,
                            initial_stock,
                            actor_user_id,
                            now
                        ],
                    );
                }

                let _ = tx.execute(
                    "INSERT INTO sync_queue (id, entity_name, entity_id, operation, payload_json, attempts, status, created_at)
                     VALUES (?1, 'products', ?2, 'INSERT', ?3, 0, 'pending', ?4)",
                    params![
                        Uuid::new_v4().to_string(),
                        product_id,
                        serde_json::json!({
                            "id": product_id,
                            "name": name,
                            "sku": sku,
                            "barcode": barcode,
                            "unit_type": unit_type,
                            "cost_price_cents": cost_price_cents,
                            "sale_price_cents": sale_price_cents,
                            "current_stock": initial_stock
                        })
                        .to_string(),
                        now
                    ],
                );
                imported_count += 1;
            }
            Err(e) => {
                errors.push(format!("Linha {} ('{}'): {}", line_num, name, e));
                skipped_count += 1;
            }
        }
    }

    let _ = tx.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'IMPORT_PRODUCTS_CSV', 'products', 'batch', ?3, 'local', ?4)",
        params![
            Uuid::new_v4().to_string(),
            actor_user_id,
            serde_json::json!({ "imported": imported_count, "skipped": skipped_count }).to_string(),
            now
        ],
    );

    tx.commit().map_err(|e| e.to_string())?;

    Ok(CsvImportSummary {
        imported_count,
        skipped_count,
        errors,
    })
}

#[tauri::command]
pub fn import_products_csv(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    csv_content: String,
) -> Result<CsvImportSummary, String> {
    let actor = session.require_permission("inventory.adjust")?;
    require_licensed_module_write(&db, &app_handle, "products")?;
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    import_products_csv_in_conn(&mut conn, &csv_content, &actor.id)
}
