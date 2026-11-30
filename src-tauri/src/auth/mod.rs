use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserProfile {
    pub id: String,
    pub name: String,
    pub username: String,
    pub role: String,
    pub pin_code: Option<String>,
    pub active: bool,
    pub permissions: Vec<String>,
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

/// Gera hash criptográfico com salt aleatório e múltiplas iterações
pub fn hash_password(password: &str) -> String {
    let iterations = 1000;
    let salt = Uuid::new_v4().to_string().replace("-", "")[..16].to_string();
    let digest = compute_hash(password, &salt, iterations);
    format!("sha256${}${}${}", iterations, salt, digest)
}

/// Verifica se a senha fornecida corresponde ao hash armazenado
pub fn verify_password(password: &str, stored_hash: &str) -> bool {
    let parts: Vec<&str> = stored_hash.split('$').collect();
    if parts.len() != 4 || parts[0] != "sha256" {
        return false;
    }

    let iterations: usize = match parts[1].parse() {
        Ok(i) => i,
        Err(_) => return false,
    };
    let salt = parts[2];
    let expected_digest = parts[3];

    let actual_digest = compute_hash(password, salt, iterations);
    
    // Comparação de igualdade
    actual_digest == expected_digest
}

fn compute_hash(password: &str, salt: &str, iterations: usize) -> String {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_hash_and_verify_password() {
        let password = "minha_senha_super_segura_123";
        let hash = hash_password(password);
        
        assert!(verify_password(password, &hash));
        assert!(!verify_password("senha_incorreta", &hash));
    }

    #[test]
    fn test_initial_admin_seed_hash() {
        let admin_digest = compute_hash("admin123", "konnexy_salt_seed_2026", 1000);
        let expected_seed = format!("sha256$1000$konnexy_salt_seed_2026${}", admin_digest);
        assert!(verify_password("admin123", &expected_seed));
    }
}
