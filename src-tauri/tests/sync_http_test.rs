use konnexy_pdv_core_lib::commands::sync::{
    normalize_event_uuid, process_sync_queue_in_conn, pull_remote_sync_events_in_conn,
};
use konnexy_pdv_core_lib::db::migrations::run_migrations;
use rusqlite::Connection;
use std::io::{Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::thread;
use std::time::Duration;
use uuid::Uuid;

fn read_http_request(stream: &mut TcpStream) -> String {
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
    let mut data = Vec::new();
    let mut chunk = [0u8; 4096];
    let mut content_len: usize = 0;
    let mut header_end: Option<usize> = None;

    loop {
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                data.extend_from_slice(&chunk[..n]);
                if header_end.is_none() {
                    if let Some(pos) = data.windows(4).position(|w| w == b"\r\n\r\n") {
                        let end = pos + 4;
                        header_end = Some(end);
                        let headers = String::from_utf8_lossy(&data[..end]).to_lowercase();
                        for line in headers.lines() {
                            if let Some(val) = line.strip_prefix("content-length:") {
                                content_len = val.trim().parse::<usize>().unwrap_or(0);
                            }
                        }
                    }
                }
                if let Some(end) = header_end {
                    if data.len() >= end + content_len {
                        break;
                    }
                }
            }
            Err(_) => break,
        }
    }
    String::from_utf8_lossy(&data).to_string()
}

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
        let req_str = read_http_request(&mut stream);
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
        let _ = stream.flush();
        let _ = stream.shutdown(Shutdown::Write);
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

#[test]
fn test_multi_terminal_pull_idempotency_and_offline_stock_conflict() {
    let mut conn = Connection::open_in_memory().expect("abrir SQLite");
    run_migrations(&mut conn).expect("rodar migrations");

    let ev_prod = Uuid::new_v4().to_string();
    let ev_update = Uuid::new_v4().to_string();
    let ev_sale = Uuid::new_v4().to_string();

    let payload_body = serde_json::json!({
        "ok": true,
        "next_cursor": "2026-12-01T18:10:00Z",
        "has_more": false,
        "events": [
            {
                "event_id": ev_prod,
                "source_installation_id": "inst-caixa-01",
                "received_at": "2026-12-01T18:08:00Z",
                "payload": {
                    "entity_name": "products",
                    "entity_id": "prod-multi-1",
                    "operation": "INSERT",
                    "data": {
                        "id": "prod-multi-1",
                        "name": "Refrigerante 2L",
                        "unit_type": "UN",
                        "cost_price_cents": 500,
                        "sale_price_cents": 950,
                        "current_stock": 2.0
                    }
                }
            },
            {
                "event_id": ev_update,
                "source_installation_id": "inst-caixa-01",
                "received_at": "2026-12-01T18:09:00Z",
                "payload": {
                    "entity_name": "products",
                    "entity_id": "prod-multi-1",
                    "operation": "UPDATE",
                    "data": {
                        "id": "prod-multi-1",
                        "name": "Refrigerante Cola 2L",
                        "unit_type": "UN",
                        "cost_price_cents": 520,
                        "sale_price_cents": 990
                    }
                }
            },
            {
                "event_id": ev_sale,
                "source_installation_id": "inst-caixa-01",
                "received_at": "2026-12-01T18:10:00Z",
                "payload": {
                    "entity_name": "sales",
                    "entity_id": "sale-multi-1",
                    "operation": "INSERT",
                    "data": {
                        "sale_number": 77,
                        "items": [
                            { "product_id": "prod-multi-1", "variant_id": null, "quantity": 3.0 }
                        ]
                    }
                }
            }
        ]
    })
    .to_string();

    // Servidor HTTP responde duas vezes (1ª pull normal + 2ª pull replay para provar idempotência)
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind local pull server");
    let addr = listener.local_addr().unwrap();
    let body_clone = payload_body.clone();

    let handle = thread::spawn(move || {
        for _ in 0..2 {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = [0u8; 4096];
            let n = stream.read(&mut buf).unwrap();
            let req_str = String::from_utf8_lossy(&buf[..n]).to_string();
            assert!(req_str.contains("GET /api/sync/events"));
            assert!(req_str.contains("Authorization: Bearer knx_sync_caixa2"));

            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body_clone.len(),
                body_clone
            );
            stream.write_all(resp.as_bytes()).unwrap();
        }
    });

    // 1º Pull: aplica cadastro, atualização de preço e delta de venda (2.0 - 3.0 = -1.0 -> conflito explícito!)
    let first = pull_remote_sync_events_in_conn(
        &mut conn,
        Some(format!("http://{}", addr)),
        Some("knx_sync_caixa2".to_string()),
    )
    .expect("1º pull multi-caixa deve concluir");
    assert_eq!(first.applied_count, 3);
    assert_eq!(first.skipped_count, 0);
    assert_eq!(first.conflicts_count, 1);

    let (name, sale_cents, stock): (String, i64, f64) = conn
        .query_row(
            "SELECT name, sale_price_cents, current_stock FROM products WHERE id = 'prod-multi-1'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .unwrap();
    assert_eq!(name, "Refrigerante Cola 2L");
    assert_eq!(sale_cents, 990);
    assert!((stock - (-1.0)).abs() < 1e-6);

    // 2º Pull (replay dos mesmos event_ids): 0 aplicados, 3 pulados, estoque NÃO sofre segunda baixa!
    let replay = pull_remote_sync_events_in_conn(
        &mut conn,
        Some(format!("http://{}", addr)),
        Some("knx_sync_caixa2".to_string()),
    )
    .expect("2º pull replay deve ser idempotente");
    assert_eq!(replay.applied_count, 0);
    assert_eq!(replay.skipped_count, 3);

    let stock_after_replay: f64 = conn
        .query_row("SELECT current_stock FROM products WHERE id = 'prod-multi-1'", [], |r| r.get(0))
        .unwrap();
    assert!((stock_after_replay - (-1.0)).abs() < 1e-6);

    handle.join().unwrap();
}
