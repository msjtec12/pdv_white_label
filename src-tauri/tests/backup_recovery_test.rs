use konnexy_pdv_core_lib::commands::backup::{
    create_backup_from_conn, restore_backup_into_conn, verify_backup_file,
};
use konnexy_pdv_core_lib::db::migrations::run_migrations;
use rusqlite::Connection;
use std::fs;
use std::path::PathBuf;
use uuid::Uuid;

#[test]
fn test_backup_creation_tamper_detection_and_live_restore_recovery() {
    let temp_root = std::env::temp_dir().join(format!("konnexy_backup_test_{}", Uuid::new_v4()));
    let backup_dir = temp_root.join("backups");
    let db_path = temp_root.join("pdv_core.db");
    fs::create_dir_all(&backup_dir).unwrap();

    let mut conn = Connection::open(&db_path).expect("abrir SQLite em disco");
    run_migrations(&mut conn).expect("rodar migrations");

    // 1. Inserir produto importante
    conn.execute(
        "INSERT INTO products (id, name, sku, unit_type, cost_price_cents, sale_price_cents, current_stock, active, created_at, updated_at)
         VALUES ('prod-backup-1', 'Café Premium 500g', 'CAF-500', 'UN', 1500, 2990, 20.0, 1, datetime('now'), datetime('now'))",
        [],
    )
    .unwrap();

    // 2. Criar backup atômico via VACUUM INTO + SHA-256
    let meta = create_backup_from_conn(&conn, &backup_dir, "backup_konnexy")
        .expect("criar backup atômico");
    assert_eq!(meta.total_products, 1);
    assert_eq!(meta.sha256_hash.len(), 64);

    let backup_path = PathBuf::from(&meta.filepath);
    let report = verify_backup_file(&backup_path).expect("verificar backup íntegro");
    assert!(report.is_valid);
    assert_eq!(report.manifest_matched, Some(true));
    assert_eq!(report.total_products, 1);

    // 3. Simular perda acidental / alteração na base ativa
    conn.execute("DELETE FROM products WHERE id = 'prod-backup-1'", []).unwrap();
    let count_after_delete: i64 = conn
        .query_row("SELECT COUNT(*) FROM products", [], |r| r.get(0))
        .unwrap();
    assert_eq!(count_after_delete, 0);

    // 4. Restaurar backup diretamente sobre a conexão ativa (Windows-safe Online Backup API)
    let emergency = restore_backup_into_conn(&mut conn, &backup_dir, &backup_path)
        .expect("restaurar backup sobre base ativa");
    assert!(emergency.filename.starts_with("pre_restore_konnexy_"));

    // 5. Comprovar recuperação imediata dos dados na mesma conexão ativa
    let recovered_name: String = conn
        .query_row("SELECT name FROM products WHERE id = 'prod-backup-1'", [], |r| r.get(0))
        .expect("produto recuperado deve existir");
    assert_eq!(recovered_name, "Café Premium 500g");

    // 6. Comprovar detecção de corrupção/adulteração via SHA-256
    let mut corrupted_bytes = fs::read(&backup_path).unwrap();
    corrupted_bytes[0] ^= 0xFF;
    fs::write(&backup_path, corrupted_bytes).unwrap();

    let err_tampered = restore_backup_into_conn(&mut conn, &backup_dir, &backup_path);
    assert!(err_tampered.is_err());
    assert!(err_tampered.unwrap_err().contains("SHA-256"));

    drop(conn);
    let _ = fs::remove_dir_all(&temp_root);
}
