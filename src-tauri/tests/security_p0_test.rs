use chrono::NaiveDate;
use ed25519_dalek::{Signer, SigningKey};
use konnexy_pdv_core_lib::auth::session::SessionManager;
use konnexy_pdv_core_lib::auth::{
    hash_legacy_sha256_for_test, hash_password, needs_rehash, verify_password,
    InitialSetupPayload, LoginPayload, UserProfile,
};
use konnexy_pdv_core_lib::commands::auth::{
    complete_initial_setup_in_conn, get_setup_status_in_conn, login_in_conn,
};
use konnexy_pdv_core_lib::commands::license::{
    build_canonical_license_message, check_license_module_write_access,
    evaluate_license_file_with_policy, LicenseFile, LicensePayload,
};
use konnexy_pdv_core_lib::commands::products::{create_product_in_conn, CreateProductPayload};
use konnexy_pdv_core_lib::commands::sales::{
    cancel_sale_in_conn, create_sale_in_conn, CancelSalePayload, CreateSaleItemPayload,
    CreateSalePayload, CreateSalePaymentPayload,
};
use konnexy_pdv_core_lib::db::migrations::run_migrations;
use rusqlite::{params, Connection};

fn setup_memory_db() -> Connection {
    let mut conn = Connection::open_in_memory().expect("Falha ao abrir SQLite");
    run_migrations(&mut conn).expect("Falha ao executar migrations");
    conn
}

fn sign_license(payload: &LicensePayload, seed: [u8; 32]) -> (LicenseFile, String) {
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
fn test_p0_argon2id_hashing_and_transparent_legacy_migration() {
    let mut conn = setup_memory_db();

    // 1. Concluir primeiro acesso para liberar autenticação normal
    complete_initial_setup_in_conn(
        &mut conn,
        InitialSetupPayload {
            admin_name: "Admin Comercial".to_string(),
            admin_username: "admin".to_string(),
            admin_password: "Konnexy@2026Strong".to_string(),
            admin_pin: "7531".to_string(),
            app_name: Some("Loja Teste PDV".to_string()),
            company_name: "Loja Teste Ltda".to_string(),
            trade_name: None,
            cnpj: Some("12.345.678/0001-99".to_string()),
            phone: None,
            email: None,
        },
    )
    .expect("Setup inicial válido deve concluir");

    // 2. Inserir operador legado usando formato antigo sha256$1000$...
    let legacy_hash = hash_legacy_sha256_for_test("Operador#2026", "legacy_salt_abc", 1000);
    assert!(needs_rehash(&legacy_hash));

    conn.execute(
        "INSERT INTO users (id, name, username, password_hash, role, pin_code, active, must_change_password, created_at, updated_at)
         VALUES ('usr-legacy-01', 'Operador Legado', 'operador_legado', ?1, 'cashier', '6428', 1, 0, datetime('now'), datetime('now'))",
        params![legacy_hash],
    )
    .expect("Inserção de operador legado deve funcionar");

    // 3. Login com senha antiga deve autenticar e migrar transparentemente para Argon2id
    let logged = login_in_conn(
        &mut conn,
        &LoginPayload {
            username: "operador_legado".to_string(),
            password: "Operador#2026".to_string(),
        },
    )
    .expect("Login de operador com hash legado deve funcionar");
    assert_eq!(logged.id, "usr-legacy-01");

    // 4. Conferir que o hash no SQLite agora é Argon2id com salt individual
    let stored_after: String = conn
        .query_row(
            "SELECT password_hash FROM users WHERE id = 'usr-legacy-01'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert!(
        stored_after.starts_with("$argon2id$"),
        "Hash legado deve ter sido migrado automaticamente para Argon2id, obtido: {}",
        stored_after
    );
    assert!(!needs_rehash(&stored_after));
    assert!(verify_password("Operador#2026", &stored_after));

    // 5. Conferir registro de auditoria da migração transparente
    let audit_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM audit_logs WHERE user_id = 'usr-legacy-01' AND action = 'PASSWORD_UPGRADED_ARGON2ID'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(audit_count, 1, "Migração para Argon2id deve ser auditada");

    // 6. Segundo login continua autenticando perfeitamente via Argon2id
    let logged_again = login_in_conn(
        &mut conn,
        &LoginPayload {
            username: "operador_legado".to_string(),
            password: "Operador#2026".to_string(),
        },
    )
    .expect("Login pós-migração Argon2id deve funcionar");
    assert_eq!(logged_again.username, "operador_legado");

    // 7. Salts aleatórios individuais para mesma senha
    let h1 = hash_password("MesmaSenha2026!");
    let h2 = hash_password("MesmaSenha2026!");
    assert_ne!(h1, h2);
}

#[test]
fn test_p0_first_access_blocks_default_admin_credentials() {
    let mut conn = setup_memory_db();

    let status_before = get_setup_status_in_conn(&conn).unwrap();
    assert!(!status_before.setup_completed);
    assert!(status_before.requires_initial_setup);
    assert!(status_before.default_admin_blocked);

    // Tentativa de login com admin / admin123 deve ser BLOQUEADA antes do primeiro acesso
    let blocked_login = login_in_conn(
        &mut conn,
        &LoginPayload {
            username: "admin".to_string(),
            password: "admin123".to_string(),
        },
    );
    assert!(
        blocked_login.is_err(),
        "Credencial padrão admin/admin123 deve ser bloqueada em instalações comerciais"
    );

    // Setup com senha padrão 'admin123' deve ser REJEITADO
    let weak_pwd_setup = complete_initial_setup_in_conn(
        &mut conn,
        InitialSetupPayload {
            admin_name: "Admin".to_string(),
            admin_username: "admin".to_string(),
            admin_password: "admin123".to_string(),
            admin_pin: "8472".to_string(),
            app_name: None,
            company_name: "Empresa Teste".to_string(),
            trade_name: None,
            cnpj: None,
            phone: None,
            email: None,
        },
    );
    assert!(weak_pwd_setup.is_err(), "Setup não pode aceitar senha padrão admin123");

    // Setup com PIN trivial '1234' deve ser REJEITADO
    let weak_pin_setup = complete_initial_setup_in_conn(
        &mut conn,
        InitialSetupPayload {
            admin_name: "Admin".to_string(),
            admin_username: "admin".to_string(),
            admin_password: "Exclusiva#2026".to_string(),
            admin_pin: "1234".to_string(),
            app_name: None,
            company_name: "Empresa Teste".to_string(),
            trade_name: None,
            cnpj: None,
            phone: None,
            email: None,
        },
    );
    assert!(weak_pin_setup.is_err(), "Setup não pode aceitar PIN padrão 1234");

    // Setup válido com credenciais exclusivas
    let admin = complete_initial_setup_in_conn(
        &mut conn,
        InitialSetupPayload {
            admin_name: "Gestora Comercial".to_string(),
            admin_username: "gestora".to_string(),
            admin_password: "Exclusiva#2026".to_string(),
            admin_pin: "8472".to_string(),
            app_name: Some("Comercial PDV".to_string()),
            company_name: "Comercial Exemplo Ltda".to_string(),
            trade_name: Some("Exemplo".to_string()),
            cnpj: Some("11.222.333/0001-81".to_string()),
            phone: None,
            email: None,
        },
    )
    .expect("Setup com credenciais fortes deve ser aceito");
    assert_eq!(admin.username, "gestora");
    assert!(!admin.must_change_password);

    // Reexecução do setup inicial após concluído deve ser BLOQUEADA (previne sequestro de conta)
    let hijack_attempt = complete_initial_setup_in_conn(
        &mut conn,
        InitialSetupPayload {
            admin_name: "Invasor".to_string(),
            admin_username: "hacker".to_string(),
            admin_password: "Hacker#2026".to_string(),
            admin_pin: "9876".to_string(),
            app_name: None,
            company_name: "Fake".to_string(),
            trade_name: None,
            cnpj: None,
            phone: None,
            email: None,
        },
    );
    assert!(hijack_attempt.is_err(), "Não pode reexecutar setup após concluído");

    // Senha antiga não funciona mais; nova senha exclusiva funciona
    assert!(login_in_conn(
        &mut conn,
        &LoginPayload {
            username: "gestora".to_string(),
            password: "admin123".to_string(),
        }
    )
    .is_err());

    let ok_login = login_in_conn(
        &mut conn,
        &LoginPayload {
            username: "gestora".to_string(),
            password: "Exclusiva#2026".to_string(),
        },
    )
    .expect("Login com nova credencial exclusiva deve funcionar");
    assert_eq!(ok_login.id, "usr-admin-01");
}

#[test]
fn test_p0_rbac_session_lock_identity_spoofing_and_throttling() {
    let session = SessionManager::new();

    // Sem login -> bloqueado
    assert!(session.require_authenticated().is_err());
    assert!(session.require_permission("users.manage").is_err());

    // Autenticar como operador de caixa com permissões restritas
    let cashier = UserProfile {
        id: "usr-cashier-01".to_string(),
        name: "Caixa 01".to_string(),
        username: "caixa01".to_string(),
        role: "cashier".to_string(),
        pin_code: None,
        active: true,
        must_change_password: false,
        permissions: vec!["pos.apply_discount".to_string()],
    };
    session.set_authenticated(cashier).unwrap();

    assert!(session.require_authenticated().is_ok());
    assert!(session.require_permission("pos.apply_discount").is_ok());

    // Permissões administrativas devem ser negadas ao caixa
    assert!(session.require_permission("users.manage").is_err());
    assert!(session.require_permission("settings.manage").is_err());
    assert!(session.require_permission("financial.manage").is_err());
    assert!(session.require_permission("inventory.adjust").is_err());

    // Tentativa de falsificar identificador de outro operador (spoofing)
    assert!(session.require_actor_matches_or_manager("usr-cashier-01").is_ok());
    assert!(
        session.require_actor_matches_or_manager("usr-admin-01").is_err(),
        "Caixa não pode operar se passando por outro operador"
    );

    // Terminal bloqueado deve impedir todas as operações até desbloqueio por PIN
    session.set_locked(true).unwrap();
    assert!(session.require_authenticated().is_err());
    session.set_locked(false).unwrap();
    assert!(session.require_authenticated().is_ok());

    // Proteção contra força bruta (5 falhas -> throttle)
    for _ in 0..5 {
        session.record_failed_login("admin");
    }
    assert!(
        session.check_login_throttle("admin").is_err(),
        "Deve bloquear temporariamente após 5 falhas consecutivas"
    );
}

#[test]
fn test_p0_financial_tampering_and_unauthorized_sale_cancellation() {
    let mut conn = setup_memory_db();

    // Criar operador de caixa SEM permissão pos.cancel_sale
    conn.execute(
        "INSERT INTO users (id, name, username, password_hash, role, pin_code, active, must_change_password, created_at, updated_at)
         VALUES ('usr-caixa-sem-cancel', 'Caixa Comum', 'caixacomum', ?1, 'cashier', '5566', 1, 0, datetime('now'), datetime('now'))",
        params![hash_password("Caixa#2026")],
    )
    .unwrap();

    // Criar produto real com preço R$ 50,00 (5000 centavos)
    let product = create_product_in_conn(
        &mut conn,
        CreateProductPayload {
            category_id: None,
            name: "Produto Comercial".to_string(),
            description: None,
            sku: Some("PROD-P0".to_string()),
            barcode: None,
            unit_type: "UN".to_string(),
            cost_price_cents: 2500,
            sale_price_cents: 5000,
            min_stock: 1.0,
            initial_stock: 10.0,
            allow_fractional: false,
        },
    )
    .unwrap();

    // Abrir sessão de caixa
    conn.execute(
        "INSERT INTO pos_sessions (id, terminal_id, user_id, opened_at, initial_cash_cents, status)
         VALUES ('sess-p0', 'T01', 'usr-caixa-sem-cancel', datetime('now'), 10000, 'open')",
        [],
    )
    .unwrap();

    // 1. Tentativa de adulterar preço unitário no payload (envia R$ 1,00 em vez de R$ 50,00)
    let tampered_price = create_sale_in_conn(
        &mut conn,
        CreateSalePayload {
            session_id: "sess-p0".to_string(),
            cashier_id: "usr-caixa-sem-cancel".to_string(),
            customer_id: None,
            discount_cents: 0,
            notes: None,
            items: vec![CreateSaleItemPayload {
                product_id: product.id.clone(),
                variant_id: None,
                product_name: "Produto Adulterado".to_string(),
                unit_price_cents: 100, // adulterado!
                cost_price_cents: 10,
                quantity: 1.0,
                discount_cents: 0,
                total_cents: 100, // adulterado!
            }],
            payments: vec![CreateSalePaymentPayload {
                method: "pix".to_string(),
                amount_cents: 100,
                installments: None,
                reference_code: None,
            }],
        },
    );
    assert!(
        tampered_price.is_err(),
        "Backend deve recalcular pelo preço real (5000) e rejeitar pagamento insuficiente (100)"
    );

    // 2. Venda legítima de R$ 50,00
    let sale = create_sale_in_conn(
        &mut conn,
        CreateSalePayload {
            session_id: "sess-p0".to_string(),
            cashier_id: "usr-caixa-sem-cancel".to_string(),
            customer_id: None,
            discount_cents: 0,
            notes: None,
            items: vec![CreateSaleItemPayload {
                product_id: product.id.clone(),
                variant_id: None,
                product_name: product.name.clone(),
                unit_price_cents: 5000,
                cost_price_cents: 2500,
                quantity: 1.0,
                discount_cents: 0,
                total_cents: 5000,
            }],
            payments: vec![CreateSalePaymentPayload {
                method: "pix".to_string(),
                amount_cents: 5000,
                installments: None,
                reference_code: None,
            }],
        },
    )
    .expect("Venda legítima deve concluir");

    // 3. Tentativa de cancelamento por operador SEM permissão 'pos.cancel_sale' deve ser REJEITADA
    let unauth_cancel = cancel_sale_in_conn(
        &mut conn,
        CancelSalePayload {
            sale_id: sale.id.clone(),
            canceled_by_user_id: "usr-caixa-sem-cancel".to_string(),
            cancel_reason: "Tentativa sem permissão".to_string(),
        },
    );
    assert!(
        unauth_cancel.is_err(),
        "Operador sem pos.cancel_sale não pode cancelar venda no backend"
    );

    // 4. Cancelamento autorizado por administrador deve concluir e estornar estoque
    let auth_cancel = cancel_sale_in_conn(
        &mut conn,
        CancelSalePayload {
            sale_id: sale.id,
            canceled_by_user_id: "usr-admin-01".to_string(),
            cancel_reason: "Cancelamento autorizado pelo gerente".to_string(),
        },
    );
    assert!(auth_cancel.is_ok());
}

#[test]
fn test_p0_license_policy_matrix_and_historical_preservation() {
    let machine_id = "KNX-1111-2222-3333";
    let payload = LicensePayload {
        client_id: "cli-p0-01".to_string(),
        client_name: "Farmácia Modelo".to_string(),
        installation_id: machine_id.to_string(),
        plan: "Essencial".to_string(),
        max_terminals: 1,
        modules_enabled: vec!["pos".to_string(), "products".to_string()],
        expires_at: "2027-06-30".to_string(),
    };

    let (license, pub_hex) = sign_license(&payload, [77u8; 32]);

    // 1. Licença ativa: permite módulos contratados, bloqueia módulo NÃO contratado (financial)
    let active_status = evaluate_license_file_with_policy(
        &license,
        machine_id,
        &pub_hex,
        NaiveDate::from_ymd_opt(2027, 6, 1).unwrap(),
        false,
        true,
    )
    .unwrap();
    assert_eq!(active_status.policy_mode, "full");
    assert!(active_status.allows_commercial_writes);
    assert!(active_status.allows_historical_read_and_export);
    assert!(check_license_module_write_access(&active_status, "pos").is_ok());
    assert!(check_license_module_write_access(&active_status, "products").is_ok());
    assert!(
        check_license_module_write_access(&active_status, "financial").is_err(),
        "Módulo não contratado deve ser bloqueado no backend Rust"
    );

    // 2. Licença expirada dentro da tolerância offline (3 dias após expiração -> restam 4 dias de carência)
    let grace_status = evaluate_license_file_with_policy(
        &license,
        machine_id,
        &pub_hex,
        NaiveDate::from_ymd_opt(2027, 7, 3).unwrap(),
        false,
        true,
    )
    .unwrap();
    assert_eq!(grace_status.status, "expired");
    assert_eq!(grace_status.policy_mode, "grace_offline");
    assert!(grace_status.allows_commercial_writes);
    assert_eq!(grace_status.grace_days_remaining, Some(4));
    assert!(check_license_module_write_access(&grace_status, "pos").is_ok());

    // 3. Licença expirada além da tolerância offline (10 dias após expiração) -> somente leitura histórica
    let expired_status = evaluate_license_file_with_policy(
        &license,
        machine_id,
        &pub_hex,
        NaiveDate::from_ymd_opt(2027, 7, 10).unwrap(),
        false,
        true,
    )
    .unwrap();
    assert_eq!(expired_status.status, "expired");
    assert_eq!(expired_status.policy_mode, "read_only_historical");
    assert!(!expired_status.allows_commercial_writes);
    assert!(
        expired_status.allows_historical_read_and_export,
        "Consulta histórica, relatórios e backups nunca podem ser bloqueados"
    );
    assert!(check_license_module_write_access(&expired_status, "pos").is_err());

    // 4. Licença revogada -> bloqueia escrita, preserva histórico
    let revoked_status = evaluate_license_file_with_policy(
        &license,
        machine_id,
        &pub_hex,
        NaiveDate::from_ymd_opt(2027, 6, 1).unwrap(),
        true,
        true,
    )
    .unwrap();
    assert_eq!(revoked_status.status, "revoked");
    assert!(!revoked_status.allows_commercial_writes);
    assert!(revoked_status.allows_historical_read_and_export);
    assert!(check_license_module_write_access(&revoked_status, "pos").is_err());

    // 5. Adulteração de módulos licenciados quebra assinatura Ed25519
    let mut tampered = license.clone();
    tampered.payload.modules_enabled.push("financial".to_string());
    let tampered_status = evaluate_license_file_with_policy(
        &tampered,
        machine_id,
        &pub_hex,
        NaiveDate::from_ymd_opt(2027, 6, 1).unwrap(),
        false,
        true,
    )
    .unwrap();
    assert_eq!(tampered_status.status, "tampered");
    assert!(!tampered_status.allows_commercial_writes);
    assert!(tampered_status.allows_historical_read_and_export);
    assert!(check_license_module_write_access(&tampered_status, "pos").is_err());
}
