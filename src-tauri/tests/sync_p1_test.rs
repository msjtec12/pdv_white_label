use konnexy_pdv_core_lib::commands::backup::{
    maybe_run_auto_backup_in_conn, restore_backup_into_conn,
};
use konnexy_pdv_core_lib::commands::products::{
    import_products_csv_in_conn, parse_brl_str_to_cents,
};
use konnexy_pdv_core_lib::commands::sync::{
    compute_backoff_seconds, pull_remote_sync_events_in_conn, SyncWorkerState,
};
use konnexy_pdv_core_lib::db::migrations::run_migrations;
use konnexy_pdv_core_lib::security::dpapi::{
    is_protected_secret, protect_secret, unprotect_secret,
};
use rusqlite::Connection;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

#[test]
fn test_p1_dpapi_protection_and_sync_worker_concurrency_backoff() {
    // 1. Proteção de token via Windows DPAPI
    let raw_token = "knx_sync_secret_token_prod_9876543210abcdef";
    let protected = protect_secret(raw_token).expect("protect_secret deve funcionar");
    #[cfg(windows)]
    {
        assert!(is_protected_secret(&protected), "No Windows deve usar prefixo dpapi:");
        assert_ne!(protected, raw_token);
    }
    assert_eq!(unprotect_secret(&protected).unwrap(), raw_token);
    assert_eq!(unprotect_secret(raw_token).unwrap(), raw_token);

    // 2. Controle de concorrência (impede duas sincronizações simultâneas incompatíveis)
    let worker = SyncWorkerState::new();
    assert!(!worker.is_syncing());
    {
        let _guard1 = worker.try_acquire().expect("Primeiro lock deve ser adquirido");
        assert!(worker.is_syncing());
        assert!(
            worker.try_acquire().is_err(),
            "Segunda operação simultânea deve ser bloqueada pelo lock de concorrência"
        );
    }
    assert!(!worker.is_syncing(), "Guard RAII deve liberar lock automaticamente");
    assert!(worker.try_acquire().is_ok());

    // 3. Backoff exponencial com jitter limitado
    let b1 = compute_backoff_seconds(1, 3);
    let b3 = compute_backoff_seconds(3, 5);
    let b10 = compute_backoff_seconds(10, 7);
    assert!((12..=18).contains(&b1), "Backoff 1 esperado ~15s ±20%, obtido {}", b1);
    assert!((48..=72).contains(&b3), "Backoff 3 esperado ~60s ±20%, obtido {}", b3);
    assert!((240..=360).contains(&b10), "Backoff 10 deve respeitar teto ~300s ±20%, obtido {}", b10);
}

#[test]
fn test_p1_financial_price_conflict_blocks_silent_overwrite() {
    let mut conn = Connection::open_in_memory().unwrap();
    run_migrations(&mut conn).unwrap();

    // Produto atualizado localmente em 2026-12-02T18:00:00Z com preço R$ 25,00 (2500c)
    conn.execute(
        "INSERT INTO products (id, name, sku, unit_type, cost_price_cents, sale_price_cents, min_stock, current_stock, allow_fractional, active, created_at, updated_at)
         VALUES ('prod-fin-01', 'Café Premium', 'CAF-01', 'UN', 1200, 2500, 2, 10, 0, 1, '2026-12-01T10:00:00Z', '2026-12-02T18:00:00Z')",
        [],
    )
    .unwrap();

    // Servidor HTTP mock retornando evento remoto MAIS ANTIGO (17:00:00Z) tentando alterar preço para R$ 19,00 (1900c)
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();

    let server = thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            let _ = stream.set_read_timeout(Some(std::time::Duration::from_millis(300)));
            let mut buf = [0u8; 4096];
            let _ = stream.read(&mut buf);
            let body = serde_json::json!({
                "ok": true,
                "events": [
                    {
                        "event_id": "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
                        "source_installation_id": "inst-caixa-02",
                        "received_at": "2026-12-02T17:05:00Z",
                        "payload": {
                            "entity_name": "products",
                            "entity_id": "prod-fin-01",
                            "operation": "UPDATE",
                            "created_at": "2026-12-02T17:00:00Z",
                            "data": {
                                "name": "Café Premium",
                                "sku": "CAF-01",
                                "unit_type": "UN",
                                "cost_price_cents": 1200,
                                "sale_price_cents": 1900,
                                "min_stock": 2.0,
                                "allow_fractional": false,
                                "active": true
                            }
                        }
                    }
                ],
                "next_cursor": "2026-12-02T17:05:00Z",
                "has_more": false
            })
            .to_string();

            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            let _ = stream.write_all(resp.as_bytes());
        }
    });

    let res = pull_remote_sync_events_in_conn(
        &mut conn,
        Some(format!("http://{}", addr)),
        Some("test_token_123456789012345678901234567890".to_string()),
    )
    .expect("Pull deve completar registrando conflito");
    let _ = server.join();

    assert_eq!(res.conflicts_count, 1, "Conflito financeiro de preço deve ser registrado explicitamente");

    // Preço local mais recente (2500c) NÃO pode ter sido sobrescrito silenciosamente!
    let sale_price: i64 = conn
        .query_row("SELECT sale_price_cents FROM products WHERE id = 'prod-fin-01'", [], |r| r.get(0))
        .unwrap();
    assert_eq!(sale_price, 2500, "Sobrescrita silenciosa de preço local mais recente deve ser bloqueada");

    let unresolved: i64 = conn
        .query_row("SELECT COUNT(*) FROM sync_conflicts WHERE resolved = 0 AND entity_id = 'prod-fin-01'", [], |r| r.get(0))
        .unwrap();
    assert_eq!(unresolved, 1);
}

#[test]
fn test_p1_csv_import_and_auto_backup_with_restore() {
    let ts = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis();
    let temp_dir = std::env::temp_dir().join(format!("konnexy_p1_test_{}", ts));
    std::fs::create_dir_all(&temp_dir).unwrap();
    let db_path = temp_dir.join("pdv_core.db");
    let backup_dir = temp_dir.join("backups");

    let mut conn = Connection::open(&db_path).unwrap();
    run_migrations(&mut conn).unwrap();

    // 1. Parser monetário BRL sem float
    assert_eq!(parse_brl_str_to_cents("R$ 1.234,56").unwrap(), 123456);
    assert_eq!(parse_brl_str_to_cents("10,50").unwrap(), 1050);
    assert_eq!(parse_brl_str_to_cents("9.9").unwrap(), 990);
    assert!(parse_brl_str_to_cents("-5,00").is_err());

    // 2. Importação CSV de produtos e estoque inicial
    let csv = "\
nome;sku;codigo_barras;unidade;custo;venda;estoque_inicial;estoque_minimo
Arroz Tipo 1 5kg;ARR-5KG;7890001112223;UN;18,90;27,50;40;5
Queijo Minas Frescal;QUE-KG;;KG;32,00;49,90;12.5;2
Item Inválido Negativo;BAD-01;;UN;-1,00;10,00;5;1
";

    let summary = import_products_csv_in_conn(&mut conn, csv, "usr-admin-01").unwrap();
    assert_eq!(summary.imported_count, 2);
    assert_eq!(summary.skipped_count, 1);
    assert_eq!(summary.errors.len(), 1);

    let prod_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM products WHERE deleted_at IS NULL", [], |r| r.get(0))
        .unwrap();
    assert_eq!(prod_count, 2);

    // 3. Backup automático agendado
    let auto_meta = maybe_run_auto_backup_in_conn(&conn, &backup_dir)
        .unwrap()
        .expect("Primeira execução com last_auto_backup_at NULL deve gerar backup automático");
    assert_eq!(auto_meta.total_products, 2);

    // Segunda chamada imediata não deve duplicar (dentro do intervalo de 24h)
    let second_run = maybe_run_auto_backup_in_conn(&conn, &backup_dir).unwrap();
    assert!(second_run.is_none());

    // 4. Simular perda/exclusão acidental de produto e validar restauração completa do backup automático
    conn.execute("DELETE FROM stock_movements", []).unwrap();
    conn.execute("DELETE FROM products", []).unwrap();
    let count_after_loss: i64 = conn
        .query_row("SELECT COUNT(*) FROM products", [], |r| r.get(0))
        .unwrap();
    assert_eq!(count_after_loss, 0);

    restore_backup_into_conn(&mut conn, &backup_dir, std::path::Path::new(&auto_meta.filepath))
        .expect("Restauração completa a partir do backup automático deve funcionar");

    let count_restored: i64 = conn
        .query_row("SELECT COUNT(*) FROM products", [], |r| r.get(0))
        .unwrap();
    assert_eq!(count_restored, 2, "Restauração deve recuperar 100% dos produtos importados");

    let _ = std::fs::remove_dir_all(&temp_dir);
}
