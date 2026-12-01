use konnexy_pdv_core_lib::commands::sales::{
    cancel_sale_in_conn, create_sale_in_conn, CancelSalePayload, CreateSaleItemPayload,
    CreateSalePayload, CreateSalePaymentPayload,
};
use konnexy_pdv_core_lib::db::migrations::run_migrations;
use rusqlite::{params, Connection};

fn setup_test_db() -> Connection {
    let mut conn = Connection::open_in_memory().expect("abrir SQLite in-memory");
    run_migrations(&mut conn).expect("executar migrations 1..4");

    // Abrir sessão de caixa
    conn.execute(
        "INSERT INTO pos_sessions (id, terminal_id, user_id, opened_at, initial_cash_cents, status)
         VALUES ('sess-01', 'TERM-01', 'usr-admin-01', datetime('now'), 10000, 'open')",
        [],
    )
    .unwrap();

    // Produto simples (não fracionável): R$ 25,00 (2500 centavos), estoque 10
    conn.execute(
        "INSERT INTO products (id, name, sku, unit_type, cost_price_cents, sale_price_cents, current_stock, allow_fractional, active, created_at, updated_at)
         VALUES ('prod-01', 'Camiseta Básica', 'CAM-01', 'UN', 1200, 2500, 10.0, 0, 1, datetime('now'), datetime('now'))",
        [],
    )
    .unwrap();

    // Variante M: preço próprio R$ 29,90 (2990 centavos), estoque 4
    conn.execute(
        "INSERT INTO product_variants (id, product_id, name, sku, cost_price_cents, sale_price_cents, current_stock, active, created_at, updated_at)
         VALUES ('var-01', 'prod-01', 'Tamanho M', 'CAM-01-M', 1400, 2990, 4.0, 1, datetime('now'), datetime('now'))",
        [],
    )
    .unwrap();

    // Produto fracionável (KG): R$ 40,00/kg, estoque 5.0 kg
    conn.execute(
        "INSERT INTO products (id, name, sku, unit_type, cost_price_cents, sale_price_cents, current_stock, allow_fractional, active, created_at, updated_at)
         VALUES ('prod-kg', 'Queijo Prato', 'QJ-01', 'KG', 2500, 4000, 5.0, 1, 1, datetime('now'), datetime('now'))",
        [],
    )
    .unwrap();

    conn
}

#[test]
fn test_authoritative_pricing_variant_stock_mixed_payment_and_cancellation() {
    let mut conn = setup_test_db();

    // Cliente tenta enviar preço adulterado (100 centavos), mas o backend DEVE cobrar o preço da variante (2990)
    // 2x variante M = 5980 centavos - 180 desconto item = 5800 centavos
    // + 0.500 kg Queijo Prato = 2000 centavos
    // Subtotal = 7800, desconto global = 300 => Total = 7500 centavos (R$ 75,00)
    // Pagamento misto: Pix R$ 50,00 (5000) + Dinheiro R$ 30,00 (3000) => Troco = R$ 5,00 (500)
    let sale = create_sale_in_conn(
        &mut conn,
        CreateSalePayload {
            session_id: "sess-01".to_string(),
            cashier_id: "usr-admin-01".to_string(),
            customer_id: None,
            discount_cents: 300,
            notes: Some("Venda homologação".to_string()),
            items: vec![
                CreateSaleItemPayload {
                    product_id: "prod-01".to_string(),
                    variant_id: Some("var-01".to_string()),
                    product_name: "Adulterado".to_string(),
                    unit_price_cents: 100, // tentativa de adulteração
                    cost_price_cents: 10,
                    quantity: 2.0,
                    discount_cents: 180,
                    total_cents: 20, // tentativa de adulteração
                },
                CreateSaleItemPayload {
                    product_id: "prod-kg".to_string(),
                    variant_id: None,
                    product_name: "Queijo Prato".to_string(),
                    unit_price_cents: 4000,
                    cost_price_cents: 2500,
                    quantity: 0.5,
                    discount_cents: 0,
                    total_cents: 2000,
                },
            ],
            payments: vec![
                CreateSalePaymentPayload {
                    method: "pix".to_string(),
                    amount_cents: 5000,
                    installments: Some(1),
                    reference_code: Some("E2E-PIX-01".to_string()),
                },
                CreateSalePaymentPayload {
                    method: "cash".to_string(),
                    amount_cents: 3000,
                    installments: Some(1),
                    reference_code: None,
                },
            ],
        },
    )
    .expect("venda válida deve concluir");

    assert_eq!(sale.subtotal_cents, 7800);
    assert_eq!(sale.total_cents, 7500);
    assert_eq!(sale.change_cents, 500);
    assert_eq!(sale.items[0].unit_price_cents, 2990);
    assert_eq!(sale.items[0].total_cents, 5800);

    // Conferir baixa atômica em produto e variante
    let prod_stock: f64 = conn
        .query_row("SELECT current_stock FROM products WHERE id = 'prod-01'", [], |r| r.get(0))
        .unwrap();
    let var_stock: f64 = conn
        .query_row("SELECT current_stock FROM product_variants WHERE id = 'var-01'", [], |r| r.get(0))
        .unwrap();
    let kg_stock: f64 = conn
        .query_row("SELECT current_stock FROM products WHERE id = 'prod-kg'", [], |r| r.get(0))
        .unwrap();
    assert!((prod_stock - 8.0).abs() < 1e-6);
    assert!((var_stock - 2.0).abs() < 1e-6);
    assert!((kg_stock - 4.5).abs() < 1e-6);

    // Cancelar venda e verificar estorno completo do produto E da variante
    let canceled = cancel_sale_in_conn(
        &mut conn,
        CancelSalePayload {
            sale_id: sale.id.clone(),
            canceled_by_user_id: "usr-admin-01".to_string(),
            cancel_reason: "Cliente desistiu da compra".to_string(),
        },
    )
    .expect("cancelamento deve concluir");
    assert!(canceled);

    let prod_stock_after: f64 = conn
        .query_row("SELECT current_stock FROM products WHERE id = 'prod-01'", [], |r| r.get(0))
        .unwrap();
    let var_stock_after: f64 = conn
        .query_row("SELECT current_stock FROM product_variants WHERE id = 'var-01'", [], |r| r.get(0))
        .unwrap();
    let kg_stock_after: f64 = conn
        .query_row("SELECT current_stock FROM products WHERE id = 'prod-kg'", [], |r| r.get(0))
        .unwrap();
    assert!((prod_stock_after - 10.0).abs() < 1e-6);
    assert!((var_stock_after - 4.0).abs() < 1e-6);
    assert!((kg_stock_after - 5.0).abs() < 1e-6);

    // Cancelar duas vezes deve falhar
    let second_cancel = cancel_sale_in_conn(
        &mut conn,
        CancelSalePayload {
            sale_id: sale.id,
            canceled_by_user_id: "usr-admin-01".to_string(),
            cancel_reason: "Duplicado".to_string(),
        },
    );
    assert!(second_cancel.is_err());
}

#[test]
fn test_sales_rejects_invalid_stock_fractional_overpayment_and_discounts() {
    let mut conn = setup_test_db();

    // 1. Fracionamento proibido em produto UN
    let err_frac = create_sale_in_conn(
        &mut conn,
        CreateSalePayload {
            session_id: "sess-01".to_string(),
            cashier_id: "usr-admin-01".to_string(),
            customer_id: None,
            discount_cents: 0,
            notes: None,
            items: vec![CreateSaleItemPayload {
                product_id: "prod-01".to_string(),
                variant_id: None,
                product_name: "Camiseta Básica".to_string(),
                unit_price_cents: 2500,
                cost_price_cents: 1200,
                quantity: 1.5,
                discount_cents: 0,
                total_cents: 3750,
            }],
            payments: vec![CreateSalePaymentPayload {
                method: "cash".to_string(),
                amount_cents: 4000,
                installments: Some(1),
                reference_code: None,
            }],
        },
    );
    assert!(err_frac.is_err());

    // 2. Estoque insuficiente na variante (tem 4, pede 5)
    let err_stock = create_sale_in_conn(
        &mut conn,
        CreateSalePayload {
            session_id: "sess-01".to_string(),
            cashier_id: "usr-admin-01".to_string(),
            customer_id: None,
            discount_cents: 0,
            notes: None,
            items: vec![CreateSaleItemPayload {
                product_id: "prod-01".to_string(),
                variant_id: Some("var-01".to_string()),
                product_name: "Camiseta M".to_string(),
                unit_price_cents: 2990,
                cost_price_cents: 1400,
                quantity: 5.0,
                discount_cents: 0,
                total_cents: 14950,
            }],
            payments: vec![CreateSalePaymentPayload {
                method: "pix".to_string(),
                amount_cents: 14950,
                installments: Some(1),
                reference_code: None,
            }],
        },
    );
    assert!(err_stock.is_err());

    // 3. Overpayment via PIX + dinheiro (PIX excede total -> rejeitado)
    let err_overpay = create_sale_in_conn(
        &mut conn,
        CreateSalePayload {
            session_id: "sess-01".to_string(),
            cashier_id: "usr-admin-01".to_string(),
            customer_id: None,
            discount_cents: 0,
            notes: None,
            items: vec![CreateSaleItemPayload {
                product_id: "prod-01".to_string(),
                variant_id: None,
                product_name: "Camiseta".to_string(),
                unit_price_cents: 2500,
                cost_price_cents: 1200,
                quantity: 1.0,
                discount_cents: 0,
                total_cents: 2500,
            }],
            payments: vec![
                CreateSalePaymentPayload {
                    method: "pix".to_string(),
                    amount_cents: 3000,
                    installments: Some(1),
                    reference_code: None,
                },
                CreateSalePaymentPayload {
                    method: "cash".to_string(),
                    amount_cents: 500,
                    installments: Some(1),
                    reference_code: None,
                },
            ],
        },
    );
    assert!(err_overpay.is_err());

    // 4. Garantir atomicidade: estoque permanece intacto (10.0 e 4.0) após todas as rejeições
    let p_stock: f64 = conn
        .query_row("SELECT current_stock FROM products WHERE id = ?1", params!["prod-01"], |r| r.get(0))
        .unwrap();
    let v_stock: f64 = conn
        .query_row("SELECT current_stock FROM product_variants WHERE id = ?1", params!["var-01"], |r| r.get(0))
        .unwrap();
    assert!((p_stock - 10.0).abs() < 1e-6);
    assert!((v_stock - 4.0).abs() < 1e-6);
}
