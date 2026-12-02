use chrono::NaiveDate;
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use hex;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

use crate::auth::session::SessionManager;
use crate::db::DatabaseManager;

/// Chave pública Ed25519 (32 bytes = 64 hex chars) injetada EXCLUSIVAMENTE em tempo de compilação.
/// Nenhuma chave privada ou segredo simétrico é incorporado ao binário distribuído.
const COMPILED_PUBLIC_KEY_HEX: Option<&str> = option_env!("KONNEXY_LICENSE_PUBLIC_KEY_HEX");

/// Janela explícita de tolerância offline após expiração (7 dias corridos) para evitar
/// interrupção abrupta durante turno comercial ou indisponibilidade temporária de internet.
pub const OFFLINE_GRACE_PERIOD_DAYS: i64 = 7;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct LicensePayload {
    pub client_id: String,
    pub client_name: String,
    pub installation_id: String,
    pub plan: String,
    pub max_terminals: i64,
    pub modules_enabled: Vec<String>,
    pub expires_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct LicenseFile {
    #[serde(default = "default_version")]
    pub version: u8,
    #[serde(default = "default_algorithm")]
    pub algorithm: String,
    pub payload: LicensePayload,
    pub signature: String,
}

fn default_version() -> u8 {
    2
}

fn default_algorithm() -> String {
    "Ed25519".to_string()
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct LicenseStatusInfo {
    pub is_valid: bool,
    /// "active" | "expired" | "revoked" | "invalid_machine" | "no_license" | "tampered" | "public_key_missing"
    pub status: String,
    /// "full" | "grace_offline" | "read_only_historical"
    pub policy_mode: String,
    pub allows_commercial_writes: bool,
    /// Política absoluta: consulta histórica, relatórios, auditoria, backup e exportação NUNCA são bloqueados.
    pub allows_historical_read_and_export: bool,
    pub grace_days_remaining: Option<i64>,
    pub enforcement_active: bool,
    pub policy_message: String,
    pub machine_id: String,
    pub client_name: Option<String>,
    pub plan: Option<String>,
    pub max_terminals: Option<i64>,
    pub modules_enabled: Vec<String>,
    pub expires_at: Option<String>,
    pub days_remaining: Option<i64>,
}

/// Gera identificador determinístico do terminal (Machine ID / Hardware Fingerprint).
pub fn get_machine_fingerprint() -> String {
    let hostname = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "DESKTOP-TERMINAL-01".to_string());

    let user = std::env::var("USERNAME")
        .or_else(|_| std::env::var("USER"))
        .unwrap_or_else(|_| "DEFAULT".to_string());
    let sys_root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".to_string());

    let raw = format!("{}:{}:{}", hostname, user, sys_root);
    let mut hasher = Sha256::new();
    hasher.update(raw.as_bytes());
    let digest = hex::encode(hasher.finalize());

    let part1 = digest[0..4].to_uppercase();
    let part2 = digest[4..8].to_uppercase();
    let part3 = digest[8..12].to_uppercase();

    format!("KNX-{}-{}-{}", part1, part2, part3)
}

/// Serialização canônica determinística idêntica ao `apps/core/licenseCrypto.js`.
pub fn build_canonical_license_message(payload: &LicensePayload) -> String {
    let mut modules: Vec<String> = payload
        .modules_enabled
        .iter()
        .map(|m| m.trim().to_string())
        .filter(|m| !m.is_empty())
        .collect();
    modules.sort();

    format!(
        "KONNEXY_LICENSE_V2\nclient_id={}\nclient_name={}\ninstallation_id={}\nplan={}\nmax_terminals={}\nmodules_enabled={}\nexpires_at={}",
        payload.client_id.trim(),
        payload.client_name.trim(),
        payload.installation_id.trim(),
        payload.plan.trim(),
        payload.max_terminals,
        modules.join(","),
        payload.expires_at.trim()
    )
}

/// Verifica uma licença `.klic` offline contra uma chave pública Ed25519 (64 chars hex).
pub fn verify_license_signature_with_key(
    license: &LicenseFile,
    public_key_hex: &str,
) -> Result<bool, String> {
    if license.algorithm != "Ed25519" {
        return Ok(false);
    }

    let key_bytes = hex::decode(public_key_hex.trim())
        .map_err(|_| "Chave pública Ed25519 inválida (hex malformado).".to_string())?;
    let key_array: [u8; 32] = key_bytes
        .try_into()
        .map_err(|_| "Chave pública Ed25519 deve possuir exatamente 32 bytes.".to_string())?;

    let verifying_key = VerifyingKey::from_bytes(&key_array)
        .map_err(|_| "Chave pública Ed25519 rejeitada pela validação criptográfica.".to_string())?;

    let sig_bytes = match hex::decode(license.signature.trim()) {
        Ok(b) => b,
        Err(_) => return Ok(false),
    };
    let sig_array: [u8; 64] = match sig_bytes.try_into() {
        Ok(arr) => arr,
        Err(_) => return Ok(false),
    };
    let signature = Signature::from_bytes(&sig_array);

    let message = build_canonical_license_message(&license.payload);
    Ok(verifying_key.verify(message.as_bytes(), &signature).is_ok())
}

/// Avalia completamente uma licença `.klic` aplicando a política comercial e de tolerância offline.
pub fn evaluate_license_file_with_policy(
    license: &LicenseFile,
    machine_id: &str,
    public_key_hex: &str,
    today: NaiveDate,
    is_revoked: bool,
    enforcement_active: bool,
) -> Result<LicenseStatusInfo, String> {
    let valid_sig = verify_license_signature_with_key(license, public_key_hex)?;
    if !valid_sig {
        return Ok(LicenseStatusInfo {
            is_valid: false,
            status: "tampered".to_string(),
            policy_mode: "read_only_historical".to_string(),
            allows_commercial_writes: !enforcement_active,
            allows_historical_read_and_export: true,
            grace_days_remaining: Some(0),
            enforcement_active,
            policy_message: "Assinatura Ed25519 inválida ou adulterada. Consulta histórica, relatórios e backups continuam liberados.".to_string(),
            machine_id: machine_id.to_string(),
            client_name: Some(license.payload.client_name.clone()),
            plan: Some(license.payload.plan.clone()),
            max_terminals: Some(license.payload.max_terminals),
            modules_enabled: vec![],
            expires_at: Some(license.payload.expires_at.clone()),
            days_remaining: None,
        });
    }

    if is_revoked {
        return Ok(LicenseStatusInfo {
            is_valid: false,
            status: "revoked".to_string(),
            policy_mode: "read_only_historical".to_string(),
            allows_commercial_writes: !enforcement_active,
            allows_historical_read_and_export: true,
            grace_days_remaining: Some(0),
            enforcement_active,
            policy_message: "Licença revogada. Novas operações comerciais estão suspensas; consulta histórica, relatórios e backups permanecem disponíveis.".to_string(),
            machine_id: machine_id.to_string(),
            client_name: Some(license.payload.client_name.clone()),
            plan: Some(license.payload.plan.clone()),
            max_terminals: Some(license.payload.max_terminals),
            modules_enabled: license.payload.modules_enabled.clone(),
            expires_at: Some(license.payload.expires_at.clone()),
            days_remaining: Some(0),
        });
    }

    if license.payload.installation_id != machine_id && license.payload.installation_id != "*" {
        return Ok(LicenseStatusInfo {
            is_valid: false,
            status: "invalid_machine".to_string(),
            policy_mode: "read_only_historical".to_string(),
            allows_commercial_writes: !enforcement_active,
            allows_historical_read_and_export: true,
            grace_days_remaining: Some(0),
            enforcement_active,
            policy_message: "Licença vinculada a outro terminal. Consulta histórica e backups permanecem liberados.".to_string(),
            machine_id: machine_id.to_string(),
            client_name: Some(license.payload.client_name.clone()),
            plan: Some(license.payload.plan.clone()),
            max_terminals: Some(license.payload.max_terminals),
            modules_enabled: vec![],
            expires_at: Some(license.payload.expires_at.clone()),
            days_remaining: None,
        });
    }

    let exp_date = NaiveDate::parse_from_str(license.payload.expires_at.trim(), "%Y-%m-%d")
        .map_err(|_| "Data de expiração da licença inválida (esperado AAAA-MM-DD).".to_string())?;
    let days_remaining = (exp_date - today).num_days();

    if days_remaining >= 0 {
        return Ok(LicenseStatusInfo {
            is_valid: true,
            status: "active".to_string(),
            policy_mode: "full".to_string(),
            allows_commercial_writes: true,
            allows_historical_read_and_export: true,
            grace_days_remaining: None,
            enforcement_active,
            policy_message: format!(
                "Licença comercial ativa ({} dia(s) restante(s)).",
                days_remaining
            ),
            machine_id: machine_id.to_string(),
            client_name: Some(license.payload.client_name.clone()),
            plan: Some(license.payload.plan.clone()),
            max_terminals: Some(license.payload.max_terminals),
            modules_enabled: license.payload.modules_enabled.clone(),
            expires_at: Some(license.payload.expires_at.clone()),
            days_remaining: Some(days_remaining),
        });
    }

    let days_past_expiry = -days_remaining;
    if days_past_expiry <= OFFLINE_GRACE_PERIOD_DAYS {
        let grace_left = OFFLINE_GRACE_PERIOD_DAYS - days_past_expiry;
        return Ok(LicenseStatusInfo {
            is_valid: false,
            status: "expired".to_string(),
            policy_mode: "grace_offline".to_string(),
            allows_commercial_writes: true,
            allows_historical_read_and_export: true,
            grace_days_remaining: Some(grace_left),
            enforcement_active,
            policy_message: format!(
                "Licença expirada em período de tolerância offline ({} dia(s) restante(s) para renovação sem interrupção do caixa).",
                grace_left
            ),
            machine_id: machine_id.to_string(),
            client_name: Some(license.payload.client_name.clone()),
            plan: Some(license.payload.plan.clone()),
            max_terminals: Some(license.payload.max_terminals),
            modules_enabled: license.payload.modules_enabled.clone(),
            expires_at: Some(license.payload.expires_at.clone()),
            days_remaining: Some(days_remaining),
        });
    }

    Ok(LicenseStatusInfo {
        is_valid: false,
        status: "expired".to_string(),
        policy_mode: "read_only_historical".to_string(),
        allows_commercial_writes: !enforcement_active,
        allows_historical_read_and_export: true,
        grace_days_remaining: Some(0),
        enforcement_active,
        policy_message: "Licença expirada além do período de tolerância offline. Operações de escrita foram bloqueadas; consulta histórica, relatórios, auditoria e backups permanecem 100% disponíveis.".to_string(),
        machine_id: machine_id.to_string(),
        client_name: Some(license.payload.client_name.clone()),
        plan: Some(license.payload.plan.clone()),
        max_terminals: Some(license.payload.max_terminals),
        // Conforme diretriz comercial: licença expirada não bloqueia consulta a dados históricos
        modules_enabled: license.payload.modules_enabled.clone(),
        expires_at: Some(license.payload.expires_at.clone()),
        days_remaining: Some(days_remaining),
    })
}

/// Wrapper compatível com a suíte existente (`phase5_test.rs`).
pub fn evaluate_license_file(
    license: &LicenseFile,
    machine_id: &str,
    public_key_hex: &str,
    today: NaiveDate,
) -> Result<LicenseStatusInfo, String> {
    evaluate_license_file_with_policy(license, machine_id, public_key_hex, today, false, true)
}

/// Verifica se um módulo comercial está liberado para operações de ESCRITA segundo o status da licença.
/// Leituras históricas, relatórios, auditoria, backup e exportação NUNCA devem passar por este bloqueio.
pub fn check_license_module_write_access(
    status: &LicenseStatusInfo,
    module_key: &str,
) -> Result<(), String> {
    if !status.enforcement_active {
        return Ok(());
    }

    if !status.allows_commercial_writes {
        return Err(format!(
            "Operação bloqueada pela política de licença ({}): {}. Consulta histórica, relatórios e backups continuam disponíveis.",
            status.status, status.policy_message
        ));
    }

    let requested = module_key.trim().to_lowercase();
    let aliases: &[&str] = match requested.as_str() {
        "pos" => &["pos", "core", "pdv", "sales", "*"],
        "products" => &["products", "inventory", "core", "pos", "*"],
        "inventory" => &["inventory", "products", "core", "*"],
        "crm" => &["crm", "customers", "*"],
        "purchases" => &["purchases", "suppliers", "inventory", "*"],
        "financial" => &["financial", "finance", "*"],
        "sync" => &["sync", "cloud", "multi_terminal", "*"],
        _ => &["*"],
    };

    let enabled = status.modules_enabled.iter().any(|m| {
        let lower = m.trim().to_lowercase();
        lower == requested || aliases.contains(&lower.as_str())
    });

    if !enabled {
        return Err(format!(
            "Módulo '{}' não habilitado na licença comercial atual (plano '{}'). Contate o suporte para upgrade.",
            module_key,
            status.plan.as_deref().unwrap_or("não identificado")
        ));
    }

    Ok(())
}

pub fn resolve_public_key_hex() -> Option<String> {
    COMPILED_PUBLIC_KEY_HEX
        .map(|s| s.trim().to_string())
        .filter(|s| s.len() == 64 && s.chars().all(|c| c.is_ascii_hexdigit()))
}

pub fn is_commercial_build() -> bool {
    resolve_public_key_hex().is_some()
}

fn is_license_marked_revoked(conn: &Connection) -> bool {
    conn.query_row(
        "SELECT COALESCE(license_revoked, 0) FROM app_security_state WHERE id = 1",
        [],
        |r| r.get::<_, i64>(0),
    )
    .map(|v| v != 0)
    .unwrap_or(false)
}

/// Resolve status atual da licença no runtime Tauri (usado pelo comando e pelos guards de módulos).
pub fn resolve_runtime_license_status(
    db: &DatabaseManager,
    app_handle: &AppHandle,
) -> Result<LicenseStatusInfo, String> {
    let machine_id = get_machine_fingerprint();
    let public_key_hex = resolve_public_key_hex();
    let enforcement_active = public_key_hex.is_some();

    let is_revoked = db
        .conn
        .lock()
        .map(|c| is_license_marked_revoked(&c))
        .unwrap_or(false);

    let app_dir = app_handle
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("./data"));

    let license_path = app_dir.join("license.klic");
    if !license_path.exists() {
        return Ok(LicenseStatusInfo {
            is_valid: false,
            status: "no_license".to_string(),
            policy_mode: "read_only_historical".to_string(),
            allows_commercial_writes: !enforcement_active,
            allows_historical_read_and_export: true,
            grace_days_remaining: Some(0),
            enforcement_active,
            policy_message: if enforcement_active {
                "Nenhuma licença comercial instalada. Importe seu arquivo .klic para habilitar novas operações; consultas históricas e backups continuam liberados.".to_string()
            } else {
                "Ambiente de desenvolvimento sem chave pública comercial embutida.".to_string()
            },
            machine_id,
            client_name: None,
            plan: None,
            max_terminals: None,
            modules_enabled: vec![],
            expires_at: None,
            days_remaining: None,
        });
    }

    let pub_key = match public_key_hex {
        Some(k) => k,
        None => {
            return Ok(LicenseStatusInfo {
                is_valid: false,
                status: "public_key_missing".to_string(),
                policy_mode: "read_only_historical".to_string(),
                allows_commercial_writes: true,
                allows_historical_read_and_export: true,
                grace_days_remaining: None,
                enforcement_active: false,
                policy_message: "Compilação de desenvolvimento sem KONNEXY_LICENSE_PUBLIC_KEY_HEX.".to_string(),
                machine_id,
                client_name: None,
                plan: None,
                max_terminals: None,
                modules_enabled: vec![],
                expires_at: None,
                days_remaining: None,
            });
        }
    };

    let content = fs::read_to_string(&license_path).map_err(|e| e.to_string())?;
    let license: LicenseFile = match serde_json::from_str(&content) {
        Ok(l) => l,
        Err(_) => {
            return Ok(LicenseStatusInfo {
                is_valid: false,
                status: "tampered".to_string(),
                policy_mode: "read_only_historical".to_string(),
                allows_commercial_writes: false,
                allows_historical_read_and_export: true,
                grace_days_remaining: Some(0),
                enforcement_active: true,
                policy_message: "Arquivo de licença (.klic) corrompido ou adulterado. Consulta histórica e backups continuam disponíveis.".to_string(),
                machine_id,
                client_name: None,
                plan: None,
                max_terminals: None,
                modules_enabled: vec![],
                expires_at: None,
                days_remaining: None,
            });
        }
    };

    let today = chrono::Local::now().date_naive();
    evaluate_license_file_with_policy(
        &license,
        &machine_id,
        &pub_key,
        today,
        is_revoked,
        enforcement_active,
    )
}

/// Guard reutilizado pelos comandos IPC mutantes para enforçar licença e módulos contratados no backend Rust.
pub fn require_licensed_module_write(
    db: &DatabaseManager,
    app_handle: &AppHandle,
    module_key: &str,
) -> Result<(), String> {
    let status = resolve_runtime_license_status(db, app_handle)?;
    check_license_module_write_access(&status, module_key)
}

#[tauri::command]
pub fn get_machine_id() -> String {
    get_machine_fingerprint()
}

#[tauri::command]
pub fn get_license_status(
    db: State<'_, DatabaseManager>,
    app_handle: tauri::AppHandle,
) -> Result<LicenseStatusInfo, String> {
    resolve_runtime_license_status(&db, &app_handle)
}

#[tauri::command]
pub fn install_license(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    license_content: String,
) -> Result<LicenseStatusInfo, String> {
    // Permitir instalação durante primeiro acesso (setup_completed = 0) ou por administrador/gerente autenticado
    let setup_completed: bool = db
        .conn
        .lock()
        .ok()
        .and_then(|c| {
            c.query_row(
                "SELECT COALESCE(setup_completed, 0) FROM app_security_state WHERE id = 1",
                [],
                |r| r.get::<_, i64>(0),
            )
            .ok()
        })
        .map(|v| v != 0)
        .unwrap_or(false);

    let actor_id = if setup_completed {
        let user = session.require_permission("settings.manage")?;
        Some(user.id)
    } else {
        session.snapshot().ok().and_then(|s| s.user.map(|u| u.id))
    };

    let public_key_hex = resolve_public_key_hex().ok_or_else(|| {
        "Este executável foi compilado sem a chave pública Ed25519 (KONNEXY_LICENSE_PUBLIC_KEY_HEX). Recompile o instalador com a chave pública comercial.".to_string()
    })?;

    let license: LicenseFile = serde_json::from_str(license_content.trim())
        .map_err(|e| format!("Formato de arquivo de licença (.klic) inválido: {}", e))?;

    let machine_id = get_machine_fingerprint();
    let today = chrono::Local::now().date_naive();
    let evaluated = evaluate_license_file_with_policy(
        &license,
        &machine_id,
        &public_key_hex,
        today,
        false,
        true,
    )?;

    if evaluated.status == "tampered" {
        return Err("Assinatura criptográfica Ed25519 da licença inválida ou corrompida.".to_string());
    }
    if evaluated.status == "invalid_machine" {
        return Err(format!(
            "Esta licença foi emitida para outra instalação ({}). Machine ID deste terminal: {}",
            license.payload.installation_id, machine_id
        ));
    }

    let app_dir = app_handle
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("./data"));

    fs::create_dir_all(&app_dir).map_err(|e| e.to_string())?;
    let license_path = app_dir.join("license.klic");
    let canonical_json = serde_json::to_string_pretty(&license).map_err(|e| e.to_string())?;
    fs::write(&license_path, canonical_json).map_err(|e| e.to_string())?;

    // Limpar eventual marcação local de revogação ao instalar licença nova assinada e registrar auditoria
    if let Ok(conn) = db.conn.lock() {
        let now = chrono::Utc::now().to_rfc3339();
        let _ = conn.execute(
            "UPDATE app_security_state SET license_revoked = 0, last_license_check_at = ?1, updated_at = ?1 WHERE id = 1",
            params![now],
        );

        let audit_id = Uuid::new_v4().to_string();
        let _ = conn.execute(
            "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
             VALUES (?1, ?2, 'INSTALL_LICENSE', 'license', ?3, ?4, ?5, ?6)",
            params![
                audit_id,
                actor_id,
                license.payload.client_id,
                serde_json::json!({
                    "plan": license.payload.plan,
                    "expires_at": license.payload.expires_at,
                    "status": evaluated.status,
                    "policy_mode": evaluated.policy_mode
                })
                .to_string(),
                machine_id,
                now
            ],
        );
    }

    Ok(evaluated)
}
