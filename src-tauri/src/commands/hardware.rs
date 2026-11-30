use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::State;
use crate::db::DatabaseManager;
use crate::hardware::EscPosBuilder;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrinterInfo {
    pub name: String,
    pub is_default: bool,
    pub printer_type: String, // "usb", "spooler", "serial", "virtual"
}

#[derive(Debug, Deserialize)]
pub struct PrintSalePayload {
    pub sale_id: String,
    pub printer_name: String,
    pub width_mm: u32,
    pub open_drawer: bool,
}

#[tauri::command]
pub fn list_system_printers() -> Result<Vec<PrinterInfo>, String> {
    // Retorna impressoras instaladas e perfis padrão de homologação
    let printers = vec![
        PrinterInfo {
            name: "Impressora Térmica 80mm (ESC/POS)".to_string(),
            is_default: true,
            printer_type: "usb".to_string(),
        },
        PrinterInfo {
            name: "Impressora Térmica 58mm (ESC/POS)".to_string(),
            is_default: false,
            printer_type: "usb".to_string(),
        },
        PrinterInfo {
            name: "Microsoft Print to PDF".to_string(),
            is_default: false,
            printer_type: "spooler".to_string(),
        },
        PrinterInfo {
            name: "Emulador Spooler Local (Arquivo / Diag)".to_string(),
            is_default: false,
            printer_type: "virtual".to_string(),
        },
    ];

    Ok(printers)
}

#[tauri::command]
pub fn test_printer(_printer_name: String, width_mm: u32) -> Result<bool, String> {
    let mut builder = EscPosBuilder::new(width_mm);

    builder
        .align_center()
        .bold(true)
        .text_line("KONNEXY PDV CORE")
        .text_line("DIAGNOSTICO DE IMPRESSORA")
        .bold(false)
        .text_line(&format!("Largura: {} mm", width_mm))
        .divider()
        .align_left()
        .text_line("Alinhamento: Esquerda")
        .align_center()
        .text_line("Alinhamento: Centro")
        .align_right()
        .text_line("Alinhamento: Direita")
        .align_left()
        .divider()
        .row("TESTE COLUNAS", "100% OK")
        .row("TEXTO NORMAL", "R$ 10,00")
        .bold(true)
        .row("TEXTO NEGRITO", "R$ 99,90")
        .bold(false)
        .double_divider()
        .align_center()
        .text_line("COMANDO DE CORTE E GAVETA")
        .open_drawer()
        .cut();

    let bytes = builder.build();

    // Gravar em spool local temporário para auditoria de saída física
    let spool_dir = PathBuf::from("./data/spool");
    fs::create_dir_all(&spool_dir).map_err(|e| e.to_string())?;
    let spool_file = spool_dir.join(format!("test_print_{}.bin", chrono::Utc::now().timestamp()));
    fs::write(spool_file, bytes).map_err(|e| e.to_string())?;

    Err("Saída gerada apenas para diagnóstico. Impressão física ainda não implementada.".to_string())
}

#[tauri::command]
pub fn print_sale_receipt(
    db: State<'_, DatabaseManager>,
    payload: PrintSalePayload,
) -> Result<bool, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    // 1. Obter dados da empresa (White Label)
    let (company_name, cnpj, phone, footer_receipt): (String, Option<String>, Option<String>, Option<String>) = conn
        .query_row(
            "SELECT company_name, cnpj, phone, receipt_footer FROM company_settings LIMIT 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .unwrap_or_else(|_| ("Konnexy Automação Comercial".to_string(), None, None, None));

    // 2. Obter dados da venda
    let (sale_number, subtotal_cents, discount_cents, total_cents, change_cents, created_at, cashier_id): (
        i64, i64, i64, i64, i64, String, String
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

    // 3. Obter itens da venda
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

    // 4. Obter pagamentos da venda
    let mut pmt_stmt = conn
        .prepare("SELECT method, amount_cents FROM sale_payments WHERE sale_id = ?1")
        .map_err(|e| e.to_string())?;

    let payments: Vec<(String, i64)> = pmt_stmt
        .query_map(params![payload.sale_id], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .collect();

    // 5. Montar comprovante ESC/POS
    let mut builder = EscPosBuilder::new(payload.width_mm);

    builder
        .align_center()
        .bold(true)
        .text_line(&company_name);

    if let Some(c) = cnpj {
        builder.text_line(&format!("CNPJ: {}", c));
    }
    if let Some(p) = phone {
        builder.text_line(&format!("Tel: {}", p));
    }

    builder
        .bold(false)
        .text_line("DOCUMENTO GERENCIAL NAO FISCAL")
        .divider()
        .align_left()
        .row(&format!("VENDA #{}", sale_number), &format!("{}", &created_at[..10]))
        .row("OPERADOR:", &cashier_name)
        .divider()
        .bold(true)
        .row("ITEM / QTD x UNIT", "TOTAL")
        .bold(false);

    for (name, qty, unit_price, total) in items {
        let left = format!("{} x R$ {:.2}", qty, unit_price as f64 / 100.0);
        let right = format!("R$ {:.2}", total as f64 / 100.0);
        builder.text_line(&name).row(&left, &right);
    }

    builder.divider();

    if discount_cents > 0 {
        builder.row("Subtotal:", &format!("R$ {:.2}", subtotal_cents as f64 / 100.0));
        builder.row("Desconto:", &format!("- R$ {:.2}", discount_cents as f64 / 100.0));
    }

    builder
        .bold(true)
        .row("TOTAL A PAGAR:", &format!("R$ {:.2}", total_cents as f64 / 100.0))
        .bold(false)
        .divider()
        .text_line("PAGAMENTOS RECEBIDOS:");

    for (method, amount) in payments {
        let label = match method.as_str() {
            "cash" => "Dinheiro",
            "pix" => "Pix Instantaneo",
            "debit_card" => "Cartao de Debito",
            "credit_card" => "Cartao de Credito",
            _ => "Outro",
        };
        builder.row(label, &format!("R$ {:.2}", amount as f64 / 100.0));
    }

    if change_cents > 0 {
        builder.row("Troco:", &format!("R$ {:.2}", change_cents as f64 / 100.0));
    }

    builder.double_divider();

    if let Some(footer) = footer_receipt {
        builder.align_center().text_line(&footer);
    } else {
        builder.align_center().text_line("Obrigado pela preferencia! Volte sempre.");
    }

    if payload.open_drawer {
        builder.open_drawer();
    }

    builder.cut();

    let bytes = builder.build();

    // Gravar em spool local
    let spool_dir = PathBuf::from("./data/spool");
    fs::create_dir_all(&spool_dir).map_err(|e| e.to_string())?;
    let spool_file = spool_dir.join(format!("receipt_sale_{}.bin", sale_number));
    fs::write(spool_file, bytes).map_err(|e| e.to_string())?;

    Err("Saída gerada apenas para diagnóstico. Impressão física ainda não implementada.".to_string())
}

#[tauri::command]
pub fn trigger_cash_drawer(_printer_name: String) -> Result<bool, String> {
    let mut builder = EscPosBuilder::new(80);
    builder.open_drawer();
    let bytes = builder.build();

    let spool_dir = PathBuf::from("./data/spool");
    fs::create_dir_all(&spool_dir).map_err(|e| e.to_string())?;
    let spool_file = spool_dir.join(format!("drawer_pulse_{}.bin", chrono::Utc::now().timestamp()));
    fs::write(spool_file, bytes).map_err(|e| e.to_string())?;

    Err("Saída gerada apenas para diagnóstico. Impressão física ainda não implementada.".to_string())
}
