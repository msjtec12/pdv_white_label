use konnexy_pdv_core_lib::db::migrations::run_migrations;
use rusqlite::Connection;

#[test]
fn test_phase4_schema_and_operations() {
    let mut conn = Connection::open_in_memory().expect("Falha ao abrir SQLite em memória");
    run_migrations(&mut conn).expect("Falha ao executar migrations");

    // 1. Inserir Cliente
    conn.execute(
        "INSERT INTO customers (id, name, cpf_cnpj, email, phone, loyalty_points, credit_balance_cents, created_at, updated_at)
         VALUES ('cli-01', 'Cliente Teste', '123.456.789-00', 'cliente@teste.com', '1199999999', 50, 2000, datetime('now'), datetime('now'))",
        [],
    ).expect("Erro ao inserir cliente");

    let count: i64 = conn.query_row("SELECT COUNT(*) FROM customers", [], |r| r.get(0)).unwrap();
    assert_eq!(count, 1);

    // 2. Inserir Fornecedor
    conn.execute(
        "INSERT INTO suppliers (id, name, company_name, cnpj, active, created_at, updated_at)
         VALUES ('sup-01', 'Fornecedor Alpha', 'Alpha Distribuidora LTDA', '12.345.678/0001-90', 1, datetime('now'), datetime('now'))",
        [],
    ).expect("Erro ao inserir fornecedor");

    let sup_count: i64 = conn.query_row("SELECT COUNT(*) FROM suppliers", [], |r| r.get(0)).unwrap();
    assert_eq!(sup_count, 1);

    // 3. Inserir Produto para Compra
    conn.execute(
        "INSERT INTO products (id, name, unit_type, cost_price_cents, sale_price_cents, current_stock, active, created_at, updated_at)
         VALUES ('prd-01', 'Arroz 5kg', 'UN', 1500, 2500, 10.0, 1, datetime('now'), datetime('now'))",
        [],
    ).expect("Erro ao inserir produto");

    // 4. Inserir Compra e Itens
    conn.execute(
        "INSERT INTO purchases (id, purchase_number, supplier_id, invoice_number, total_cents, status, created_at)
         VALUES ('pur-01', 1, 'sup-01', 'NF-1001', 15000, 'pending', datetime('now'))",
        [],
    ).expect("Erro ao inserir compra");

    conn.execute(
        "INSERT INTO purchase_items (id, purchase_id, product_id, quantity, unit_cost_cents, total_cents)
         VALUES ('pit-01', 'pur-01', 'prd-01', 10.0, 1500, 15000)",
        [],
    ).expect("Erro ao inserir item de compra");

    // 5. Inserir Contas a Pagar e Receber
    conn.execute(
        "INSERT INTO accounts_payable (id, description, supplier_id, category_id, purchase_id, amount_cents, due_date, status, created_at)
         VALUES ('pay-01', 'Compra #1 - NF 1001', 'sup-01', 'cat-fin-03', 'pur-01', 15000, '2026-12-30', 'pending', datetime('now'))",
        [],
    ).expect("Erro ao inserir conta a pagar");

    conn.execute(
        "INSERT INTO accounts_receivable (id, description, customer_id, amount_cents, due_date, status, created_at)
         VALUES ('rec-01', 'Venda a Prazo #1', 'cli-01', 5000, '2026-12-25', 'pending', datetime('now'))",
        [],
    ).expect("Erro ao inserir conta a receber");

    let pay_total: i64 = conn.query_row("SELECT SUM(amount_cents) FROM accounts_payable", [], |r| r.get(0)).unwrap();
    assert_eq!(pay_total, 15000);

    let rec_total: i64 = conn.query_row("SELECT SUM(amount_cents) FROM accounts_receivable", [], |r| r.get(0)).unwrap();
    assert_eq!(rec_total, 5000);
}
