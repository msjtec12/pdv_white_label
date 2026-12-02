use hex;
use rusqlite::{backup::Backup, params, Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::State;
use uuid::Uuid;

use crate::auth::session::SessionManager;
use crate::db::{migrations, DatabaseManager};

const REQUIRED_TABLES: &[&str] = &[
    "schema_migrations",
    "users",
    "products",
    "sales",
    "pos_sessions",
];

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BackupMetadata {
    pub filename: String,
    pub filepath: String,
    pub size_bytes: u64,
    pub sha256_hash: String,
    pub created_at: String,
    pub total_products: i64,
    pub total_sales: i64,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct BackupVerificationReport {
    pub is_valid: bool,
    pub integrity_status: String,
    pub sha256_hash: String,
    pub manifest_matched: Option<bool>,
    pub schema_version: i64,
    pub total_products: i64,
    pub total_sales: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BackupScheduleSettings {
    pub auto_enabled: bool,
    pub interval_hours: i64,
    pub retention_count: i64,
    pub custom_dir: String,
    pub last_auto_backup_at: Option<String>,
    pub updated_at: Option<String>,
}

pub fn compute_file_sha256(path: &Path) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| format!("Erro ao ler arquivo de backup: {}", e))?;
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    Ok(hex::encode(hasher.finalize()))
}

/// Valida integridade física (PRAGMA integrity_check), checksum SHA-256 do manifesto e estrutura de tabelas.
pub fn verify_backup_file(path: &Path) -> Result<BackupVerificationReport, String> {
    if !path.exists() {
        return Err("O arquivo de backup especificado não existe.".to_string());
    }
    let meta_fs = fs::metadata(path).map_err(|e| e.to_string())?;
    if meta_fs.len() == 0 {
        return Err("O arquivo de backup está vazio ou corrompido.".to_string());
    }

    let actual_sha256 = compute_file_sha256(path)?;

    // Verificar manifesto .kdb.json se existir ao lado do arquivo
    let manifest_path = path.with_extension("kdb.json");
    let manifest_matched = if manifest_path.exists() {
        let content = fs::read_to_string(&manifest_path)
            .map_err(|e| format!("Falha ao ler manifesto de integridade: {}", e))?;
        let manifest: BackupMetadata = serde_json::from_str(&content)
            .map_err(|e| format!("Manifesto JSON de backup corrompido: {}", e))?;
        let matches = manifest.sha256_hash.eq_ignore_ascii_case(&actual_sha256);
        if !matches {
            return Err(
                "Falha na verificação SHA-256: o arquivo de backup foi alterado ou corrompido."
                    .to_string(),
            );
        }
        Some(true)
    } else {
        None
    };

    let test_conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|e| format!("O arquivo selecionado não é um banco SQLite válido: {}", e))?;

    let integrity_status: String = test_conn
        .query_row("PRAGMA integrity_check", [], |r| r.get(0))
        .map_err(|e| format!("Falha no PRAGMA integrity_check: {}", e))?;

    if integrity_status != "ok" {
        return Err(format!("Backup corrompido: {}", integrity_status));
    }

    for table in REQUIRED_TABLES {
        let exists: i64 = test_conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type='table' AND name=?1",
                params![table],
                |r| r.get(0),
            )
            .unwrap_or(0);
        if exists == 0 {
            return Err(format!(
                "Estrutura incompatível do Konnexy PDV: tabela obrigatória '{}' ausente.",
                table
            ));
        }
    }

    let schema_version: i64 = test_conn
        .query_row(
            "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let total_products: i64 = test_conn
        .query_row("SELECT COUNT(*) FROM products", [], |r| r.get(0))
        .unwrap_or(0);
    let total_sales: i64 = test_conn
        .query_row("SELECT COUNT(*) FROM sales", [], |r| r.get(0))
        .unwrap_or(0);

    Ok(BackupVerificationReport {
        is_valid: true,
        integrity_status,
        sha256_hash: actual_sha256,
        manifest_matched,
        schema_version,
        total_products,
        total_sales,
    })
}

/// Cria um snapshot atômico e validado via `VACUUM INTO ?1` (sem bloqueio de leitura do PDV).
pub fn create_backup_from_conn(
    conn: &Connection,
    backup_dir: &Path,
    prefix: &str,
) -> Result<BackupMetadata, String> {
    fs::create_dir_all(backup_dir).map_err(|e| e.to_string())?;

    let now_clean = chrono::Local::now().format("%Y%m%d_%H%M%S_%3f").to_string();
    let filename = format!("{}_{}.kdb", prefix, now_clean);
    let target_path = backup_dir.join(&filename);
    let target_str = target_path
        .to_str()
        .ok_or_else(|| "Caminho de backup inválido.".to_string())?
        .replace('\\', "/");

    // VACUUM INTO parametrizado (seguro contra aspas no caminho e 100% consistente com WAL)
    conn.execute("VACUUM INTO ?1", params![target_str])
        .map_err(|e| format!("Falha no snapshot VACUUM INTO: {}", e))?;

    // Validar o snapshot recém-criado antes de confirmar sucesso
    let report = verify_backup_file(&target_path)?;

    let size_bytes = fs::metadata(&target_path).map(|m| m.len()).unwrap_or(0);
    let created_at = chrono::Local::now().to_rfc3339();

    let meta = BackupMetadata {
        filename,
        filepath: target_str,
        size_bytes,
        sha256_hash: report.sha256_hash,
        created_at,
        total_products: report.total_products,
        total_sales: report.total_sales,
    };

    let meta_json_path = target_path.with_extension("kdb.json");
    let json_str = serde_json::to_string_pretty(&meta).map_err(|e| e.to_string())?;
    fs::write(&meta_json_path, json_str).map_err(|e| e.to_string())?;

    let audit_id = Uuid::new_v4().to_string();
    let _ = conn.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, NULL, 'CREATE_BACKUP', 'backup', ?2, ?3, 'local', ?4)",
        params![
            audit_id,
            meta.filename,
            serde_json::json!({
                "size_bytes": meta.size_bytes,
                "sha256": meta.sha256_hash,
                "products": meta.total_products,
                "sales": meta.total_sales
            })
            .to_string(),
            chrono::Utc::now().to_rfc3339()
        ],
    );

    Ok(meta)
}

/// Restaura um backup validado diretamente na conexão SQLite ativa usando Online Backup API.
/// Evita erro de file-lock no Windows, cria snapshot emergencial prévio e executa migrations pendentes.
pub fn restore_backup_into_conn(
    live_conn: &mut Connection,
    backup_dir: &Path,
    backup_file_path: &Path,
) -> Result<BackupMetadata, String> {
    // 1. Validar integridade, manifesto SHA-256 e tabelas obrigatórias ANTES de tocar na base ativa
    let _report = verify_backup_file(backup_file_path)?;

    // 2. Criar snapshot emergencial de segurança dos dados atuais antes da substituição
    let emergency = create_backup_from_conn(live_conn, backup_dir, "pre_restore_konnexy")?;

    // 3. Restaurar atomicamente via SQLite Online Backup API (source -> live_conn)
    {
        let source_conn = Connection::open_with_flags(backup_file_path, OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(|e| format!("Falha ao abrir backup para restauração: {}", e))?;

        let backup = Backup::new(&source_conn, live_conn)
            .map_err(|e| format!("Falha ao inicializar motor de restauração SQLite: {}", e))?;

        backup
            .run_to_completion(100, Duration::from_millis(5), None)
            .map_err(|e| format!("Falha durante a cópia das páginas de restauração: {}", e))?;
    }

    // 4. Verificar integridade da base restaurada, consolidar WAL e aplicar migrations retrocompatíveis
    let post_check: String = live_conn
        .query_row("PRAGMA integrity_check", [], |r| r.get(0))
        .map_err(|e| format!("Falha no integrity_check pós-restauração: {}", e))?;
    if post_check != "ok" {
        return Err(format!("Base restaurada inconsistente: {}", post_check));
    }

    let _ = live_conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA foreign_keys = ON;");
    migrations::run_migrations(live_conn)
        .map_err(|e| format!("Falha ao atualizar schema da base restaurada: {}", e))?;

    // 5. Registrar auditoria da restauração
    let audit_id = Uuid::new_v4().to_string();
    let _ = live_conn.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, NULL, 'RESTORE_BACKUP', 'backup', ?2, ?3, 'local', ?4)",
        params![
            audit_id,
            backup_file_path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("backup.kdb"),
            serde_json::json!({
                "restored_from": backup_file_path.to_string_lossy(),
                "emergency_backup": emergency.filename
            })
            .to_string(),
            chrono::Utc::now().to_rfc3339()
        ],
    );

    Ok(emergency)
}

#[tauri::command]
pub fn create_backup(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    custom_destination: Option<String>,
) -> Result<BackupMetadata, String> {
    use tauri::Manager;
    // Backup e exportação histórica NUNCA são bloqueados por status de licença
    session.require_authenticated()?;

    let app_dir = app_handle
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("./data"));

    let backup_dir = match custom_destination {
        Some(dest) if !dest.trim().is_empty() => PathBuf::from(dest.trim()),
        _ => app_dir.join("backups"),
    };

    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    create_backup_from_conn(&conn, &backup_dir, "backup_konnexy")
}

#[tauri::command]
pub fn verify_backup_integrity(
    session: State<'_, SessionManager>,
    backup_file_path: String,
) -> Result<BackupVerificationReport, String> {
    session.require_authenticated()?;
    verify_backup_file(&PathBuf::from(backup_file_path))
}

#[tauri::command]
pub fn list_backups(
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
) -> Result<Vec<BackupMetadata>, String> {
    use tauri::Manager;
    session.require_authenticated()?;

    let app_dir = app_handle
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("./data"));

    let backup_dir = app_dir.join("backups");
    if !backup_dir.exists() {
        return Ok(vec![]);
    }

    let mut list = Vec::new();
    let entries = fs::read_dir(&backup_dir).map_err(|e| e.to_string())?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) == Some("kdb") {
            let meta_json_path = path.with_extension("kdb.json");
            if meta_json_path.exists() {
                if let Ok(content) = fs::read_to_string(&meta_json_path) {
                    if let Ok(meta) = serde_json::from_str::<BackupMetadata>(&content) {
                        list.push(meta);
                        continue;
                    }
                }
            }

            let filename = path
                .file_name()
                .and_then(|f| f.to_str())
                .unwrap_or("backup.kdb")
                .to_string();
            let size_bytes = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
            let sha256_hash = compute_file_sha256(&path).unwrap_or_default();
            let filepath = path.to_str().unwrap_or("").replace('\\', "/");

            list.push(BackupMetadata {
                filename,
                filepath,
                size_bytes,
                sha256_hash,
                created_at: chrono::Local::now().to_rfc3339(),
                total_products: 0,
                total_sales: 0,
            });
        }
    }

    list.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(list)
}

#[tauri::command]
pub fn validate_and_restore_backup(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    backup_file_path: String,
) -> Result<bool, String> {
    use tauri::Manager;
    // Restauração exige permissão administrativa, mas nunca é bloqueada por licença
    session.require_permission("settings.manage")?;

    let app_dir = app_handle
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("./data"));
    let backup_dir = app_dir.join("backups");

    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    restore_backup_into_conn(&mut conn, &backup_dir, &PathBuf::from(backup_file_path))?;

    Ok(true)
}

pub fn load_backup_settings_in_conn(conn: &Connection) -> BackupScheduleSettings {
    conn.query_row(
        "SELECT auto_enabled, interval_hours, retention_count, custom_dir, last_auto_backup_at, updated_at
         FROM backup_settings WHERE id = 1",
        [],
        |r| {
            Ok(BackupScheduleSettings {
                auto_enabled: r.get::<_, i64>(0)? != 0,
                interval_hours: r.get(1)?,
                retention_count: r.get(2)?,
                custom_dir: r.get(3)?,
                last_auto_backup_at: r.get(4).ok().flatten(),
                updated_at: r.get(5).ok(),
            })
        },
    )
    .unwrap_or(BackupScheduleSettings {
        auto_enabled: true,
        interval_hours: 24,
        retention_count: 14,
        custom_dir: String::new(),
        last_auto_backup_at: None,
        updated_at: None,
    })
}

/// Executa backup automático agendado quando o intervalo configurado vencer,
/// aplicando política de retenção apenas sobre snapshots `auto_konnexy_*.kdb`.
pub fn maybe_run_auto_backup_in_conn(
    conn: &Connection,
    default_backup_dir: &Path,
) -> Result<Option<BackupMetadata>, String> {
    let settings = load_backup_settings_in_conn(conn);
    if !settings.auto_enabled {
        return Ok(None);
    }

    let now = chrono::Utc::now();
    let interval_secs = (settings.interval_hours.clamp(1, 720)) * 3600;
    if let Some(ref last_str) = settings.last_auto_backup_at {
        if let Ok(last_dt) = chrono::DateTime::parse_from_rfc3339(last_str) {
            let elapsed = (now - last_dt.with_timezone(&chrono::Utc)).num_seconds();
            if elapsed < interval_secs {
                return Ok(None);
            }
        }
    }

    let target_dir = if !settings.custom_dir.trim().is_empty() {
        PathBuf::from(settings.custom_dir.trim())
    } else {
        default_backup_dir.to_path_buf()
    };

    let meta = create_backup_from_conn(conn, &target_dir, "auto_konnexy")?;
    let now_iso = now.to_rfc3339();
    let _ = conn.execute(
        "UPDATE backup_settings SET last_auto_backup_at = ?1, updated_at = ?1 WHERE id = 1",
        params![now_iso],
    );

    // Aplicar retenção nos backups automáticos excedentes
    let retention = settings.retention_count.clamp(1, 365) as usize;
    if let Ok(entries) = fs::read_dir(&target_dir) {
        let mut auto_files: Vec<PathBuf> = entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| {
                p.extension().and_then(|e| e.to_str()) == Some("kdb")
                    && p.file_name()
                        .and_then(|n| n.to_str())
                        .map(|s| s.starts_with("auto_konnexy_"))
                        .unwrap_or(false)
            })
            .collect();
        auto_files.sort();
        auto_files.reverse();
        if auto_files.len() > retention {
            for old in auto_files.into_iter().skip(retention) {
                let _ = fs::remove_file(&old);
                let _ = fs::remove_file(old.with_extension("kdb.json"));
            }
        }
    }

    Ok(Some(meta))
}

#[tauri::command]
pub fn get_backup_settings(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
) -> Result<BackupScheduleSettings, String> {
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    Ok(load_backup_settings_in_conn(&conn))
}

#[tauri::command]
pub fn save_backup_settings(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    auto_enabled: bool,
    interval_hours: i64,
    retention_count: i64,
    custom_dir: Option<String>,
) -> Result<BackupScheduleSettings, String> {
    let actor = session.require_permission("settings.manage")?;
    let safe_interval = interval_hours.clamp(1, 720);
    let safe_retention = retention_count.clamp(1, 365);
    let safe_dir = custom_dir.unwrap_or_default().trim().to_string();
    let now = chrono::Utc::now().to_rfc3339();

    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO backup_settings (id, auto_enabled, interval_hours, retention_count, custom_dir, updated_at)
         VALUES (1, ?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(id) DO UPDATE SET
           auto_enabled = excluded.auto_enabled,
           interval_hours = excluded.interval_hours,
           retention_count = excluded.retention_count,
           custom_dir = excluded.custom_dir,
           updated_at = excluded.updated_at",
        params![
            if auto_enabled { 1 } else { 0 },
            safe_interval,
            safe_retention,
            safe_dir,
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    let _ = conn.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'UPDATE_BACKUP_SETTINGS', 'backup_settings', '1', ?3, 'local', ?4)",
        params![
            Uuid::new_v4().to_string(),
            actor.id,
            serde_json::json!({
                "auto_enabled": auto_enabled,
                "interval_hours": safe_interval,
                "retention_count": safe_retention
            })
            .to_string(),
            now
        ],
    );

    Ok(load_backup_settings_in_conn(&conn))
}
