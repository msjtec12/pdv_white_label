use rusqlite::params;
use tauri::State;
use uuid::Uuid;
use crate::auth::{
    hash_password, verify_password, CreateUserPayload, LoginPayload, UpdateUserPayload,
    UserProfile, VerifyPinPayload,
};
use crate::db::DatabaseManager;

#[tauri::command]
pub fn login(
    db: State<'_, DatabaseManager>,
    credentials: LoginPayload,
) -> Result<UserProfile, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare(
            "SELECT id, name, username, password_hash, role, pin_code, active 
             FROM users 
             WHERE username = ?1 AND deleted_at IS NULL",
        )
        .map_err(|e| e.to_string())?;

    let user_row = stmt
        .query_row(params![credentials.username], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, Option<String>>(5)?,
                row.get::<_, i64>(6)?,
            ))
        })
        .map_err(|_| "Usuário ou senha inválidos".to_string())?;

    let (id, name, username, password_hash, role, pin_code, active) = user_row;

    if active != 1 {
        return Err("Usuário desativado. Contate o administrador.".to_string());
    }

    if !verify_password(&credentials.password, &password_hash) {
        return Err("Usuário ou senha inválidos".to_string());
    }

    // Carregar permissões concedidas
    let mut perm_stmt = conn
        .prepare("SELECT permission_key FROM permissions WHERE user_id = ?1 AND granted = 1")
        .map_err(|e| e.to_string())?;

    let permissions: Vec<String> = perm_stmt
        .query_map(params![id], |row| row.get(0))
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .collect();

    // Registrar no log de auditoria
    let now = chrono::Utc::now().to_rfc3339();
    let audit_id = Uuid::new_v4().to_string();
    let _ = conn.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            audit_id,
            id,
            "USER_LOGIN",
            "users",
            id,
            format!("{{\"username\":\"{}\"}}", username),
            "local",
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
        permissions,
    })
}

#[tauri::command]
pub fn verify_pin(
    db: State<'_, DatabaseManager>,
    payload: VerifyPinPayload,
) -> Result<UserProfile, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare(
            "SELECT id, name, username, role, pin_code, active 
             FROM users 
             WHERE pin_code = ?1 AND active = 1 AND deleted_at IS NULL",
        )
        .map_err(|e| e.to_string())?;

    let user_row = stmt
        .query_row(params![payload.pin_code], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, i64>(5)?,
            ))
        })
        .map_err(|_| "PIN inválido ou usuário inativo".to_string())?;

    let (id, name, username, role, pin_code, _) = user_row;

    // Buscar permissões
    let mut perm_stmt = conn
        .prepare("SELECT permission_key FROM permissions WHERE user_id = ?1 AND granted = 1")
        .map_err(|e| e.to_string())?;

    let permissions: Vec<String> = perm_stmt
        .query_map(params![id], |row| row.get(0))
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .collect();

    // Se uma permissão específica for exigida para a operação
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
        pin_code,
        active: true,
        permissions,
    })
}

#[tauri::command]
pub fn list_users(db: State<'_, DatabaseManager>) -> Result<Vec<UserProfile>, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare(
            "SELECT id, name, username, role, pin_code, active 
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
            ))
        })
        .map_err(|e| e.to_string())?;

    let mut result = Vec::new();
    for u in users_iter.filter_map(Result::ok) {
        let (id, name, username, role, pin_code, active) = u;

        let mut perm_stmt = conn
            .prepare("SELECT permission_key FROM permissions WHERE user_id = ?1 AND granted = 1")
            .map_err(|e| e.to_string())?;

        let permissions: Vec<String> = perm_stmt
            .query_map(params![id], |row| row.get(0))
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .collect();

        result.push(UserProfile {
            id,
            name,
            username,
            role,
            pin_code,
            active,
            permissions,
        });
    }

    Ok(result)
}

#[tauri::command]
pub fn create_user(
    db: State<'_, DatabaseManager>,
    payload: CreateUserPayload,
) -> Result<UserProfile, String> {
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    let user_id = Uuid::new_v4().to_string();
    let hashed = hash_password(&payload.password);
    let now = chrono::Utc::now().to_rfc3339();

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    tx.execute(
        "INSERT INTO users (id, name, username, password_hash, role, pin_code, active, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7, ?8)",
        params![
            user_id,
            payload.name,
            payload.username,
            hashed,
            payload.role,
            payload.pin_code,
            now,
            now
        ],
    ).map_err(|e| format!("Erro ao criar usuário: {}", e))?;

    for perm in &payload.permissions {
        let prm_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO permissions (id, user_id, permission_key, granted) VALUES (?1, ?2, ?3, 1)",
            params![prm_id, user_id, perm],
        ).map_err(|e| format!("Erro ao gravar permissão: {}", e))?;
    }

    // Auditoria
    let audit_id = Uuid::new_v4().to_string();
    let _ = tx.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            audit_id,
            "usr-admin-01",
            "CREATE_USER",
            "users",
            user_id,
            format!("{{\"username\":\"{}\", \"role\":\"{}\"}}", payload.username, payload.role),
            "local",
            now
        ],
    );

    tx.commit().map_err(|e| e.to_string())?;

    Ok(UserProfile {
        id: user_id,
        name: payload.name,
        username: payload.username,
        role: payload.role,
        pin_code: payload.pin_code,
        active: true,
        permissions: payload.permissions,
    })
}

#[tauri::command]
pub fn update_user(
    db: State<'_, DatabaseManager>,
    payload: UpdateUserPayload,
) -> Result<bool, String> {
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    let now = chrono::Utc::now().to_rfc3339();

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    if let Some(pwd) = payload.password {
        if !pwd.trim().is_empty() {
            let hashed = hash_password(&pwd);
            tx.execute(
                "UPDATE users SET name = ?1, role = ?2, pin_code = ?3, password_hash = ?4, active = ?5, updated_at = ?6 WHERE id = ?7",
                params![payload.name, payload.role, payload.pin_code, hashed, payload.active as i64, now, payload.id],
            ).map_err(|e| e.to_string())?;
        } else {
            tx.execute(
                "UPDATE users SET name = ?1, role = ?2, pin_code = ?3, active = ?4, updated_at = ?5 WHERE id = ?6",
                params![payload.name, payload.role, payload.pin_code, payload.active as i64, now, payload.id],
            ).map_err(|e| e.to_string())?;
        }
    } else {
        tx.execute(
            "UPDATE users SET name = ?1, role = ?2, pin_code = ?3, active = ?4, updated_at = ?5 WHERE id = ?6",
            params![payload.name, payload.role, payload.pin_code, payload.active as i64, now, payload.id],
        ).map_err(|e| e.to_string())?;
    }

    // Atualizar permissões
    tx.execute("DELETE FROM permissions WHERE user_id = ?1", params![payload.id])
        .map_err(|e| e.to_string())?;

    for perm in &payload.permissions {
        let prm_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO permissions (id, user_id, permission_key, granted) VALUES (?1, ?2, ?3, 1)",
            params![prm_id, payload.id, perm],
        ).map_err(|e| e.to_string())?;
    }

    tx.commit().map_err(|e| e.to_string())?;
    Ok(true)
}
