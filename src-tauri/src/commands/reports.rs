use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use tauri::State;

use crate::auth::session::SessionManager;
use crate::db::DatabaseManager;

#[derive(Debug, Serialize, Deserialize)]
pub struct PaymentMethodBreakdown {
    pub method: String,
    pub count: i64,
    pub total_cents: i64,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SalesReportSummary {
    pub period_start: String,
    pub period_end: String,
    pub sales_count: i64,
    pub gross_sales_cents: i64,
    pub total_discount_cents: i64,
    pub net_sales_cents: i64,
    pub cost_of_goods_cents: i64,
    pub gross_profit_cents: i64,
    pub gross_margin_percent: f64,
    pub payments_by_method: Vec<PaymentMethodBreakdown>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct TopProductReportItem {
    pub product_id: String,
    pub product_name: String,
    pub quantity_sold: f64,
    pub total_revenue_cents: i64,
    pub percentage_of_revenue: f64,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct CashFlowReportItem {
    pub date: String,
    pub inflows_cents: i64,
    pub outflows_cents: i64,
    pub net_cents: i64,
}

#[tauri::command]
pub fn get_sales_report(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    start_date: Option<String>,
    end_date: Option<String>,
) -> Result<SalesReportSummary, String> {
    // Relatórios históricos NUNCA são bloqueados por licença
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let p_start = start_date.unwrap_or_else(|| {
        (chrono::Local::now() - chrono::Duration::days(30))
            .format("%Y-%m-%d 00:00:00")
            .to_string()
    });
    let p_end = end_date.unwrap_or_else(|| {
        chrono::Local::now()
            .format("%Y-%m-%d 23:59:59")
            .to_string()
    });

    // 1. Totais de vendas concluídas no período
    let (sales_count, gross_sales, total_discounts, net_sales): (i64, i64, i64, i64) = conn
        .query_row(
            "SELECT COUNT(id), 
                    COALESCE(SUM(subtotal_cents), 0), 
                    COALESCE(SUM(discount_cents), 0), 
                    COALESCE(SUM(total_cents), 0)
             FROM sales
             WHERE status = 'completed' AND created_at BETWEEN ?1 AND ?2",
            rusqlite::params![p_start, p_end],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .map_err(|e| e.to_string())?;

    // 2. Custo das mercadorias vendidas (CMV / COGS)
    let cost_of_goods: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(si.cost_price_cents * si.quantity), 0)
             FROM sale_items si
             JOIN sales s ON si.sale_id = s.id
             WHERE s.status = 'completed' AND s.created_at BETWEEN ?1 AND ?2",
            rusqlite::params![p_start, p_end],
            |r| {
                let val: f64 = r.get(0)?;
                Ok(val.round() as i64)
            },
        )
        .map_err(|e| e.to_string())?;

    let gross_profit = net_sales - cost_of_goods;
    let gross_margin_percent = if net_sales > 0 {
        ((gross_profit as f64) / (net_sales as f64)) * 100.0
    } else {
        0.0
    };

    // 3. Distribuição de pagamentos
    let mut pay_stmt = conn
        .prepare(
            "SELECT sp.method, COUNT(sp.id), COALESCE(SUM(sp.amount_cents), 0)
             FROM sale_payments sp
             JOIN sales s ON sp.sale_id = s.id
             WHERE s.status = 'completed' AND s.created_at BETWEEN ?1 AND ?2
             GROUP BY sp.method
             ORDER BY SUM(sp.amount_cents) DESC",
        )
        .map_err(|e| e.to_string())?;

    let pay_rows = pay_stmt
        .query_map(rusqlite::params![p_start, p_end], |r| {
            Ok(PaymentMethodBreakdown {
                method: r.get(0)?,
                count: r.get(1)?,
                total_cents: r.get(2)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let payments_by_method = pay_rows.filter_map(Result::ok).collect();

    Ok(SalesReportSummary {
        period_start: p_start,
        period_end: p_end,
        sales_count,
        gross_sales_cents: gross_sales,
        total_discount_cents: total_discounts,
        net_sales_cents: net_sales,
        cost_of_goods_cents: cost_of_goods,
        gross_profit_cents: gross_profit,
        gross_margin_percent,
        payments_by_method,
    })
}

#[tauri::command]
pub fn get_top_products_report(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    limit: Option<i64>,
) -> Result<Vec<TopProductReportItem>, String> {
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let lim = limit.unwrap_or(10).clamp(1, 200);

    let total_revenue: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(si.total_cents), 0) 
             FROM sale_items si
             JOIN sales s ON si.sale_id = s.id
             WHERE s.status = 'completed'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let mut stmt = conn
        .prepare(
            "SELECT si.product_id, si.product_name, SUM(si.quantity), SUM(si.total_cents)
             FROM sale_items si
             JOIN sales s ON si.sale_id = s.id
             WHERE s.status = 'completed'
             GROUP BY si.product_id, si.product_name
             ORDER BY SUM(si.total_cents) DESC
             LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([lim], |r| {
            let p_id: String = r.get(0)?;
            let p_name: String = r.get(1)?;
            let qty: f64 = r.get(2)?;
            let rev: i64 = r.get(3)?;
            let pct = if total_revenue > 0 {
                ((rev as f64) / (total_revenue as f64)) * 100.0
            } else {
                0.0
            };

            Ok(TopProductReportItem {
                product_id: p_id,
                product_name: p_name,
                quantity_sold: qty,
                total_revenue_cents: rev,
                percentage_of_revenue: pct,
            })
        })
        .map_err(|e| e.to_string())?;

    Ok(rows.filter_map(Result::ok).collect())
}

#[tauri::command]
pub fn get_cash_flow_report(
    db: State<'_, DatabaseManager>,
    session: State<'_, SessionManager>,
    days: Option<i64>,
) -> Result<Vec<CashFlowReportItem>, String> {
    session.require_authenticated()?;
    let conn = db.conn.lock().map_err(|e| e.to_string())?;

    let num_days = days.unwrap_or(14).clamp(1, 365);
    let mut result_map: HashMap<String, (i64, i64)> = HashMap::new();

    let now = chrono::Local::now();
    for i in (0..num_days).rev() {
        let d = (now - chrono::Duration::days(i)).format("%Y-%m-%d").to_string();
        result_map.insert(d, (0, 0));
    }

    // 1. Entradas por vendas (subtotal por dia)
    {
        let mut sales_stmt = conn
            .prepare(
                "SELECT substr(created_at, 1, 10) as sale_day, COALESCE(SUM(total_cents), 0)
                 FROM sales
                 WHERE status = 'completed'
                 GROUP BY sale_day",
            )
            .map_err(|e| e.to_string())?;

        let rows = sales_stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
            .map_err(|e| e.to_string())?;

        for r in rows.flatten() {
            if let Some(entry) = result_map.get_mut(&r.0) {
                entry.0 += r.1;
            }
        }
    }

    // 2. Entradas por contas a receber recebidas
    {
        let mut rec_stmt = conn
            .prepare(
                "SELECT substr(received_at, 1, 10) as rec_day, COALESCE(SUM(received_amount_cents), 0)
                 FROM accounts_receivable
                 WHERE status = 'received' AND received_at IS NOT NULL
                 GROUP BY rec_day",
            )
            .map_err(|e| e.to_string())?;

        let rows = rec_stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
            .map_err(|e| e.to_string())?;

        for r in rows.flatten() {
            if let Some(entry) = result_map.get_mut(&r.0) {
                entry.0 += r.1;
            }
        }
    }

    // 3. Saídas por contas a pagar pagas
    {
        let mut pay_stmt = conn
            .prepare(
                "SELECT substr(paid_at, 1, 10) as pay_day, COALESCE(SUM(paid_amount_cents), 0)
                 FROM accounts_payable
                 WHERE status = 'paid' AND paid_at IS NOT NULL
                 GROUP BY pay_day",
            )
            .map_err(|e| e.to_string())?;

        let rows = pay_stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
            .map_err(|e| e.to_string())?;

        for r in rows.flatten() {
            if let Some(entry) = result_map.get_mut(&r.0) {
                entry.1 += r.1;
            }
        }
    }

    // 4. Saídas por sangrias de caixa
    {
        let mut bleed_stmt = conn
            .prepare(
                "SELECT substr(created_at, 1, 10) as bleed_day, COALESCE(SUM(amount_cents), 0)
                 FROM cash_movements
                 WHERE type = 'bleed'
                 GROUP BY bleed_day",
            )
            .map_err(|e| e.to_string())?;

        let rows = bleed_stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
            .map_err(|e| e.to_string())?;

        for r in rows.flatten() {
            if let Some(entry) = result_map.get_mut(&r.0) {
                entry.1 += r.1;
            }
        }
    }

    let mut items: Vec<CashFlowReportItem> = result_map
        .into_iter()
        .map(|(date, (inflow, outflow))| CashFlowReportItem {
            date,
            inflows_cents: inflow,
            outflows_cents: outflow,
            net_cents: inflow - outflow,
        })
        .collect();

    items.sort_by(|a, b| a.date.cmp(&b.date));

    Ok(items)
}
