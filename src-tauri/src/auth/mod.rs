pub mod session;

use argon2::{
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use rand_core::OsRng;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// Hash legado do seed inicial (`admin` / `admin123`) das migrations 2 e 5.
/// Usado exclusivamente para detectar instalações comerciais ainda com credencial padrão
/// e exigir a execução do Assistente de Primeiro Acesso.
pub const LEGACY_DEFAULT_ADMIN_HASH: &str =
    "sha256$1000$konnexy_salt_seed_2026$fa14d33145705179267e0a7157d06d7632062db7419c157860121ab78fee74df";

const FORBIDDEN_DEFAULT_PASSWORDS: &[&str] = &[
    "admin",
    "admin123",
    "admin1234",
    "123456",
    "12345678",
    "123456789",
    "password",
    "password123",
    "qwerty",
    "qwerty123",
    "konnexy",
    "konnexy123",
    "pdv12345",
];

const FORBIDDEN_DEFAULT_PINS: &[&str] = &["0000", "1111", "1234", "4321", "9999"];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserProfile {
    pub id: String,
    pub name: String,
    pub username: String,
    pub role: String,
    pub pin_code: Option<String>,
    pub active: bool,
    #[serde(default)]
    pub must_change_password: bool,
    pub permissions: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SetupStatus {
    pub setup_completed: bool,
    pub requires_initial_setup: bool,
    pub default_admin_blocked: bool,
    pub has_company_settings: bool,
    pub commercial_mode: bool,
}

#[derive(Debug, Deserialize)]
pub struct InitialSetupPayload {
    pub admin_name: String,
    pub admin_username: String,
    pub admin_password: String,
    pub admin_pin: String,
    pub app_name: Option<String>,
    pub company_name: String,
    pub trade_name: Option<String>,
    pub cnpj: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ChangePasswordPayload {
    pub current_password: String,
    pub new_password: String,
    pub new_pin: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct LoginPayload {
    pub username: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateUserPayload {
    pub name: String,
    pub username: String,
    pub password: String,
    pub role: String,
    pub pin_code: Option<String>,
    pub permissions: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateUserPayload {
    pub id: String,
    pub name: String,
    pub role: String,
    pub pin_code: Option<String>,
    pub password: Option<String>,
    pub active: bool,
    pub permissions: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub struct VerifyPinPayload {
    pub pin_code: String,
    pub required_permission: Option<String>,
}

/// Valida política de senha forte para instalações comerciais (impede senhas padrão/fracas).
pub fn validate_strong_password(password: &str) -> Result<(), String> {
    let trimmed = password.trim();
    if trimmed.len() < 8 {
        return Err("A senha deve conter no mínimo 8 caracteres.".to_string());
    }
    if trimmed.len() > 128 {
        return Err("A senha excede o limite máximo de 128 caracteres.".to_string());
    }
    let lower = trimmed.to_lowercase();
    if FORBIDDEN_DEFAULT_PASSWORDS.contains(&lower.as_str()) {
        return Err(
            "Senha padrão ou trivial não permitida em instalações comerciais. Escolha uma senha exclusiva."
                .to_string(),
        );
    }
    let has_letter = trimmed.chars().any(|c| c.is_alphabetic());
    let has_digit = trimmed.chars().any(|c| c.is_ascii_digit());
    if !has_letter || !has_digit {
        return Err("A senha deve combinar letras e números.".to_string());
    }
    Ok(())
}

/// Valida PIN operacional (4 a 8 dígitos numéricos, bloqueando sequências triviais no setup inicial).
pub fn validate_pin_code(pin: &str, strict_commercial: bool) -> Result<String, String> {
    let trimmed = pin.trim();
    if trimmed.len() < 4 || trimmed.len() > 8 || !trimmed.chars().all(|c| c.is_ascii_digit()) {
        return Err("O PIN deve conter entre 4 e 8 dígitos numéricos.".to_string());
    }
    if strict_commercial && FORBIDDEN_DEFAULT_PINS.contains(&trimmed) {
        return Err(
            "PIN padrão/trivial (ex: 1234, 0000) não é permitido na configuração inicial. Defina um PIN exclusivo."
                .to_string(),
        );
    }
    Ok(trimmed.to_string())
}

/// Verifica se o hash armazenado ainda corresponde ao seed padrão antigo (`admin123`).
pub fn is_legacy_default_admin_hash(stored_hash: &str) -> bool {
    constant_time_eq(stored_hash.as_bytes(), LEGACY_DEFAULT_ADMIN_HASH.as_bytes())
}

/// Indica se o hash armazenado precisa de migração transparente para Argon2id.
pub fn needs_rehash(stored_hash: &str) -> bool {
    !stored_hash.starts_with("$argon2id$")
}

/// Gera hash criptográfico forte utilizando Argon2id com salt aleatório individual (OsRng).
pub fn hash_password(password: &str) -> String {
    let salt = SaltString::generate(&mut OsRng);
    let argon2 = Argon2::default();
    argon2
        .hash_password(password.as_bytes(), &salt)
        .expect("Falha interna ao calcular hash Argon2id")
        .to_string()
}

/// Verifica senha contra Argon2id (atual) ou SHA-256 iterado legado (para migração transparente).
pub fn verify_password(password: &str, stored_hash: &str) -> bool {
    if stored_hash.starts_with("$argon2") {
        let parsed = match PasswordHash::new(stored_hash) {
            Ok(p) => p,
            Err(_) => return false,
        };
        return Argon2::default()
            .verify_password(password.as_bytes(), &parsed)
            .is_ok();
    }

    // Compatibilidade de leitura para migração transparente de hashes legados sha256$<iter>$<salt>$<digest>
    verify_legacy_sha256(password, stored_hash)
}

/// Gera hash legado SHA-256 apenas para testes de migração transparente.
pub fn hash_legacy_sha256_for_test(password: &str, salt: &str, iterations: usize) -> String {
    let digest = compute_legacy_sha256(password, salt, iterations);
    format!("sha256${}${}${}", iterations, salt, digest)
}

fn verify_legacy_sha256(password: &str, stored_hash: &str) -> bool {
    let parts: Vec<&str> = stored_hash.split('$').collect();
    if parts.len() != 4 || parts[0] != "sha256" {
        return false;
    }

    let iterations: usize = match parts[1].parse() {
        Ok(i) if i > 0 && i <= 100_000 => i,
        _ => return false,
    };
    let salt = parts[2];
    let expected_digest = parts[3];

    let actual_digest = compute_legacy_sha256(password, salt, iterations);
    constant_time_eq(actual_digest.as_bytes(), expected_digest.as_bytes())
}

fn compute_legacy_sha256(password: &str, salt: &str, iterations: usize) -> String {
    let mut hasher = Sha256::new();
    hasher.update(salt.as_bytes());
    hasher.update(password.as_bytes());
    let mut current = hasher.finalize();

    for _ in 1..iterations {
        let mut h = Sha256::new();
        h.update(&current);
        current = h.finalize();
    }

    hex::encode(current)
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_argon2id_hash_uses_unique_random_salts_and_verifies() {
        let password = "MinhaSenhaComercial2026!";
        let hash1 = hash_password(password);
        let hash2 = hash_password(password);

        assert!(hash1.starts_with("$argon2id$"), "Hash deve usar Argon2id");
        assert!(hash2.starts_with("$argon2id$"));
        assert_ne!(hash1, hash2, "Cada hash deve possuir salt aleatório individual");
        assert!(!needs_rehash(&hash1));

        assert!(verify_password(password, &hash1));
        assert!(verify_password(password, &hash2));
        assert!(!verify_password("SenhaIncorreta99", &hash1));
    }

    #[test]
    fn test_legacy_sha256_verification_and_rehash_flag() {
        let legacy = hash_legacy_sha256_for_test("admin123", "konnexy_salt_seed_2026", 1000);
        assert_eq!(legacy, LEGACY_DEFAULT_ADMIN_HASH);
        assert!(verify_password("admin123", &legacy));
        assert!(!verify_password("wrong", &legacy));
        assert!(needs_rehash(&legacy));
        assert!(is_legacy_default_admin_hash(&legacy));
    }

    #[test]
    fn test_password_and_pin_strength_policy() {
        assert!(validate_strong_password("admin123").is_err());
        assert!(validate_strong_password("12345678").is_err());
        assert!(validate_strong_password("abc123").is_err());
        assert!(validate_strong_password("apenasletras").is_err());
        assert!(validate_strong_password("Konnexy#2026").is_ok());

        assert!(validate_pin_code("1234", true).is_err());
        assert!(validate_pin_code("0000", true).is_err());
        assert!(validate_pin_code("12a4", true).is_err());
        assert!(validate_pin_code("8472", true).is_ok());
    }
}
