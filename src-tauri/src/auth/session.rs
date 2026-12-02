use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;

use super::UserProfile;

const MAX_FAILED_LOGIN_ATTEMPTS: u32 = 5;
const LOCKOUT_SECONDS: i64 = 30;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionSnapshot {
    pub user: Option<UserProfile>,
    pub locked: bool,
}

#[derive(Debug, Default)]
struct SessionInner {
    active_user: Option<UserProfile>,
    locked: bool,
    failed_attempts: HashMap<String, (u32, Option<DateTime<Utc>>)>,
}

/// Gerenciador autoritativo de sessão autenticada no backend Rust.
/// Todos os comandos IPC protegidos validam sessão, bloqueio de terminal e RBAC aqui.
#[derive(Debug, Default)]
pub struct SessionManager {
    inner: Mutex<SessionInner>,
}

impl SessionManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_authenticated(&self, user: UserProfile) -> Result<(), String> {
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        guard.failed_attempts.remove(&user.username.to_lowercase());
        guard.active_user = Some(user);
        guard.locked = false;
        Ok(())
    }

    pub fn clear_session(&self) -> Result<(), String> {
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        guard.active_user = None;
        guard.locked = false;
        Ok(())
    }

    pub fn set_locked(&self, locked: bool) -> Result<(), String> {
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        if guard.active_user.is_none() && locked {
            return Err("Nenhuma sessão ativa para bloquear.".to_string());
        }
        guard.locked = locked;
        Ok(())
    }

    pub fn snapshot(&self) -> Result<SessionSnapshot, String> {
        let guard = self.inner.lock().map_err(|e| e.to_string())?;
        Ok(SessionSnapshot {
            user: guard.active_user.clone(),
            locked: guard.locked,
        })
    }

    pub fn check_login_throttle(&self, username: &str) -> Result<(), String> {
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        let key = username.trim().to_lowercase();
        if let Some((attempts, locked_until)) = guard.failed_attempts.get(&key).cloned() {
            if let Some(until) = locked_until {
                let now = Utc::now();
                if now < until {
                    let remaining = (until - now).num_seconds().max(1);
                    return Err(format!(
                        "Muitas tentativas de acesso inválidas ({}). Aguarde {}s antes de tentar novamente.",
                        attempts, remaining
                    ));
                } else {
                    guard.failed_attempts.remove(&key);
                }
            }
        }
        Ok(())
    }

    pub fn record_failed_login(&self, username: &str) {
        if let Ok(mut guard) = self.inner.lock() {
            let key = username.trim().to_lowercase();
            let entry = guard.failed_attempts.entry(key).or_insert((0, None));
            entry.0 += 1;
            if entry.0 >= MAX_FAILED_LOGIN_ATTEMPTS {
                entry.1 = Some(Utc::now() + Duration::seconds(LOCKOUT_SECONDS));
            }
        }
    }

    pub fn clear_failed_logins(&self, username: &str) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.failed_attempts.remove(&username.trim().to_lowercase());
        }
    }

    /// Exige usuário autenticado e terminal desbloqueado.
    pub fn require_authenticated(&self) -> Result<UserProfile, String> {
        let guard = self.inner.lock().map_err(|e| e.to_string())?;
        let user = guard
            .active_user
            .clone()
            .ok_or_else(|| "Sessão não autenticada. Faça login para continuar.".to_string())?;

        if guard.locked {
            return Err("Terminal bloqueado. Desbloqueie com seu PIN antes de executar operações.".to_string());
        }

        if !user.active {
            return Err("Usuário desativado.".to_string());
        }

        Ok(user)
    }

    /// Exige usuário autenticado com permissão específica (ou role admin).
    pub fn require_permission(&self, permission_key: &str) -> Result<UserProfile, String> {
        let user = self.require_authenticated()?;
        if user.role == "admin" || user.permissions.iter().any(|p| p == permission_key) {
            return Ok(user);
        }
        Err(format!(
            "Acesso negado: operador '{}' não possui a permissão '{}'.",
            user.username, permission_key
        ))
    }

    /// Exige usuário autenticado cujo perfil pertença a um dos papéis permitidos.
    pub fn require_any_role(&self, allowed_roles: &[&str]) -> Result<UserProfile, String> {
        let user = self.require_authenticated()?;
        if allowed_roles.iter().any(|r| *r == user.role) {
            return Ok(user);
        }
        Err(format!(
            "Acesso negado: perfil '{}' não tem autorização para esta operação.",
            user.role
        ))
    }

    /// Impede falsificação de identificador de operador (`cashier_id` / `user_id`) vindo do frontend.
    /// Apenas o próprio operador logado ou um admin/manager pode operar em nome de outro ID.
    pub fn require_actor_matches_or_manager(&self, claimed_user_id: &str) -> Result<UserProfile, String> {
        let user = self.require_authenticated()?;
        if user.id == claimed_user_id || user.role == "admin" || user.role == "manager" {
            return Ok(user);
        }
        Err(format!(
            "Violação de integridade de identidade: sessão ativa '{}' não pode operar como '{}'.",
            user.id, claimed_user_id
        ))
    }
}
