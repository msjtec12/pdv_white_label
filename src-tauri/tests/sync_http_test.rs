use konnexy_pdv_core_lib::commands::sync::{normalize_event_uuid, process_sync_queue_in_conn};
use konnexy_pdv_core_lib::db::migrations::run_migrations;
use rusqlite::Connection;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::thread;
use uuid::Uuid;

#[test]
fn test_real_http_sync_idempotency_and_offline_preservation() {
    let mut conn = Connection::open_in_memory().expect("abrir SQLite");
    run_migrations(&mut conn).expect("rodar migrations");

    let ev1 = Uuid::new_v4().to_string();
    let ev2 = Uuid::new_v4().to_string();

    conn.execute(
        "INSERT INTO sync_queue (id, entity_name, entity_id, operation, payload_json, attempts, status, created_at)
         VALUES (?1, 'sales', 'sale-1', 'INSERT', '{\"total_cents\":1500}', 0, 'pending', datetime('now'))",
        [&ev1],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO sync_queue (id, entity_name, entity_id, operation, payload_json, attempts, status, created_at)
         VALUES (?1, 'sales', 'sale-2', 'INSERT', '{\"total_cents\":2500}', 0, 'pending', datetime('now'))",
        [&ev2],
    )
    .unwrap();

    // 1. Sem servidor acessível (cenário offline): deve falhar graciosamente mantendo os 2 itens pendentes
    let offline_err = process_sync_queue_in_conn(
        &conn,
        Some("http://127.0.0.1:1".to_string()),
        Some("knx_sync_test_token_12345678901234567890123456789012".to_string()),
    );
    assert!(offline_err.is_err());

    let pending_offline: i64 = conn
        .query_row("SELECT COUNT(*) FROM sync_queue WHERE status = 'pending'", [], |r| r.get(0))
        .unwrap();
    assert_eq!(pending_offline, 2, "Nenhum dado local pode ser perdido quando offline");

    // 2. Servidor HTTP real local respondendo com contrato idempotente (1 aceito + 1 duplicado)
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind local test server");
    let addr = listener.local_addr().unwrap();
    let expected_ev1 = normalize_event_uuid(&ev1);
    let expected_ev2 = normalize_event_uuid(&ev2);

    let handle = thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let mut buf = [0u8; 4096];
        let n = stream.read(&mut buf).unwrap();
        let req_str = String::from_utf8_lossy(&buf[..n]).to_string();
        assert!(req_str.contains("POST /api/sync/events"));
        assert!(req_str.contains("Authorization: Bearer knx_sync_valid_token"));

        let body = format!(
            "{{\"ok\":true,\"accepted_ids\":[\"{}\"],\"duplicate_ids\":[\"{}\"]}}",
            expected_ev1, expected_ev2
        );
        let resp = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            body.len(),
            body
        );
        stream.write_all(resp.as_bytes()).unwrap();
    });

    let synced = process_sync_queue_in_conn(
        &conn,
        Some(format!("http://{}", addr)),
        Some("knx_sync_valid_token".to_string()),
    )
    .expect("sincronização com servidor HTTP autenticado deve concluir");

    handle.join().unwrap();
    assert_eq!(synced, 2);

    let completed: i64 = conn
        .query_row("SELECT COUNT(*) FROM sync_queue WHERE status = 'completed'", [], |r| r.get(0))
        .unwrap();
    assert_eq!(completed, 2);
}
