use konnexy_pdv_core_lib::auth::verify_password;
use konnexy_pdv_core_lib::db::migrations::run_migrations;
use rusqlite::Connection;

#[test]
fn test_migrations_create_tables_and_indices() {
    let mut conn = Connection::open_in_memory().expect("Falha ao abrir SQLite em memória");
    
    // Executar migrações
    run_migrations(&mut conn).expect("Falha ao executar migrations");

    // Verificar se a tabela schema_migrations registrou a versão 5
    let version: i64 = conn
        .query_row("SELECT MAX(version) FROM schema_migrations", [], |r| r.get(0))
        .expect("Tabela schema_migrations não encontrada");

    assert_eq!(version, 5, "A versão da migration deve ser 5");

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

    // Verificar usuário admin padrão e validar login real com a senha inicial admin123
    let admin_hash: String = conn
        .query_row("SELECT password_hash FROM users WHERE username = 'admin'", [], |r| r.get(0))
        .expect("Usuário admin deve ter sido semeado automaticamente");
    assert!(
        verify_password("admin123", &admin_hash),
        "Hash semeado do usuário admin deve autenticar com admin123"
    );
}
