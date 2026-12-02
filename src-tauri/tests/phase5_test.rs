use chrono::NaiveDate;
use ed25519_dalek::{Signer, SigningKey};
use konnexy_pdv_core_lib::commands::license::{
    build_canonical_license_message, evaluate_license_file, get_machine_fingerprint,
    verify_license_signature_with_key, LicenseFile, LicensePayload,
};
use konnexy_pdv_core_lib::db::migrations::run_migrations;
use rusqlite::Connection;

fn sign_for_test(payload: &LicensePayload, seed: [u8; 32]) -> (LicenseFile, String) {
    let signing_key = SigningKey::from_bytes(&seed);
    let pub_hex = hex::encode(signing_key.verifying_key().to_bytes());
    let msg = build_canonical_license_message(payload);
    let sig = signing_key.sign(msg.as_bytes());
    let file = LicenseFile {
        version: 2,
        algorithm: "Ed25519".to_string(),
        payload: payload.clone(),
        signature: hex::encode(sig.to_bytes()),
    };
    (file, pub_hex)
}

#[test]
fn test_license_ed25519_signature_validation_and_tamper_resistance() {
    let machine_id = get_machine_fingerprint();
    assert!(machine_id.starts_with("KNX-"));

    let payload = LicensePayload {
        client_id: "11111111-2222-3333-4444-555555555555".to_string(),
        client_name: "Supermercado Progresso".to_string(),
        installation_id: machine_id.clone(),
        plan: "Enterprise".to_string(),
        max_terminals: 5,
        modules_enabled: vec![
            "reports".to_string(),
            "pos".to_string(),
            "financial".to_string(),
        ],
        expires_at: "2027-12-31".to_string(),
    };

    let (license_file, pub_hex) = sign_for_test(&payload, [42u8; 32]);
    assert!(
        verify_license_signature_with_key(&license_file, &pub_hex).unwrap(),
        "Assinatura Ed25519 válida deve passar"
    );

    let today = NaiveDate::from_ymd_opt(2026, 11, 30).unwrap();
    let eval_ok = evaluate_license_file(&license_file, &machine_id, &pub_hex, today).unwrap();
    assert!(eval_ok.is_valid);
    assert_eq!(eval_ok.status, "active");
    assert_eq!(eval_ok.days_remaining, Some(396));

    // Adulteração do plano deve invalidar assinatura imediatamente
    let mut tampered = license_file.clone();
    tampered.payload.max_terminals = 999;
    let eval_tampered = evaluate_license_file(&tampered, &machine_id, &pub_hex, today).unwrap();
    assert!(!eval_tampered.is_valid);
    assert_eq!(eval_tampered.status, "tampered");

    // Chave pública diferente deve rejeitar
    let other_pub = hex::encode(SigningKey::from_bytes(&[99u8; 32]).verifying_key().to_bytes());
    assert!(!verify_license_signature_with_key(&license_file, &other_pub).unwrap());

    // Máquina diferente deve retornar invalid_machine
    let eval_machine = evaluate_license_file(&license_file, "KNX-0000-0000-0000", &pub_hex, today).unwrap();
    assert!(!eval_machine.is_valid);
    assert_eq!(eval_machine.status, "invalid_machine");

    // Licença expirada deve indicar expired sem apagar dados/módulos de consulta
    let future_today = NaiveDate::from_ymd_opt(2028, 1, 5).unwrap();
    let eval_expired = evaluate_license_file(&license_file, &machine_id, &pub_hex, future_today).unwrap();
    assert!(!eval_expired.is_valid);
    assert_eq!(eval_expired.status, "expired");
    assert!(!eval_expired.modules_enabled.is_empty());
}

#[test]
fn test_sync_queue_offline_first() {
    let mut conn = Connection::open_in_memory().expect("Falha ao abrir SQLite");
    run_migrations(&mut conn).expect("Falha ao rodar migrations");

    conn.execute(
        "INSERT INTO sync_queue (id, entity_name, entity_id, operation, payload_json, attempts, status, created_at)
         VALUES ('sync-01', 'sales', 'sale-101', 'INSERT', '{\"total_cents\": 1500}', 0, 'pending', datetime('now'))",
        [],
    )
    .expect("Erro ao enfileirar sync");

    let pending: i64 = conn
        .query_row(
            "SELECT count(*) FROM sync_queue WHERE status = 'pending'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(pending, 1);

    conn.execute(
        "UPDATE sync_queue SET status = 'completed', attempts = attempts + 1, processed_at = datetime('now') WHERE id = 'sync-01'",
        [],
    )
    .expect("Erro ao processar sync");

    let completed: i64 = conn
        .query_row(
            "SELECT count(*) FROM sync_queue WHERE status = 'completed'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(completed, 1);
}
