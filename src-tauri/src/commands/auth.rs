use rusqlite::{params, Connection};
use tauri::State;
use uuid::Uuid;

use crate::auth::session::{SessionManager, SessionSnapshot};
use crate::auth::{
    hash_password, is_legacy_default_admin_hash, needs_rehash, validate_pin_code,
    validate_strong_password, verify_password, ChangePasswordPayload, CreateUserPayload,
    InitialSetupPayload, LoginPayload, SetupStatus, UpdateUserPayload, UserProfile,
    VerifyPinPayload,
};
use crate::commands::license::is_commercial_build;
use crate::db::DatabaseManager;

const VALID_ROLES: &[&str] = &["admin", "manager", "cashier", "operator"];

fn load_user_permissions(conn: &Connection, user_id: &str) -> Result<Vec<String>, String> {
    let mut perm_stmt = conn
        .prepare("SELECT permission_key FROM permissions WHERE user_id = ?1 AND granted = 1")
        .map_err(|e| e.to_string())?;

    let permissions: Vec<String> = perm_stmt
        .query_map(params![user_id], |row| row.get(0))
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .collect();

    Ok(permissions)
}

/// Retorna estado do Assistente de Primeiro Acesso e bloqueio de credenciais padrão.
pub fn get_setup_status_in_conn(conn: &Connection) -> Result<SetupStatus, String> {
    let (setup_completed_i, default_admin_blocked_i): (i64, i64) = conn
        .query_row(
            "SELECT COALESCE(setup_completed, 0), COALESCE(default_admin_blocked, 1)
             FROM app_security_state WHERE id = 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap_or((0, 1));

    let still_default_admin: bool = conn
        .query_row(
            "SELECT password_hash FROM users WHERE id = 'usr-admin-01' AND deleted_at IS NULL",
            [],
            |r| r.get::<_, String>(0),
        )
        .map(|h| is_legacy_default_admin_hash(&h))
        .unwrap_or(false);

    let has_company_settings: bool = conn
        .query_row("SELECT COUNT(*) FROM company_settings", [], |r| r.get::<_, i64>(0))
        .unwrap_or(0)
        > 0;

    let setup_completed = setup_completed_i != 0 && !still_default_admin;

    Ok(SetupStatus {
        setup_completed,
        requires_initial_setup: !setup_completed,
        default_admin_blocked: default_admin_blocked_i != 0,
        has_company_settings,
        commercial_mode: is_commercial_build(),
    })
}

/// Executa o Assistente de Primeiro Acesso: define senha Argon2id exclusiva do administrador,
/// PIN exclusivo e dados comerciais iniciais, bloqueando permanentemente credenciais padrão.
pub fn complete_initial_setup_in_conn(
    conn: &mut Connection,
    payload: InitialSetupPayload,
) -> Result<UserProfile, String> {
    let status = get_setup_status_in_conn(conn)?;
    if status.setup_completed {
        return Err("A configuração inicial de segurança já foi concluída neste terminal.".to_string());
    }

    let admin_name = payload.admin_name.trim().to_string();
    let admin_username = payload.admin_username.trim().to_lowercase();
    let company_name = payload.company_name.trim().to_string();

    if admin_name.len() < 2 {
        return Err("Informe o nome completo do administrador (mínimo 2 caracteres).".to_string());
    }
    if admin_username.len() < 3
        || !admin_username
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.' || c == '-')
    {
        return Err("Nome de usuário inválido (mínimo 3 caracteres alfanuméricos).".to_string());
    }
    if company_name.len() < 2 {
        return Err("Informe o nome da empresa para concluir a implantação.".to_string());
    }

    validate_strong_password(&payload.admin_password)?;
    let clean_pin = validate_pin_code(&payload.admin_pin, true)?;

    let hashed_password = hash_password(&payload.admin_password);
    let now = chrono::Utc::now().to_rfc3339();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    // Atualizar o usuário administrador principal com Argon2id + salt aleatório individual
    let updated_rows = tx
        .execute(
            "UPDATE users
             SET name = ?1, username = ?2, password_hash = ?3, pin_code = ?4,
                 active = 1, must_change_password = 0, updated_at = ?5
             WHERE id = 'usr-admin-01'",
            params![admin_name, admin_username, hashed_password, clean_pin, now],
        )
        .map_err(|e| format!("Erro ao atualizar conta administrativa: {}", e))?;

    if updated_rows == 0 {
        tx.execute(
            "INSERT INTO users (id, name, username, password_hash, role, pin_code, active, must_change_password, created_at, updated_at)
             VALUES ('usr-admin-01', ?1, ?2, ?3, 'admin', ?4, 1, 0, ?5, ?5)",
            params![admin_name, admin_username, hashed_password, clean_pin, now],
        )
        .map_err(|e| format!("Erro ao criar conta administrativa: {}", e))?;
    }

    // Salvar ou atualizar dados iniciais da empresa
    let app_name = payload
        .app_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Konnexy PDV Core")
        .to_string();

    let company_count: i64 = tx
        .query_row("SELECT COUNT(*) FROM company_settings", [], |r| r.get(0))
        .unwrap_or(0);

    if company_count == 0 {
        tx.execute(
            "INSERT INTO company_settings (
                id, app_name, company_name, trade_name, cnpj, phone, email,
                primary_color, accent_color, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, '#0284c7', '#0ea5e9', ?8, ?8)",
            params![
                Uuid::new_v4().to_string(),
                app_name,
                company_name,
                payload.trade_name.as_deref().map(str::trim).filter(|s| !s.is_empty()),
                payload.cnpj.as_deref().map(str::trim).filter(|s| !s.is_empty()),
                payload.phone.as_deref().map(str::trim).filter(|s| !s.is_empty()),
                payload.email.as_deref().map(str::trim).filter(|s| !s.is_empty()),
                now
            ],
        )
        .map_err(|e| e.to_string())?;
    } else {
        tx.execute(
            "UPDATE company_settings
             SET app_name = ?1, company_name = ?2, trade_name = COALESCE(?3, trade_name),
                 cnpj = COALESCE(?4, cnpj), phone = COALESCE(?5, phone), email = COALESCE(?6, email),
                 updated_at = ?7",
            params![
                app_name,
                company_name,
                payload.trade_name.as_deref().map(str::trim).filter(|s| !s.is_empty()),
                payload.cnpj.as_deref().map(str::trim).filter(|s| !s.is_empty()),
                payload.phone.as_deref().map(str::trim).filter(|s| !s.is_empty()),
                payload.email.as_deref().map(str::trim).filter(|s| !s.is_empty()),
                now
            ],
        )
        .map_err(|e| e.to_string())?;
    }

    // Marcar setup concluído
    tx.execute(
        "INSERT INTO app_security_state (id, setup_completed, default_admin_blocked, license_revoked, updated_at)
         VALUES (1, 1, 1, 0, ?1)
         ON CONFLICT(id) DO UPDATE SET
           setup_completed = 1,
           default_admin_blocked = 1,
           updated_at = excluded.updated_at",
        params![now],
    )
    .map_err(|e| e.to_string())?;

    // Auditoria obrigatória
    tx.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, 'usr-admin-01', 'INITIAL_SETUP_COMPLETED', 'app_security_state', '1', ?2, 'local', ?3)",
        params![
            Uuid::new_v4().to_string(),
            serde_json::json!({
                "admin_username": admin_username,
                "company_name": company_name,
                "hash_algorithm": "Argon2id"
            })
            .to_string(),
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    let permissions = load_user_permissions(&tx, "usr-admin-01")?;
    tx.commit().map_err(|e| e.to_string())?;

    Ok(UserProfile {
        id: "usr-admin-01".to_string(),
        name: admin_name,
        username: admin_username,
        role: "admin".to_string(),
        pin_code: Some(clean_pin),
        active: true,
        must_change_password: false,
        permissions,
    })
}

/// Núcleo de autenticação com:
/// 1) Bloqueio de credenciais padrão (`admin` / `admin123`) antes do Assistente de Primeiro Acesso;
/// 2) Verificação Argon2id + suporte transparente a hashes legados SHA-256;
/// 3) Migração automática e atômica de hash legado para Argon2id no primeiro login válido.
pub fn login_in_conn(
    conn: &mut Connection,
    credentials: &LoginPayload,
) -> Result<UserProfile, String> {
    let setup_status = get_setup_status_in_conn(conn)?;
    if setup_status.requires_initial_setup && setup_status.default_admin_blocked {
        return Err(
            "Configuração inicial pendente: credenciais administrativas padrão estão bloqueadas. Conclua o Assistente de Primeiro Acesso para definir sua senha exclusiva."
                .to_string(),
        );
    }

    let clean_username = credentials.username.trim();
    if clean_username.is_empty() || credentials.password.is_empty() {
        return Err("Informe usuário e senha.".to_string());
    }

    let user_row = conn
        .query_row(
            "SELECT id, name, username, password_hash, role, pin_code, active, COALESCE(must_change_password, 0)
             FROM users
             WHERE username = ?1 AND deleted_at IS NULL",
            params![clean_username],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, Option<String>>(5)?,
                    row.get::<_, i64>(6)?,
                    row.get::<_, i64>(7)? != 0,
                ))
            },
        )
        .map_err(|_| "Usuário ou senha inválidos".to_string())?;

    let (id, name, username, password_hash, role, pin_code, active, must_change_password) = user_row;

    if active != 1 {
        return Err("Usuário desativado. Contate o administrador.".to_string());
    }

    if is_legacy_default_admin_hash(&password_hash) && setup_status.default_admin_blocked {
        return Err(
            "Acesso bloqueado com credencial padrão comercial. Execute o Assistente de Primeiro Acesso para cadastrar uma senha exclusiva."
                .to_string(),
        );
    }

    if !verify_password(&credentials.password, &password_hash) {
        return Err("Usuário ou senha inválidos".to_string());
    }

    let now = chrono::Utc::now().to_rfc3339();

    // Migração transparente de hash legado (SHA-256) para Argon2id com salt aleatório individual
    if needs_rehash(&password_hash) {
        let upgraded_hash = hash_password(&credentials.password);
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        tx.execute(
            "UPDATE users SET password_hash = ?1, updated_at = ?2 WHERE id = ?3",
            params![upgraded_hash, now, id],
        )
        .map_err(|e| format!("Falha ao migrar hash de senha para Argon2id: {}", e))?;

        let _ = tx.execute(
            "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
             VALUES (?1, ?2, 'PASSWORD_UPGRADED_ARGON2ID', 'users', ?3, ?4, 'local', ?5)",
            params![
                Uuid::new_v4().to_string(),
                id,
                id,
                serde_json::json!({ "username": username, "from": "sha256", "to": "argon2id" }).to_string(),
                now
            ],
        );
        tx.commit().map_err(|e| e.to_string())?;
    }

    let permissions = load_user_permissions(conn, &id)?;

    // Registrar no log de auditoria
    let audit_id = Uuid::new_v4().to_string();
    let _ = conn.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'USER_LOGIN', 'users', ?3, ?4, 'local', ?5)",
        params![
            audit_id,
            id,
            id,
            serde_json::json!({ "username": username }).to_string(),
            now
        ],
    );

    Ok(UserProfile {
        id,
        name,
        username,
        role,
        pin_code,
        active: true,
        must_change_password,
        permissions,
    })
}

pub fn change_own_password_in_conn(
    conn: &mut Connection,
    user_id: &str,
    payload: &ChangePasswordPayload,
) -> Result<bool, String> {
    let current_hash: String = conn
        .query_row(
            "SELECT password_hash FROM users WHERE id = ?1 AND active = 1 AND deleted_at IS NULL",
            params![user_id],
            |r| r.get(0),
        )
        .map_err(|_| "Usuário não encontrado ou inativo.".to_string())?;

    if !verify_password(&payload.current_password, &current_hash) {
        return Err("Senha atual incorreta.".to_string());
    }

    validate_strong_password(&payload.new_password)?;
    let new_hash = hash_password(&payload.new_password);
    let clean_pin = match &payload.new_pin {
        Some(p) if !p.trim().is_empty() => Some(validate_pin_code(p, false)?),
        _ => None,
    };

    let now = chrono::Utc::now().to_rfc3339();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    if let Some(ref pin) = clean_pin {
        tx.execute(
            "UPDATE users SET password_hash = ?1, pin_code = ?2, must_change_password = 0, updated_at = ?3 WHERE id = ?4",
            params![new_hash, pin, now, user_id],
        )
        .map_err(|e| e.to_string())?;
    } else {
        tx.execute(
            "UPDATE users SET password_hash = ?1, must_change_password = 0, updated_at = ?2 WHERE id = ?3",
            params![new_hash, now, user_id],
        )
        .map_err(|e| e.to_string())?;
    }

    let _ = tx.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'CHANGE_OWN_PASSWORD', 'users', ?3, '{\"algorithm\":\"argon2id\"}', 'local', ?4)",
        params![Uuid::new_v4().to_string(), user_id, user_id, now],
    );

    tx.commit().map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
pub fn get_setup_status(db: State<'_, DatabaseManager>) -> Result<SetupStatus, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    get_setup_status_in_conn(&conn)
}

#[tauri::command]
pub fn complete_initial_setup(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    payload: InitialSetupPayload,
) -> Result<UserProfile, String> {
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    let user = complete_initial_setup_in_conn(&mut conn, payload)?;
    session.set_authenticated(user.clone())?;
    Ok(user)
}

#[tauri::command]
pub fn get_active_session(session: State<'_, SessionManager>) -> Result<SessionSnapshot, String> {
    session.snapshot()
}

#[tauri::command]
pub fn logout_session(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
) -> Result<bool, String> {
    if let Ok(snap) = session.snapshot() {
        if let Some(u) = snap.user {
            if let Ok(conn) = db.conn.lock() {
                let _ = conn.execute(
                    "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
                     VALUES (?1, ?2, 'USER_LOGOUT', 'users', ?3, ?4, 'local', ?5)",
                    params![
                        Uuid::new_v4().to_string(),
                        u.id,
                        u.id,
                        serde_json::json!({ "username": u.username }).to_string(),
                        chrono::Utc::now().to_rfc3339()
                    ],
                );
            }
        }
    }
    session.clear_session()?;
    Ok(true)
}

#[tauri::command]
pub fn lock_session(session: State<'_, SessionManager>) -> Result<bool, String> {
    session.set_locked(true)?;
    Ok(true)
}

#[tauri::command]
pub fn unlock_session_with_pin(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    pin_code: String,
) -> Result<UserProfile, String> {
    let snap = session.snapshot()?;
    let active_user = snap
        .user
        .ok_or_else(|| "Nenhuma sessão ativa para desbloquear.".to_string())?;

    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    let (id, name, username, role, pin_opt, must_change): (
        String,
        String,
        String,
        String,
        Option<String>,
        bool,
    ) = conn
        .query_row(
            "SELECT id, name, username, role, pin_code, COALESCE(must_change_password, 0)
             FROM users
             WHERE pin_code = ?1 AND active = 1 AND deleted_at IS NULL",
            params![pin_code.trim()],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get::<_, i64>(5)? != 0,
                ))
            },
        )
        .map_err(|_| "PIN inválido ou usuário inativo".to_string())?;

    if id != active_user.id && role != "admin" && role != "manager" {
        return Err("PIN não autorizado para desbloquear este terminal.".to_string());
    }

    let permissions = load_user_permissions(&conn, &id)?;
    session.set_locked(false)?;

    Ok(UserProfile {
        id,
        name,
        username,
        role,
        pin_code: pin_opt,
        active: true,
        must_change_password: must_change,
        permissions,
    })
}

#[tauri::command]
pub fn change_own_password(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    payload: ChangePasswordPayload,
) -> Result<bool, String> {
    let actor = session.require_authenticated()?;
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    change_own_password_in_conn(&mut conn, &actor.id, &payload)
}

#[tauri::command]
pub fn login(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    credentials: LoginPayload,
) -> Result<UserProfile, String> {
    session.check_login_throttle(&credentials.username)?;
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;

    match login_in_conn(&mut conn, &credentials) {
        Ok(user) => {
            session.clear_failed_logins(&credentials.username);
            session.set_authenticated(user.clone())?;
            Ok(user)
        }
        Err(err) => {
            session.record_failed_login(&credentials.username);
            Err(err)
        }
    }
}

#[tauri::command]
pub fn verify_pin(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    payload: VerifyPinPayload,
) -> Result<UserProfile, String> {
    // Exige pelo menos uma sessão iniciada no terminal (mesmo se bloqueada, para compatibilidade)
    let snap = session.snapshot()?;
    if snap.user.is_none() {
        return Err("Sessão não autenticada.".to_string());
    }

    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare(
            "SELECT id, name, username, role, pin_code, active, COALESCE(must_change_password, 0)
             FROM users
             WHERE pin_code = ?1 AND active = 1 AND deleted_at IS NULL",
        )
        .map_err(|e| e.to_string())?;

    let user_row = stmt
        .query_row(params![payload.pin_code.trim()], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, i64>(5)?,
                row.get::<_, i64>(6)? != 0,
            ))
        })
        .map_err(|_| "PIN inválido ou usuário inativo".to_string())?;

    let (id, name, username, role, _pin_code, _, must_change_password) = user_row;
    let permissions = load_user_permissions(&conn, &id)?;

    if let Some(req_perm) = &payload.required_permission {
        if role != "admin" && !permissions.contains(req_perm) {
            return Err(format!(
                "Usuário '{}' não possui a permissão requerida: {}",
                name, req_perm
            ));
        }
    }

    Ok(UserProfile {
        id,
        name,
        username,
        role,
        pin_code: None,
        active: true,
        must_change_password,
        permissions,
    })
}

#[tauri::command]
pub fn list_users(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
) -> Result<Vec<UserProfile>, String> {
    let actor = session.require_permission("users.manage")?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare(
            "SELECT id, name, username, role, pin_code, active, COALESCE(must_change_password, 0)
             FROM users
             WHERE deleted_at IS NULL
             ORDER BY name ASC",
        )
        .map_err(|e| e.to_string())?;

    let users_iter = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, i64>(5)? == 1,
                row.get::<_, i64>(6)? != 0,
            ))
        })
        .map_err(|e| e.to_string())?;

    let mut result = Vec::new();
    for u in users_iter.filter_map(Result::ok) {
        let (id, name, username, role, pin_code, active, must_change_password) = u;
        let permissions = load_user_permissions(&conn, &id)?;

        result.push(UserProfile {
            id,
            name,
            username,
            role,
            // Apenas admin vê PIN cadastrado no painel de gestão
            pin_code: if actor.role == "admin" { pin_code } else { None },
            active,
            must_change_password,
            permissions,
        });
    }

    Ok(result)
}

#[tauri::command]
pub fn create_user(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    payload: CreateUserPayload,
) -> Result<UserProfile, String> {
    let actor = session.require_permission("users.manage")?;

    let name = payload.name.trim().to_string();
    let username = payload.username.trim().to_lowercase();
    if name.len() < 2 {
        return Err("O nome do operador deve conter ao menos 2 caracteres.".to_string());
    }
    if username.len() < 3 {
        return Err("O nome de usuário deve conter ao menos 3 caracteres.".to_string());
    }
    if !VALID_ROLES.contains(&payload.role.as_str()) {
        return Err(format!("Perfil de operador inválido: '{}'.", payload.role));
    }
    if payload.role == "admin" && actor.role != "admin" {
        return Err("Apenas um administrador pode criar outro usuário administrador.".to_string());
    }

    validate_strong_password(&payload.password)?;
    let clean_pin = match &payload.pin_code {
        Some(p) if !p.trim().is_empty() => Some(validate_pin_code(p, false)?),
        _ => None,
    };

    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    let user_id = Uuid::new_v4().to_string();
    let hashed = hash_password(&payload.password);
    let now = chrono::Utc::now().to_rfc3339();

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    tx.execute(
        "INSERT INTO users (id, name, username, password_hash, role, pin_code, active, must_change_password, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, 0, ?7, ?8)",
        params![user_id, name, username, hashed, payload.role, clean_pin, now, now],
    )
    .map_err(|e| format!("Erro ao criar usuário: {}", e))?;

    for perm in &payload.permissions {
        let prm_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO permissions (id, user_id, permission_key, granted) VALUES (?1, ?2, ?3, 1)",
            params![prm_id, user_id, perm],
        )
        .map_err(|e| format!("Erro ao gravar permissão: {}", e))?;
    }

    let audit_id = Uuid::new_v4().to_string();
    let _ = tx.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'CREATE_USER', 'users', ?3, ?4, 'local', ?5)",
        params![
            audit_id,
            actor.id,
            user_id,
            serde_json::json!({ "username": username, "role": payload.role, "hash_algorithm": "argon2id" }).to_string(),
            now
        ],
    );

    tx.commit().map_err(|e| e.to_string())?;

    Ok(UserProfile {
        id: user_id,
        name,
        username,
        role: payload.role,
        pin_code: clean_pin,
        active: true,
        must_change_password: false,
        permissions: payload.permissions,
    })
}

#[tauri::command]
pub fn update_user(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    payload: UpdateUserPayload,
) -> Result<bool, String> {
    let actor = session.require_permission("users.manage")?;

    let name = payload.name.trim().to_string();
    if name.len() < 2 {
        return Err("O nome do operador deve conter ao menos 2 caracteres.".to_string());
    }
    if !VALID_ROLES.contains(&payload.role.as_str()) {
        return Err(format!("Perfil de operador inválido: '{}'.", payload.role));
    }
    if payload.role == "admin" && actor.role != "admin" {
        return Err("Apenas um administrador pode promover um operador a administrador.".to_string());
    }
    if payload.id == actor.id && !payload.active {
        return Err("Não é permitido desativar o próprio usuário logado.".to_string());
    }

    let clean_pin = match &payload.pin_code {
        Some(p) if !p.trim().is_empty() => Some(validate_pin_code(p, false)?),
        _ => None,
    };

    let new_hashed_password = match &payload.password {
        Some(pwd) if !pwd.trim().is_empty() => {
            validate_strong_password(pwd)?;
            Some(hash_password(pwd))
        }
        _ => None,
    };

    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    let now = chrono::Utc::now().to_rfc3339();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    if let Some(hashed) = new_hashed_password {
        tx.execute(
            "UPDATE users
             SET name = ?1, role = ?2, pin_code = ?3, password_hash = ?4,
                 active = ?5, must_change_password = 0, updated_at = ?6
             WHERE id = ?7",
            params![name, payload.role, clean_pin, hashed, payload.active as i64, now, payload.id],
        )
        .map_err(|e| e.to_string())?;
    } else {
        tx.execute(
            "UPDATE users SET name = ?1, role = ?2, pin_code = ?3, active = ?4, updated_at = ?5 WHERE id = ?6",
            params![name, payload.role, clean_pin, payload.active as i64, now, payload.id],
        )
        .map_err(|e| e.to_string())?;
    }

    tx.execute("DELETE FROM permissions WHERE user_id = ?1", params![payload.id])
        .map_err(|e| e.to_string())?;

    for perm in &payload.permissions {
        let prm_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO permissions (id, user_id, permission_key, granted) VALUES (?1, ?2, ?3, 1)",
            params![prm_id, payload.id, perm],
        )
        .map_err(|e| e.to_string())?;
    }

    let _ = tx.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'UPDATE_USER', 'users', ?3, ?4, 'local', ?5)",
        params![
            Uuid::new_v4().to_string(),
            actor.id,
            payload.id,
            serde_json::json!({ "role": payload.role, "active": payload.active }).to_string(),
            now
        ],
    );

    tx.commit().map_err(|e| e.to_string())?;
    Ok(true)
}
