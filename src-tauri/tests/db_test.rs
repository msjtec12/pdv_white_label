use konnexy_pdv_core_lib::auth::verify_password;
use konnexy_pdv_core_lib::commands::products::{
    create_product_in_conn, delete_product_in_conn, update_product_in_conn, CreateProductPayload,
    UpdateProductPayload,
};
use konnexy_pdv_core_lib::db::migrations::run_migrations;
use rusqlite::Connection;

#[test]
fn test_migrations_create_tables_and_indices() {
    let mut conn = Connection::open_in_memory().expect("Falha ao abrir SQLite em memória");
    
    // Executar migrações
    run_migrations(&mut conn).expect("Falha ao executar migrations");

    // Verificar se a tabela schema_migrations registrou a versão 8
    let version: i64 = conn
        .query_row("SELECT MAX(version) FROM schema_migrations", [], |r| r.get(0))
        .expect("Tabela schema_migrations não encontrada");

    assert_eq!(version, 8, "A versão da migration deve ser 8");

    // Re-executar migrations deve ser idempotente (sem erro)
    run_migrations(&mut conn).expect("Re-execução de migrations deve ser idempotente");

    // Verificar existência de tabelas cruciais do PDV
    let tables: Vec<String> = {
        let mut stmt = conn
            .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
            .unwrap();
        let rows = stmt
            .query_map([], |row| row.get::<_, String>(0))
            .unwrap();
        rows.filter_map(Result::ok).collect()
    };

    assert!(tables.contains(&"company_settings".to_string()));
    assert!(tables.contains(&"products".to_string()));
    assert!(tables.contains(&"product_variants".to_string()));
    assert!(tables.contains(&"users".to_string()));
    assert!(tables.contains(&"permissions".to_string()));
    assert!(tables.contains(&"sales".to_string()));
    assert!(tables.contains(&"sale_items".to_string()));
    assert!(tables.contains(&"sale_payments".to_string()));
    assert!(tables.contains(&"stock_movements".to_string()));
    assert!(tables.contains(&"sync_queue".to_string()));
    assert!(tables.contains(&"audit_logs".to_string()));
    assert!(tables.contains(&"customers".to_string()));
    assert!(tables.contains(&"suppliers".to_string()));
    assert!(tables.contains(&"purchases".to_string()));
    assert!(tables.contains(&"purchase_items".to_string()));
    assert!(tables.contains(&"accounts_payable".to_string()));
    assert!(tables.contains(&"accounts_receivable".to_string()));
    assert!(tables.contains(&"sync_settings".to_string()));
    assert!(tables.contains(&"sync_applied_events".to_string()));
    assert!(tables.contains(&"sync_conflicts".to_string()));

    // Verificar usuário admin padrão e validar login real com a senha inicial admin123
    let admin_hash: String = conn
        .query_row("SELECT password_hash FROM users WHERE username = 'admin'", [], |r| r.get(0))
        .expect("Usuário admin deve ter sido semeado automaticamente");
    assert!(
        verify_password("admin123", &admin_hash),
        "Hash semeado do usuário admin deve autenticar com admin123"
    );

    // Validar cadastro de produto com estoque inicial > 0 e foreign_keys ON
    let prod = create_product_in_conn(
        &mut conn,
        CreateProductPayload {
            category_id: None,
            name: "Água Mineral 500ml".to_string(),
            description: None,
            sku: Some("".to_string()),
            barcode: Some("".to_string()),
            unit_type: "UN".to_string(),
            cost_price_cents: 120,
            sale_price_cents: 350,
            min_stock: 5.0,
            initial_stock: 10.0,
            allow_fractional: false,
        },
    )
    .expect("Cadastro de produto com estoque inicial deve respeitar FK de users");
    assert_eq!(prod.current_stock, 10.0);
    assert_eq!(prod.sku, None);

    // Validar edição de produto preservando saldo atual de estoque
    let updated = update_product_in_conn(
        &mut conn,
        UpdateProductPayload {
            id: prod.id.clone(),
            category_id: None,
            name: "Água Mineral Com Gás 500ml".to_string(),
            description: Some("Atualizado".to_string()),
            sku: Some("AGUA-500".to_string()),
            barcode: None,
            unit_type: "UN".to_string(),
            cost_price_cents: 130,
            sale_price_cents: 400,
            min_stock: 6.0,
            allow_fractional: false,
            active: Some(true),
        },
    )
    .expect("Edição de produto deve concluir");
    assert_eq!(updated.name, "Água Mineral Com Gás 500ml");
    assert_eq!(updated.sale_price_cents, 400);
    assert_eq!(updated.current_stock, 10.0);
    assert_eq!(updated.sku.as_deref(), Some("AGUA-500"));

    // Validar exclusão (soft-delete) preservando histórico de movimentações
    let deleted = delete_product_in_conn(&mut conn, &prod.id).expect("Exclusão de produto deve concluir");
    assert!(deleted);
    let active_after: i64 = conn
        .query_row("SELECT COUNT(*) FROM products WHERE id = ?1 AND deleted_at IS NULL", [&prod.id], |r| r.get(0))
        .unwrap();
    assert_eq!(active_after, 0);
}
