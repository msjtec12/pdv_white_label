use konnexy_pdv_core_lib::db::migrations::run_migrations;
use rusqlite::{params, Connection};
use std::time::Instant;

/// Valida desempenho das consultas críticas do SQLite sob volume comercial representativo:
/// 2.000 produtos + 500 vendas (1.000 itens + 500 pagamentos + 1.000 movimentações de estoque).
#[test]
fn test_p2_performance_under_representative_commercial_volume() {
    let mut conn = Connection::open_in_memory().expect("Falha ao abrir SQLite");
    run_migrations(&mut conn).expect("Falha ao executar migrations");

    // 1. Semear 2.000 produtos e 500 vendas em transação única (cenário de loja estabelecida)
    let tx = conn.transaction().unwrap();

    tx.execute(
        "INSERT INTO pos_sessions (id, terminal_id, user_id, opened_at, initial_cash_cents, status)
         VALUES ('sess-perf', 'T01', 'usr-admin-01', '2026-11-01T08:00:00Z', 20000, 'open')",
        [],
    )
    .unwrap();

    for i in 0..2000 {
        tx.execute(
            "INSERT INTO products (id, name, sku, barcode, unit_type, cost_price_cents, sale_price_cents, min_stock, current_stock, allow_fractional, active, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, 'UN', ?5, ?6, 5.0, 100.0, 0, 1, '2026-11-01T08:00:00Z', '2026-11-01T08:00:00Z')",
            params![
                format!("prod-{:04}", i),
                format!("Produto Comercial {:04}", i),
                format!("SKU-{:04}", i),
                format!("7890000{:06}", i),
                500 + (i % 500) * 10,
                1000 + (i % 500) * 20
            ],
        )
        .unwrap();
    }

    for s in 0..500 {
        let sale_id = format!("sale-{:04}", s);
        let day = 1 + (s % 28);
        let created_at = format!("2026-11-{:02}T14:30:00Z", day);
        let p1 = format!("prod-{:04}", s % 2000);
        let p2 = format!("prod-{:04}", (s * 7) % 2000);

        tx.execute(
            "INSERT INTO sales (id, session_id, cashier_id, sale_number, subtotal_cents, discount_cents, total_cents, change_cents, status, created_at)
             VALUES (?1, 'sess-perf', 'usr-admin-01', ?2, 3000, 0, 3000, 0, 'completed', ?3)",
            params![sale_id, s + 1, created_at],
        )
        .unwrap();

        for (idx, pid) in [p1, p2].iter().enumerate() {
            tx.execute(
                "INSERT INTO sale_items (id, sale_id, product_id, product_name, unit_price_cents, cost_price_cents, quantity, discount_cents, total_cents)
                 VALUES (?1, ?2, ?3, ?4, 1500, 800, 1.0, 0, 1500)",
                params![format!("si-{:04}-{}", s, idx), sale_id, pid, pid],
            )
            .unwrap();
        }

        tx.execute(
            "INSERT INTO sale_payments (id, sale_id, method, amount_cents, installments, created_at)
             VALUES (?1, ?2, ?3, 3000, 1, ?4)",
            params![
                format!("sp-{:04}", s),
                sale_id,
                if s % 2 == 0 { "pix" } else { "cash" },
                created_at
            ],
        )
        .unwrap();
    }
    tx.commit().unwrap();

    // 2. Benchmark: busca exata por código de barras (uso intenso no leitor USB)
    let t_barcode = Instant::now();
    let found_name: String = conn
        .query_row(
            "SELECT name FROM products WHERE barcode = '7890000001999' AND deleted_at IS NULL",
            [],
            |r| r.get(0),
        )
        .unwrap();
    let barcode_ms = t_barcode.elapsed().as_millis();
    assert_eq!(found_name, "Produto Comercial 1999");
    assert!(barcode_ms < 50, "Busca por barcode deve levar < 50ms, levou {}ms", barcode_ms);

    // 3. Benchmark: listagem ordenada de 2.000 produtos ativos
    let t_list = Instant::now();
    let count: usize = {
        let mut stmt = conn
            .prepare("SELECT id, name, sale_price_cents, current_stock FROM products WHERE deleted_at IS NULL AND active = 1 ORDER BY name ASC")
            .unwrap();
        stmt.query_map([], |r| r.get::<_, String>(0))
            .unwrap()
            .count()
    };
    let list_ms = t_list.elapsed().as_millis();
    assert_eq!(count, 2000);
    assert!(list_ms < 250, "Listagem de 2.000 produtos deve levar < 250ms, levou {}ms", list_ms);

    // 4. Benchmark: relatório financeiro/CMV agregado de 500 vendas + 1.000 itens
    let t_report = Instant::now();
    let (sales_count, net_sales): (i64, i64) = conn
        .query_row(
            "SELECT COUNT(id), COALESCE(SUM(total_cents), 0)
             FROM sales
             WHERE status = 'completed' AND created_at BETWEEN '2026-11-01' AND '2026-12-01'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap();
    let report_ms = t_report.elapsed().as_millis();
    assert_eq!(sales_count, 500);
    assert_eq!(net_sales, 1_500_000);
    assert!(report_ms < 150, "Relatório de vendas (500 registros) deve levar < 150ms, levou {}ms", report_ms);

    // 5. Benchmark: Curva ABC (Top 10 produtos por faturamento)
    let t_abc = Instant::now();
    let top_rows: usize = {
        let mut stmt = conn
            .prepare(
                "SELECT si.product_id, SUM(si.quantity), SUM(si.total_cents)
                 FROM sale_items si
                 JOIN sales s ON si.sale_id = s.id
                 WHERE s.status = 'completed'
                 GROUP BY si.product_id
                 ORDER BY SUM(si.total_cents) DESC
                 LIMIT 10",
            )
            .unwrap();
        stmt.query_map([], |r| r.get::<_, String>(0))
            .unwrap()
            .count()
    };
    let abc_ms = t_abc.elapsed().as_millis();
    assert_eq!(top_rows, 10);
    assert!(abc_ms < 200, "Relatório Curva ABC deve levar < 200ms, levou {}ms", abc_ms);

    // 6. Verificar EXPLAIN QUERY PLAN usando índice composto idx_sales_status_created
    let plan: String = conn
        .query_row(
            "EXPLAIN QUERY PLAN SELECT COUNT(id) FROM sales WHERE status = 'completed' AND created_at BETWEEN '2026-11-01' AND '2026-12-01'",
            [],
            |r| r.get::<_, String>(3),
        )
        .unwrap();
    assert!(
        plan.contains("idx_sales_status_created"),
        "Consulta de vendas por período deve usar índice composto, plano obtido: {}",
        plan
    );
}
