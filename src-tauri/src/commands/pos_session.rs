use rusqlite::params;
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;
use crate::auth::session::SessionManager;
use crate::commands::license::require_licensed_module_write;
use crate::db::DatabaseManager;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PosSessionDetail {
    pub id: String,
    pub terminal_id: String,
    pub user_id: String,
    pub user_name: String,
    pub opened_at: String,
    pub initial_cash_cents: i64,
    pub current_cash_calculated_cents: i64,
    pub total_sales_cents: i64,
    pub total_supplies_cents: i64,
    pub total_bleeds_cents: i64,
    pub sales_count: i64,
    pub status: String,
}

#[derive(Debug, Deserialize)]
pub struct OpenSessionPayload {
    pub terminal_id: String,
    pub user_id: String,
    pub initial_cash_cents: i64,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CashMovementPayload {
    pub session_id: String,
    pub user_id: String,
    pub movement_type: String, // "supply" ou "bleed"
    pub amount_cents: i64,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CashMovementRecord {
    pub id: String,
    pub session_id: String,
    pub user_id: String,
    pub user_name: String,
    pub movement_type: String,
    pub amount_cents: i64,
    pub reason: String,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CloseSessionPayload {
    pub session_id: String,
    pub user_id: String,
    pub final_cash_counted_cents: i64,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClosedSessionReport {
    pub session_id: String,
    pub terminal_id: String,
    pub opened_at: String,
    pub closed_at: String,
    pub user_name: String,
    pub initial_cash_cents: i64,
    pub total_cash_sales_cents: i64,
    pub total_pix_sales_cents: i64,
    pub total_card_sales_cents: i64,
    pub total_supplies_cents: i64,
    pub total_bleeds_cents: i64,
    pub calculated_cash_cents: i64,
    pub counted_cash_cents: i64,
    pub difference_cents: i64, // Positivo = sobra, Negativo = quebra/falta
    pub notes: Option<String>,
}

#[tauri::command]
pub fn get_current_pos_session(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    terminal_id: String,
) -> Result<Option<PosSessionDetail>, String> {
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare(
            "SELECT s.id, s.terminal_id, s.user_id, u.name as user_name, s.opened_at, s.initial_cash_cents, s.status
             FROM pos_sessions s
             JOIN users u ON s.user_id = u.id
             WHERE s.terminal_id = ?1 AND s.status = 'open'
             LIMIT 1",
        )
        .map_err(|e| e.to_string())?;

    let session_row = stmt
        .query_row(params![terminal_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, i64>(5)?,
                row.get::<_, String>(6)?,
            ))
        });

    let (id, term_id, user_id, user_name, opened_at, initial_cash_cents, status) = match session_row {
        Ok(data) => data,
        Err(rusqlite::Error::QueryReturnedNoRows) => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };

    // Calcular totais de vendas em dinheiro da sessão
    let cash_sales: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(p.amount_cents), 0)
             FROM sale_payments p
             JOIN sales s ON p.sale_id = s.id
             WHERE s.session_id = ?1 AND s.status = 'completed' AND p.method = 'cash'",
            params![id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    // Troco total devolvido em dinheiro
    let change_given: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(change_cents), 0)
             FROM sales
             WHERE session_id = ?1 AND status = 'completed'",
            params![id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    // Suprimentos
    let supplies: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(amount_cents), 0)
             FROM cash_movements
             WHERE session_id = ?1 AND type = 'supply'",
            params![id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    // Sangrias
    let bleeds: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(amount_cents), 0)
             FROM cash_movements
             WHERE session_id = ?1 AND type = 'bleed'",
            params![id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    // Quantidade total de vendas
    let sales_count: i64 = conn
        .query_row(
            "SELECT count(*) FROM sales WHERE session_id = ?1 AND status = 'completed'",
            params![id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    // Total de vendas (todas as formas)
    let total_sales: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(total_cents), 0) FROM sales WHERE session_id = ?1 AND status = 'completed'",
            params![id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let net_cash_sales = cash_sales - change_given;
    let current_cash_calculated = initial_cash_cents + net_cash_sales + supplies - bleeds;

    Ok(Some(PosSessionDetail {
        id,
        terminal_id: term_id,
        user_id,
        user_name,
        opened_at,
        initial_cash_cents,
        current_cash_calculated_cents: current_cash_calculated,
        total_sales_cents: total_sales,
        total_supplies_cents: supplies,
        total_bleeds_cents: bleeds,
        sales_count,
        status,
    }))
}

#[tauri::command]
pub fn open_pos_session(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payload: OpenSessionPayload,
) -> Result<PosSessionDetail, String> {
    session.require_actor_matches_or_manager(&payload.user_id)?;
    require_licensed_module_write(&db, &app_handle, "pos")?;
    if payload.initial_cash_cents < 0 {
        return Err("O fundo de troco inicial não pode ser negativo.".to_string());
    }
    if payload.terminal_id.trim().is_empty() {
        return Err("Identificador do terminal é obrigatório.".to_string());
    }
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;

    // Verificar se já existe uma sessão aberta neste terminal
    let open_count: i64 = conn
        .query_row(
            "SELECT count(*) FROM pos_sessions WHERE terminal_id = ?1 AND status = 'open'",
            params![payload.terminal_id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    if open_count > 0 {
        return Err("Já existe uma sessão de caixa aberta para este terminal.".to_string());
    }

    let session_id = Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    tx.execute(
        "INSERT INTO pos_sessions (
            id, terminal_id, user_id, opened_at, initial_cash_cents, status, notes
        ) VALUES (?1, ?2, ?3, ?4, ?5, 'open', ?6)",
        params![
            session_id,
            payload.terminal_id,
            payload.user_id,
            now,
            payload.initial_cash_cents,
            payload.notes
        ],
    ).map_err(|e| e.to_string())?;

    // Obter nome do usuário
    let user_name: String = tx
        .query_row(
            "SELECT name FROM users WHERE id = ?1",
            params![payload.user_id],
            |r| r.get(0),
        )
        .unwrap_or_else(|_| "Operador".to_string());

    // Auditoria
    let audit_id = Uuid::new_v4().to_string();
    let _ = tx.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'OPEN_POS_SESSION', 'pos_sessions', ?3, ?4, ?5, ?6)",
        params![
            audit_id,
            payload.user_id,
            session_id,
            format!("{{\"initial_cash_cents\":{}}}", payload.initial_cash_cents),
            payload.terminal_id,
            now
        ],
    );

    tx.commit().map_err(|e| e.to_string())?;

    Ok(PosSessionDetail {
        id: session_id,
        terminal_id: payload.terminal_id,
        user_id: payload.user_id,
        user_name,
        opened_at: now,
        initial_cash_cents: payload.initial_cash_cents,
        current_cash_calculated_cents: payload.initial_cash_cents,
        total_sales_cents: 0,
        total_supplies_cents: 0,
        total_bleeds_cents: 0,
        sales_count: 0,
        status: "open".to_string(),
    })
}

#[tauri::command]
pub fn record_cash_movement(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    app_handle: tauri::AppHandle,
    payload: CashMovementPayload,
) -> Result<CashMovementRecord, String> {
    session.require_actor_matches_or_manager(&payload.user_id)?;
    let req_perm = match payload.movement_type.as_str() {
        "supply" => "pos.supply_cash",
        "bleed" => "pos.bleed_cash",
        _ => return Err("Tipo de movimentação de caixa inválido (use 'supply' ou 'bleed').".to_string()),
    };
    session.require_permission(req_perm)?;
    require_licensed_module_write(&db, &app_handle, "pos")?;
    if payload.amount_cents <= 0 {
        return Err("O valor da movimentação deve ser maior que zero.".to_string());
    }
    if payload.reason.trim().len() < 2 {
        return Err("Informe um motivo válido para a movimentação de caixa.".to_string());
    }

    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    let movement_id = Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    // Validar status da sessão
    let session_status: String = tx
        .query_row(
            "SELECT status FROM pos_sessions WHERE id = ?1",
            params![payload.session_id],
            |r| r.get(0),
        )
        .map_err(|_| "Sessão de caixa não encontrada.".to_string())?;

    if session_status != "open" {
        return Err("A sessão de caixa não está aberta.".to_string());
    }

    tx.execute(
        "INSERT INTO cash_movements (id, session_id, user_id, type, amount_cents, reason, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            movement_id,
            payload.session_id,
            payload.user_id,
            payload.movement_type,
            payload.amount_cents,
            payload.reason,
            now
        ],
    ).map_err(|e| e.to_string())?;

    let user_name: String = tx
        .query_row(
            "SELECT name FROM users WHERE id = ?1",
            params![payload.user_id],
            |r| r.get(0),
        )
        .unwrap_or_else(|_| "Operador".to_string());

    // Auditoria
    let audit_id = Uuid::new_v4().to_string();
    let _ = tx.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'CASH_MOVEMENT', 'cash_movements', ?3, ?4, 'local', ?5)",
        params![
            audit_id,
            payload.user_id,
            movement_id,
            format!(
                "{{\"type\":\"{}\",\"amount_cents\":{},\"reason\":\"{}\"}}",
                payload.movement_type, payload.amount_cents, payload.reason
            ),
            now
        ],
    );

    tx.commit().map_err(|e| e.to_string())?;

    Ok(CashMovementRecord {
        id: movement_id,
        session_id: payload.session_id,
        user_id: payload.user_id,
        user_name,
        movement_type: payload.movement_type,
        amount_cents: payload.amount_cents,
        reason: payload.reason,
        created_at: now,
    })
}

#[tauri::command]
pub fn close_pos_session(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    payload: CloseSessionPayload,
) -> Result<ClosedSessionReport, String> {
    // Fechar um caixa já aberto é sempre permitido (mesmo se a licença expirar durante o turno)
    session.require_actor_matches_or_manager(&payload.user_id)?;
    if payload.final_cash_counted_cents < 0 {
        return Err("O valor contado no fechamento não pode ser negativo.".to_string());
    }
    let mut conn = db.conn.lock().map_err(|e| e.to_string())?;
    let now = chrono::Utc::now().to_rfc3339();

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    // Obter dados da sessão
    let (terminal_id, opened_at, initial_cash_cents, user_id): (String, String, i64, String) = tx
        .query_row(
            "SELECT terminal_id, opened_at, initial_cash_cents, user_id
             FROM pos_sessions
             WHERE id = ?1 AND status = 'open'",
            params![payload.session_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .map_err(|_| "Sessão aberta não encontrada para fechamento.".to_string())?;

    let user_name: String = tx
        .query_row(
            "SELECT name FROM users WHERE id = ?1",
            params![user_id],
            |r| r.get(0),
        )
        .unwrap_or_else(|_| "Operador".to_string());

    // Total de vendas por método
    let cash_sales: i64 = tx
        .query_row(
            "SELECT COALESCE(SUM(p.amount_cents), 0)
             FROM sale_payments p
             JOIN sales s ON p.sale_id = s.id
             WHERE s.session_id = ?1 AND s.status = 'completed' AND p.method = 'cash'",
            params![payload.session_id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let pix_sales: i64 = tx
        .query_row(
            "SELECT COALESCE(SUM(p.amount_cents), 0)
             FROM sale_payments p
             JOIN sales s ON p.sale_id = s.id
             WHERE s.session_id = ?1 AND s.status = 'completed' AND p.method = 'pix'",
            params![payload.session_id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let card_sales: i64 = tx
        .query_row(
            "SELECT COALESCE(SUM(p.amount_cents), 0)
             FROM sale_payments p
             JOIN sales s ON p.sale_id = s.id
             WHERE s.session_id = ?1 AND s.status = 'completed' AND p.method IN ('debit_card', 'credit_card')",
            params![payload.session_id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let change_given: i64 = tx
        .query_row(
            "SELECT COALESCE(SUM(change_cents), 0)
             FROM sales
             WHERE session_id = ?1 AND status = 'completed'",
            params![payload.session_id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let supplies: i64 = tx
        .query_row(
            "SELECT COALESCE(SUM(amount_cents), 0)
             FROM cash_movements
             WHERE session_id = ?1 AND type = 'supply'",
            params![payload.session_id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let bleeds: i64 = tx
        .query_row(
            "SELECT COALESCE(SUM(amount_cents), 0)
             FROM cash_movements
             WHERE session_id = ?1 AND type = 'bleed'",
            params![payload.session_id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let calculated_cash = initial_cash_cents + (cash_sales - change_given) + supplies - bleeds;
    let difference = payload.final_cash_counted_cents - calculated_cash;

    // Atualizar sessão para fechada
    tx.execute(
        "UPDATE pos_sessions SET
            closed_at = ?1,
            final_cash_calculated_cents = ?2,
            final_cash_counted_cents = ?3,
            status = 'closed',
            notes = ?4
         WHERE id = ?5",
        params![
            now,
            calculated_cash,
            payload.final_cash_counted_cents,
            payload.notes,
            payload.session_id
        ],
    ).map_err(|e| e.to_string())?;

    // Auditoria
    let audit_id = Uuid::new_v4().to_string();
    let _ = tx.execute(
        "INSERT INTO audit_logs (id, user_id, action, entity_name, entity_id, details_json, ip_or_terminal, created_at)
         VALUES (?1, ?2, 'CLOSE_POS_SESSION', 'pos_sessions', ?3, ?4, ?5, ?6)",
        params![
            audit_id,
            payload.user_id,
            payload.session_id,
            format!(
                "{{\"calc_cash\":{},\"counted_cash\":{},\"diff\":{}}}",
                calculated_cash, payload.final_cash_counted_cents, difference
            ),
            terminal_id,
            now
        ],
    );

    tx.commit().map_err(|e| e.to_string())?;

    Ok(ClosedSessionReport {
        session_id: payload.session_id,
        terminal_id,
        opened_at,
        closed_at: now,
        user_name,
        initial_cash_cents,
        total_cash_sales_cents: cash_sales - change_given,
        total_pix_sales_cents: pix_sales,
        total_card_sales_cents: card_sales,
        total_supplies_cents: supplies,
        total_bleeds_cents: bleeds,
        calculated_cash_cents: calculated_cash,
        counted_cash_cents: payload.final_cash_counted_cents,
        difference_cents: difference,
        notes: payload.notes,
    })
}
