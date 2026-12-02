use rusqlite::params;
use serde::{Deserialize, Serialize};
use tauri::State;
use crate::auth::session::SessionManager;
use crate::db::DatabaseManager;
use crate::hardware::spooler::{enumerate_windows_printers, send_raw_bytes_to_printer};
use crate::hardware::EscPosBuilder;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrinterInfo {
    pub name: String,
    pub is_default: bool,
    pub printer_type: String, // "usb", "spooler", "serial", "virtual"
    pub port_name: Option<String>,
    pub driver_name: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct PrintSalePayload {
    pub sale_id: String,
    pub printer_name: String,
    pub width_mm: u32,
    pub open_drawer: bool,
}

fn format_brl_cents(cents: i64) -> String {
    let sign = if cents < 0 { "-" } else { "" };
    let abs = cents.abs();
    format!("{}R$ {},{:02}", sign, abs / 100, abs % 100)
}

fn format_qty(qty: f64) -> String {
    if (qty - qty.round()).abs() < 1e-6 {
        format!("{}", qty.round() as i64)
    } else {
        format!("{:.3}", qty)
    }
}

#[tauri::command]
pub fn list_system_printers(session: State<'_, SessionManager>) -> Result<Vec<PrinterInfo>, String> {
    session.require_authenticated()?;
    let printers = enumerate_windows_printers()?;
    Ok(printers
        .into_iter()
        .map(|p| PrinterInfo {
            name: p.name,
            is_default: p.is_default,
            printer_type: p.printer_type,
            port_name: Some(p.port_name),
            driver_name: Some(p.driver_name),
        })
        .collect())
}

#[tauri::command]
pub fn test_printer(
    session: State<'_, SessionManager>,
    printer_name: String,
    width_mm: u32,
) -> Result<bool, String> {
    session.require_authenticated()?;
    let normalized_width = if width_mm <= 58 { 58 } else { 80 };
    let mut builder = EscPosBuilder::new(normalized_width);
    let cols = builder.width_cols();

    builder
        .align_center()
        .bold(true)
        .text_line("KONNEXY PDV CORE")
        .text_line("DIAGNOSTICO DE IMPRESSORA")
        .bold(false)
        .text_line(&format!("Impressora: {}", printer_name))
        .text_line(&format!("Bobina: {} mm ({} cols)", normalized_width, cols))
        .divider()
        .align_left()
        .text_line("Alinhamento: Esquerda")
        .align_center()
        .text_line("Alinhamento: Centro")
        .align_right()
        .text_line("Alinhamento: Direita")
        .align_left()
        .divider()
        .row("TESTE COLUNAS", "OK")
        .row("TEXTO NORMAL", "R$ 10,00")
        .bold(true)
        .row("TEXTO NEGRITO", "R$ 99,90")
        .bold(false)
        .double_divider()
        .align_center()
        .text_line("TESTE CONCLUIDO VIA WINDOWS SPOOLER")
        .cut();

    let bytes = builder.build();
    send_raw_bytes_to_printer(&printer_name, "Konnexy PDV - Teste ESC/POS", &bytes)?;

    Ok(true)
}

#[tauri::command]
pub fn print_sale_receipt(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    payload: PrintSalePayload,
) -> Result<bool, String> {
    // Reimpressão de comprovante histórico é sempre permitida para usuário autenticado
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    // 1. Dados comerciais (White Label)
    let (company_name, cnpj, phone, footer_receipt): (
        String,
        Option<String>,
        Option<String>,
        Option<String>,
    ) = conn
        .query_row(
            "SELECT company_name, cnpj, phone, receipt_footer FROM company_settings LIMIT 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .unwrap_or_else(|_| ("Konnexy Automacao Comercial".to_string(), None, None, None));

    // 2. Dados da venda
    let (sale_number, subtotal_cents, discount_cents, total_cents, change_cents, created_at, cashier_id): (
        i64,
        i64,
        i64,
        i64,
        i64,
        String,
        String,
    ) = conn
        .query_row(
            "SELECT sale_number, subtotal_cents, discount_cents, total_cents, change_cents, created_at, cashier_id
             FROM sales WHERE id = ?1",
            params![payload.sale_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?)),
        )
        .map_err(|_| "Venda não encontrada.".to_string())?;

    let cashier_name: String = conn
        .query_row("SELECT name FROM users WHERE id = ?1", params![cashier_id], |r| r.get(0))
        .unwrap_or_else(|_| "Operador".to_string());

    // 3. Itens da venda
    let mut item_stmt = conn
        .prepare("SELECT product_name, quantity, unit_price_cents, total_cents FROM sale_items WHERE sale_id = ?1")
        .map_err(|e| e.to_string())?;

    let items: Vec<(String, f64, i64, i64)> = item_stmt
        .query_map(params![payload.sale_id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
        })
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .collect();

    // 4. Pagamentos da venda
    let mut pmt_stmt = conn
        .prepare("SELECT method, amount_cents FROM sale_payments WHERE sale_id = ?1")
        .map_err(|e| e.to_string())?;

    let payments: Vec<(String, i64)> = pmt_stmt
        .query_map(params![payload.sale_id], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .collect();

    drop(item_stmt);
    drop(pmt_stmt);
    drop(conn);

    // 5. Montar comprovante ESC/POS (58mm ou 80mm, zero float monetário)
    let normalized_width = if payload.width_mm <= 58 { 58 } else { 80 };
    let mut builder = EscPosBuilder::new(normalized_width);

    builder.align_center().bold(true).text_line(&company_name);

    if let Some(c) = cnpj.filter(|s| !s.trim().is_empty()) {
        builder.text_line(&format!("CNPJ: {}", c));
    }
    if let Some(p) = phone.filter(|s| !s.trim().is_empty()) {
        builder.text_line(&format!("Tel: {}", p));
    }

    let date_label = created_at.get(..10).unwrap_or(&created_at);

    builder
        .bold(false)
        .text_line("DOCUMENTO GERENCIAL NAO FISCAL")
        .divider()
        .align_left()
        .row(&format!("VENDA #{}", sale_number), date_label)
        .row("OPERADOR:", &cashier_name)
        .divider()
        .bold(true)
        .row("ITEM / QTD x UNIT", "TOTAL")
        .bold(false);

    for (name, qty, unit_price, total) in items {
        let left = format!("{} x {}", format_qty(qty), format_brl_cents(unit_price));
        let right = format_brl_cents(total);
        builder.text_line(&name).row(&left, &right);
    }

    builder.divider();

    if discount_cents > 0 {
        builder.row("Subtotal:", &format_brl_cents(subtotal_cents));
        builder.row("Desconto:", &format!("- {}", format_brl_cents(discount_cents)));
    }

    builder
        .bold(true)
        .row("TOTAL A PAGAR:", &format_brl_cents(total_cents))
        .bold(false)
        .divider()
        .text_line("PAGAMENTOS RECEBIDOS:");

    for (method, amount) in payments {
        let label = match method.as_str() {
            "cash" => "Dinheiro",
            "pix" => "Pix Instantaneo",
            "debit_card" => "Cartao de Debito",
            "credit_card" => "Cartao de Credito",
            "voucher" => "Voucher",
            "store_credit" => "Credito em Loja",
            _ => "Outro",
        };
        builder.row(label, &format_brl_cents(amount));
    }

    if change_cents > 0 {
        builder.row("Troco:", &format_brl_cents(change_cents));
    }

    builder.double_divider();

    if let Some(footer) = footer_receipt.filter(|s| !s.trim().is_empty()) {
        builder.align_center().text_line(&footer);
    } else {
        builder
            .align_center()
            .text_line("Obrigado pela preferencia! Volte sempre.");
    }

    if payload.open_drawer {
        builder.open_drawer();
    }

    builder.cut();

    let bytes = builder.build();
    send_raw_bytes_to_printer(
        &payload.printer_name,
        &format!("Konnexy PDV - Venda #{}", sale_number),
        &bytes,
    )?;

    Ok(true)
}

#[tauri::command]
pub fn trigger_cash_drawer(
    session: State<'_, SessionManager>,
    printer_name: String,
) -> Result<bool, String> {
    session.require_authenticated()?;
    let mut builder = EscPosBuilder::new(80);
    builder.open_drawer();
    let bytes = builder.build();

    send_raw_bytes_to_printer(&printer_name, "Konnexy PDV - Gaveta", &bytes)?;

    Ok(true)
}
