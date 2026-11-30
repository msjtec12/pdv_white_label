use konnexy_pdv_core_lib::commands::license::{
    compute_license_signature, generate_signed_license, get_machine_fingerprint, LicensePayload,
};
use konnexy_pdv_core_lib::db::migrations::run_migrations;
use rusqlite::Connection;

#[test]
fn test_license_signature_and_validation() {
    let machine_id = get_machine_fingerprint();
    assert!(machine_id.starts_with("KNX-"));

    let payload = LicensePayload {
        client_id: "cli-enterprise-01".to_string(),
        client_name: "Supermercado Progresso".to_string(),
        installation_id: machine_id.clone(),
        plan: "Enterprise".to_string(),
        max_terminals: 5,
        modules_enabled: vec!["pos".to_string(), "financial".to_string(), "reports".to_string()],
        expires_at: "2027-12-31".to_string(),
    };

    let license_file = generate_signed_license(payload.clone());
    let sig = compute_license_signature(&license_file.payload);

    assert_eq!(license_file.signature, sig, "A assinatura criptográfica deve ser válida");
}

#[test]
fn test_sync_queue_offline_first() {
    let mut conn = Connection::open_in_memory().expect("Falha ao abrir SQLite");
    run_migrations(&mut conn).expect("Falha ao rodar migrations");

    // Inserir item na fila de sincronização
    conn.execute(
        "INSERT INTO sync_queue (id, entity_name, entity_id, operation, payload_json, attempts, status, created_at)
         VALUES ('sync-01', 'sales', 'sale-101', 'INSERT', '{\"total_cents\": 1500}', 0, 'pending', datetime('now'))",
        [],
    ).expect("Erro ao enfileirar sync");

    let pending: i64 = conn.query_row(
        "SELECT count(*) FROM sync_queue WHERE status = 'pending'",
        [],
        |r| r.get(0),
    ).unwrap();
    assert_eq!(pending, 1);

    // Processar fila
    conn.execute(
        "UPDATE sync_queue SET status = 'completed', attempts = attempts + 1, processed_at = datetime('now') WHERE id = 'sync-01'",
        [],
    ).expect("Erro ao processar sync");

    let completed: i64 = conn.query_row(
        "SELECT count(*) FROM sync_queue WHERE status = 'completed'",
        [],
        |r| r.get(0),
    ).unwrap();
    assert_eq!(completed, 1);
}
