use chrono::NaiveDate;
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use hex;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::PathBuf;
use tauri::State;
use uuid::Uuid;

use crate::db::DatabaseManager;

/// Chave pública Ed25519 (32 bytes = 64 hex chars) injetada EXCLUSIVAMENTE em tempo de compilação.
/// Nenhuma chave privada ou segredo simétrico é incorporado ao binário distribuído.
const COMPILED_PUBLIC_KEY_HEX: Option<&str> = option_env!("KONNEXY_LICENSE_PUBLIC_KEY_HEX");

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

#[derive(Debug, Serialize, Deserialize)]
pub struct LicenseStatusInfo {
    pub is_valid: bool,
    /// "active" | "expired" | "invalid_machine" | "no_license" | "tampered" | "public_key_missing"
    pub status: String,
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

/// Avalia completamente uma licença `.klic` (assinatura Ed25519, vínculo de máquina e validade).
pub fn evaluate_license_file(
    license: &LicenseFile,
    machine_id: &str,
    public_key_hex: &str,
    today: NaiveDate,
) -> Result<LicenseStatusInfo, String> {
    let valid_sig = verify_license_signature_with_key(license, public_key_hex)?;
    if !valid_sig {
        return Ok(LicenseStatusInfo {
            is_valid: false,
            status: "tampered".to_string(),
            machine_id: machine_id.to_string(),
            client_name: Some(license.payload.client_name.clone()),
            plan: Some(license.payload.plan.clone()),
            max_terminals: Some(license.payload.max_terminals),
            modules_enabled: vec![],
            expires_at: Some(license.payload.expires_at.clone()),
            days_remaining: None,
        });
    }

    if license.payload.installation_id != machine_id && license.payload.installation_id != "*" {
        return Ok(LicenseStatusInfo {
            is_valid: false,
            status: "invalid_machine".to_string(),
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
    let is_expired = days_remaining < 0;

    Ok(LicenseStatusInfo {
        is_valid: !is_expired,
        status: if is_expired {
            "expired".to_string()
        } else {
            "active".to_string()
        },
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

fn resolve_public_key_hex() -> Option<String> {
    COMPILED_PUBLIC_KEY_HEX
        .map(|s| s.trim().to_string())
        .filter(|s| s.len() == 64 && s.chars().all(|c| c.is_ascii_hexdigit()))
}

#[tauri::command]
pub fn get_machine_id() -> String {
    get_machine_fingerprint()
}

#[tauri::command]
pub fn get_license_status(
    _db: State<'_, DatabaseManager>,
    app_handle: tauri::AppHandle,
) -> Result<LicenseStatusInfo, String> {
    use tauri::Manager;
    let machine_id = get_machine_fingerprint();

    let app_dir = app_handle
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("./data"));

    let license_path = app_dir.join("license.klic");
    if !license_path.exists() {
        return Ok(LicenseStatusInfo {
            is_valid: false,
            status: "no_license".to_string(),
            machine_id,
            client_name: None,
            plan: None,
            max_terminals: None,
            modules_enabled: vec![],
            expires_at: None,
            days_remaining: None,
        });
    }

    let public_key_hex = match resolve_public_key_hex() {
        Some(k) => k,
        None => {
            return Ok(LicenseStatusInfo {
                is_valid: false,
                status: "public_key_missing".to_string(),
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
    evaluate_license_file(&license, &machine_id, &public_key_hex, today)
}

#[tauri::command]
pub fn install_license(
    db: State<'_, DatabaseManager>,
    app_handle: tauri::AppHandle,
    license_content: String,
) -> Result<LicenseStatusInfo, String> {
    use tauri::Manager;

    let public_key_hex = resolve_public_key_hex().ok_or_else(|| {
        "Este executável foi compilado sem a chave pública Ed25519 (KONNEXY_LICENSE_PUBLIC_KEY_HEX). Recompile o instalador com a chave pública comercial.".to_string()
    })?;

    let license: LicenseFile = serde_json::from_str(license_content.trim())
        .map_err(|e| format!("Formato de arquivo de licença (.klic) inválido: {}", e))?;

    let machine_id = get_machine_fingerprint();
    let today = chrono::Local::now().date_naive();
    let evaluated = evaluate_license_file(&license, &machine_id, &public_key_hex, today)?;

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

    // Registrar auditoria local
    if let Ok(conn) = db.conn.lock() {
        let audit_id = Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();
        let _ = conn.execute(
            "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
             VALUES (?1, NULL, 'INSTALL_LICENSE', 'license', ?2, ?3, ?4, ?5)",
            params![
                audit_id,
                license.payload.client_id,
                format!(
                    "{{\"plan\":\"{}\",\"expires_at\":\"{}\",\"status\":\"{}\"}}",
                    license.payload.plan, license.payload.expires_at, evaluated.status
                ),
                machine_id,
                now
            ],
        );
    }

    Ok(evaluated)
}
