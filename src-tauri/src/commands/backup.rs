use hex;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::State;

use crate::db::DatabaseManager;

#[derive(Debug, Serialize, Deserialize)]
pub struct BackupMetadata {
    pub filename: String,
    pub filepath: String,
    pub size_bytes: u64,
    pub sha256_hash: String,
    pub created_at: String,
    pub total_products: i64,
    pub total_sales: i64,
}

fn compute_file_sha256(path: &Path) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    Ok(hex::encode(hasher.finalize()))
}

#[tauri::command]
pub fn create_backup(
    db: State<'_, DatabaseManager>,
    app_handle: tauri::AppHandle,
    custom_destination: Option<String>,
) -> Result<BackupMetadata, String> {
    use tauri::Manager;

    let app_dir = app_handle
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("./data"));

    let backup_dir = match custom_destination {
        Some(dest) if !dest.trim().is_empty() => PathBuf::from(dest.trim()),
        _ => app_dir.join("backups"),
    };

    fs::create_dir_all(&backup_dir).map_err(|e| e.to_string())?;

    let now_clean = chrono::Local::now().format("%Y%m%d_%H%M%S").to_string();
    let filename = format!("backup_konnexy_{}.kdb", now_clean);
    let target_path = backup_dir.join(&filename);
    let target_str = target_path
        .to_str()
        .ok_or_else(|| "Caminho de backup inválido".to_string())?
        .replace('\\', "/");

    let (prod_count, sales_count) = {
        let conn = db.conn.lock().map_err(|e| e.to_string())?;

        // 1. Executar snapshot consistente e atômico via VACUUM INTO
        conn.execute(&format!("VACUUM INTO '{}'", target_str), [])
            .map_err(|e| format!("Falha no snapshot VACUUM INTO: {}", e))?;

        let prods: i64 = conn
            .query_row("SELECT COUNT(*) FROM products", [], |r| r.get(0))
            .unwrap_or(0);
        let sales: i64 = conn
            .query_row("SELECT COUNT(*) FROM sales", [], |r| r.get(0))
            .unwrap_or(0);

        (prods, sales)
    };

    // 2. Calcular hash SHA-256 e tamanho
    let size_bytes = fs::metadata(&target_path)
        .map(|m| m.len())
        .unwrap_or(0);
    let sha256_hash = compute_file_sha256(&target_path)?;
    let created_at = chrono::Local::now().to_rfc3339();

    let meta = BackupMetadata {
        filename,
        filepath: target_str,
        size_bytes,
        sha256_hash,
        created_at,
        total_products: prod_count,
        total_sales: sales_count,
    };

    // Salvar arquivo de manifesto JSON ao lado do backup
    let meta_json_path = target_path.with_extension("kdb.json");
    if let Ok(json_str) = serde_json::to_string_pretty(&meta) {
        let _ = fs::write(meta_json_path, json_str);
    }

    Ok(meta)
}

#[tauri::command]
pub fn list_backups(
    app_handle: tauri::AppHandle,
) -> Result<Vec<BackupMetadata>, String> {
    use tauri::Manager;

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

            // Fallback: ler metadados diretamente do arquivo
            let filename = path.file_name().and_then(|f| f.to_str()).unwrap_or("backup.kdb").to_string();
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
    app_handle: tauri::AppHandle,
    backup_file_path: String,
) -> Result<bool, String> {
    use tauri::Manager;

    let path = PathBuf::from(&backup_file_path);
    if !path.exists() {
        return Err("O arquivo de backup especificado não existe".to_string());
    }

    // 1. Validar integridade física do SQLite no arquivo de backup
    {
        let test_conn = Connection::open_with_flags(
            &path,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .map_err(|e| format!("O arquivo selecionado não é um banco SQLite válido: {}", e))?;

        let integrity_result: String = test_conn
            .query_row("PRAGMA integrity_check", [], |r| r.get(0))
            .map_err(|e| format!("Falha no teste de integridade SQLite: {}", e))?;

        if integrity_result != "ok" {
            return Err(format!("O backup está corrompido: {}", integrity_result));
        }

        // Verificar presença de tabelas essenciais
        let has_products: i64 = test_conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='products'",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);

        if has_products == 0 {
            return Err("O backup não possui a estrutura compatível do Konnexy PDV".to_string());
        }
    }

    // 2. Criar backup emergencial antes da restauração
    let _ = create_backup(db, app_handle.clone(), None);

    // 3. Executar restauração segura copiando o arquivo validado para o banco principal
    let app_dir = app_handle
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("./data"));

    let active_db = app_dir.join("pdv_core.db");

    // Limpar arquivos WAL e SHM auxiliares se existirem
    let _ = fs::remove_file(app_dir.join("pdv_core.db-wal"));
    let _ = fs::remove_file(app_dir.join("pdv_core.db-shm"));

    fs::copy(&path, &active_db)
        .map_err(|e| format!("Erro ao restaurar arquivo do banco de dados: {}", e))?;

    Ok(true)
}
