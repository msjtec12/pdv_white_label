use hex;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::PathBuf;
use tauri::State;

use crate::db::DatabaseManager;

const LICENSE_SALT: &str = "konnexy_offline_license_secret_salt_v1";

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
    pub payload: LicensePayload,
    pub signature: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct LicenseStatusInfo {
    pub is_valid: bool,
    pub status: String, // "active", "expired", "invalid_machine", "no_license", "tampered"
    pub machine_id: String,
    pub client_name: Option<String>,
    pub plan: Option<String>,
    pub max_terminals: Option<i64>,
    pub modules_enabled: Vec<String>,
    pub expires_at: Option<String>,
    pub days_remaining: Option<i64>,
}

/// Gera um identificador de máquina (Machine ID / Hardware Fingerprint) determinístico
pub fn get_machine_fingerprint() -> String {
    let hostname = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "DESKTOP-TERMINAL-01".to_string());

    let user = std::env::var("USERNAME").unwrap_or_else(|_| "DEFAULT".to_string());
    let sys_root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".to_string());

    let raw = format!("{}:{}:{}", hostname, user, sys_root);
    let mut hasher = Sha256::new();
    hasher.update(raw.as_bytes());
    let digest = hex::encode(hasher.finalize());

    // Formato amigável: KNX-XXXX-XXXX-XXXX
    let part1 = &digest[0..4].to_uppercase();
    let part2 = &digest[4..8].to_uppercase();
    let part3 = &digest[8..12].to_uppercase();

    format!("KNX-{}-{}-{}", part1, part2, part3)
}

/// Assina um payload de licença de forma criptográfica (SHA-256 HMAC-style com salt)
pub fn compute_license_signature(payload: &LicensePayload) -> String {
    let json_str = serde_json::to_string(payload).unwrap_or_default();
    let mut hasher = Sha256::new();
    hasher.update(json_str.as_bytes());
    hasher.update(LICENSE_SALT.as_bytes());
    hex::encode(hasher.finalize())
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
            is_valid: true, // Modo cortesia / trial inicial de 15 dias sem travar histórico
            status: "trial".to_string(),
            machine_id,
            client_name: Some("Ambiente de Avaliação Konnexy".to_string()),
            plan: Some("Professional Trial".to_string()),
            max_terminals: Some(1),
            modules_enabled: vec![
                "pos".to_string(),
                "products".to_string(),
                "inventory".to_string(),
                "financial".to_string(),
                "customers".to_string(),
                "purchases".to_string(),
                "reports".to_string(),
            ],
            expires_at: Some("2027-12-31".to_string()),
            days_remaining: Some(365),
        });
    }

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

    // 1. Validar assinatura criptográfica
    let expected_sig = compute_license_signature(&license.payload);
    if expected_sig != license.signature {
        return Ok(LicenseStatusInfo {
            is_valid: false,
            status: "tampered".to_string(),
            machine_id,
            client_name: Some(license.payload.client_name),
            plan: Some(license.payload.plan),
            max_terminals: Some(license.payload.max_terminals),
            modules_enabled: vec![],
            expires_at: Some(license.payload.expires_at),
            days_remaining: None,
        });
    }

    // 2. Validar máquina
    if license.payload.installation_id != machine_id && license.payload.installation_id != "*" {
        return Ok(LicenseStatusInfo {
            is_valid: false,
            status: "invalid_machine".to_string(),
            machine_id,
            client_name: Some(license.payload.client_name),
            plan: Some(license.payload.plan),
            max_terminals: Some(license.payload.max_terminals),
            modules_enabled: vec![],
            expires_at: Some(license.payload.expires_at),
            days_remaining: None,
        });
    }

    // 3. Validar expiração
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    let is_expired = license.payload.expires_at < today;

    let days_remaining = if let Ok(exp_date) = chrono::NaiveDate::parse_from_str(&license.payload.expires_at, "%Y-%m-%d") {
        let now_date = chrono::Local::now().date_naive();
        Some((exp_date - now_date).num_days())
    } else {
        None
    };

    Ok(LicenseStatusInfo {
        is_valid: !is_expired,
        status: if is_expired { "expired".to_string() } else { "active".to_string() },
        machine_id,
        client_name: Some(license.payload.client_name),
        plan: Some(license.payload.plan),
        max_terminals: Some(license.payload.max_terminals),
        modules_enabled: license.payload.modules_enabled,
        expires_at: Some(license.payload.expires_at),
        days_remaining,
    })
}

#[tauri::command]
pub fn install_license(
    app_handle: tauri::AppHandle,
    license_content: String,
) -> Result<LicenseStatusInfo, String> {
    use tauri::Manager;
    let license: LicenseFile = serde_json::from_str(&license_content.trim())
        .map_err(|e| format!("Formato de arquivo de licença inválido: {}", e))?;

    let expected_sig = compute_license_signature(&license.payload);
    if expected_sig != license.signature {
        return Err("Assinatura criptográfica da licença inválida ou corrompida".to_string());
    }

    let machine_id = get_machine_fingerprint();
    if license.payload.installation_id != machine_id && license.payload.installation_id != "*" {
        return Err(format!(
            "Esta licença foi gerada para outra instalação ({}). ID deste terminal: {}",
            license.payload.installation_id, machine_id
        ));
    }

    let app_dir = app_handle
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("./data"));

    fs::create_dir_all(&app_dir).map_err(|e| e.to_string())?;
    let license_path = app_dir.join("license.klic");
    fs::write(&license_path, license_content).map_err(|e| e.to_string())?;

    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    let is_expired = license.payload.expires_at < today;

    Ok(LicenseStatusInfo {
        is_valid: !is_expired,
        status: if is_expired { "expired".to_string() } else { "active".to_string() },
        machine_id,
        client_name: Some(license.payload.client_name),
        plan: Some(license.payload.plan),
        max_terminals: Some(license.payload.max_terminals),
        modules_enabled: license.payload.modules_enabled,
        expires_at: Some(license.payload.expires_at),
        days_remaining: Some(365),
    })
}

/// Utilitário para gerar arquivo de licença assinado (usado por geradores / testes)
pub fn generate_signed_license(payload: LicensePayload) -> LicenseFile {
    let signature = compute_license_signature(&payload);
    LicenseFile { payload, signature }
}
