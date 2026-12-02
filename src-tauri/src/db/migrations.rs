use rusqlite::{Connection, Result};

pub fn run_migrations(conn: &mut Connection) -> Result<()> {
    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY NOT NULL,
            applied_at TEXT NOT NULL
        );
        "
    )?;

    let current_version: i64 = conn.query_row(
        "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
        [],
        |row| row.get(0),
    ).unwrap_or(0);

    if current_version < 1 {
        let tx = conn.transaction()?;

        tx.execute_batch(
            "
            -- 1. Configurações da Empresa e White Label
            CREATE TABLE IF NOT EXISTS company_settings (
                id TEXT PRIMARY KEY NOT NULL,
                app_name TEXT NOT NULL,
                company_name TEXT NOT NULL,
                trade_name TEXT,
                cnpj TEXT,
                ie TEXT,
                phone TEXT,
                email TEXT,
                address_street TEXT,
                address_number TEXT,
                address_neighborhood TEXT,
                address_city TEXT,
                address_state TEXT,
                address_zip TEXT,
                receipt_footer TEXT,
                primary_color TEXT NOT NULL DEFAULT '#0284c7',
                accent_color TEXT NOT NULL DEFAULT '#0ea5e9',
                logo_base64 TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            -- 2. Flags de Módulos White Label
            CREATE TABLE IF NOT EXISTS module_flags (
                module_key TEXT PRIMARY KEY NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 1,
                updated_at TEXT NOT NULL
            );

            -- 3. Usuários e Operadores
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY NOT NULL,
                name TEXT NOT NULL,
                username TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL CHECK(role IN ('admin', 'manager', 'cashier', 'operator')),
                pin_code TEXT,
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                deleted_at TEXT
            );

            -- 4. Permissões Granulares
            CREATE TABLE IF NOT EXISTS permissions (
                id TEXT PRIMARY KEY NOT NULL,
                user_id TEXT NOT NULL,
                permission_key TEXT NOT NULL,
                granted INTEGER NOT NULL DEFAULT 1,
                FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            -- 5. Categorias
            CREATE TABLE IF NOT EXISTS categories (
                id TEXT PRIMARY KEY NOT NULL,
                name TEXT NOT NULL,
                color_hex TEXT,
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                deleted_at TEXT
            );

            -- 6. Produtos
            CREATE TABLE IF NOT EXISTS products (
                id TEXT PRIMARY KEY NOT NULL,
                category_id TEXT,
                name TEXT NOT NULL,
                description TEXT,
                sku TEXT UNIQUE,
                barcode TEXT UNIQUE,
                unit_type TEXT NOT NULL DEFAULT 'UN',
                cost_price_cents INTEGER NOT NULL DEFAULT 0,
                sale_price_cents INTEGER NOT NULL DEFAULT 0,
                min_stock REAL NOT NULL DEFAULT 0,
                current_stock REAL NOT NULL DEFAULT 0,
                allow_fractional INTEGER NOT NULL DEFAULT 0,
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                deleted_at TEXT,
                FOREIGN KEY(category_id) REFERENCES categories(id) ON DELETE SET NULL
            );

            -- 7. Sessões de Caixa
            CREATE TABLE IF NOT EXISTS pos_sessions (
                id TEXT PRIMARY KEY NOT NULL,
                terminal_id TEXT NOT NULL,
                user_id TEXT NOT NULL,
                opened_at TEXT NOT NULL,
                closed_at TEXT,
                initial_cash_cents INTEGER NOT NULL DEFAULT 0,
                final_cash_calculated_cents INTEGER,
                final_cash_counted_cents INTEGER,
                status TEXT NOT NULL CHECK(status IN ('open', 'closed')),
                notes TEXT,
                FOREIGN KEY(user_id) REFERENCES users(id)
            );

            -- 8. Movimentações de Caixa
            CREATE TABLE IF NOT EXISTS cash_movements (
                id TEXT PRIMARY KEY NOT NULL,
                session_id TEXT NOT NULL,
                user_id TEXT NOT NULL,
                type TEXT NOT NULL CHECK(type IN ('supply', 'bleed')),
                amount_cents INTEGER NOT NULL,
                reason TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY(session_id) REFERENCES pos_sessions(id),
                FOREIGN KEY(user_id) REFERENCES users(id)
            );

            -- 9. Vendas
            CREATE TABLE IF NOT EXISTS sales (
                id TEXT PRIMARY KEY NOT NULL,
                session_id TEXT NOT NULL,
                cashier_id TEXT NOT NULL,
                customer_id TEXT,
                sale_number INTEGER NOT NULL,
                subtotal_cents INTEGER NOT NULL,
                discount_cents INTEGER NOT NULL DEFAULT 0,
                total_cents INTEGER NOT NULL,
                change_cents INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL CHECK(status IN ('completed', 'canceled', 'suspended', 'refunded')),
                notes TEXT,
                created_at TEXT NOT NULL,
                canceled_at TEXT,
                cancel_reason TEXT,
                canceled_by_user_id TEXT,
                FOREIGN KEY(session_id) REFERENCES pos_sessions(id),
                FOREIGN KEY(cashier_id) REFERENCES users(id),
                FOREIGN KEY(canceled_by_user_id) REFERENCES users(id)
            );

            -- 10. Itens de Venda
            CREATE TABLE IF NOT EXISTS sale_items (
                id TEXT PRIMARY KEY NOT NULL,
                sale_id TEXT NOT NULL,
                product_id TEXT NOT NULL,
                product_name TEXT NOT NULL,
                unit_price_cents INTEGER NOT NULL,
                cost_price_cents INTEGER NOT NULL DEFAULT 0,
                quantity REAL NOT NULL,
                discount_cents INTEGER NOT NULL DEFAULT 0,
                total_cents INTEGER NOT NULL,
                FOREIGN KEY(sale_id) REFERENCES sales(id) ON DELETE CASCADE,
                FOREIGN KEY(product_id) REFERENCES products(id)
            );

            -- 11. Pagamentos de Venda
            CREATE TABLE IF NOT EXISTS sale_payments (
                id TEXT PRIMARY KEY NOT NULL,
                sale_id TEXT NOT NULL,
                method TEXT NOT NULL CHECK(method IN ('cash', 'pix', 'debit_card', 'credit_card', 'store_credit', 'voucher')),
                amount_cents INTEGER NOT NULL,
                installments INTEGER NOT NULL DEFAULT 1,
                reference_code TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY(sale_id) REFERENCES sales(id) ON DELETE CASCADE
            );

            -- 12. Movimentações de Estoque Auditáveis
            CREATE TABLE IF NOT EXISTS stock_movements (
                id TEXT PRIMARY KEY NOT NULL,
                product_id TEXT NOT NULL,
                sale_id TEXT,
                type TEXT NOT NULL CHECK(type IN ('sale', 'purchase', 'adjustment_positive', 'adjustment_negative', 'return', 'cancel_sale')),
                quantity REAL NOT NULL,
                previous_stock REAL NOT NULL,
                new_stock REAL NOT NULL,
                reason TEXT,
                user_id TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY(product_id) REFERENCES products(id),
                FOREIGN KEY(sale_id) REFERENCES sales(id),
                FOREIGN KEY(user_id) REFERENCES users(id)
            );

            -- 13. Fila Persistente de Sincronização
            CREATE TABLE IF NOT EXISTS sync_queue (
                id TEXT PRIMARY KEY NOT NULL,
                entity_name TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                operation TEXT NOT NULL CHECK(operation IN ('INSERT', 'UPDATE', 'DELETE')),
                payload_json TEXT NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                last_error TEXT,
                status TEXT NOT NULL CHECK(status IN ('pending', 'processing', 'completed', 'failed')),
                created_at TEXT NOT NULL,
                processed_at TEXT
            );

            -- 14. Logs de Auditoria do Sistema
            CREATE TABLE IF NOT EXISTS audit_logs (
                id TEXT PRIMARY KEY NOT NULL,
                user_id TEXT,
                action TEXT NOT NULL,
                entity_name TEXT,
                entity_id TEXT,
                details_json TEXT,
                ip_or_terminal TEXT,
                created_at TEXT NOT NULL
            );

            -- Índices
            CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
            CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku);
            CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
            CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at);
            CREATE INDEX IF NOT EXISTS idx_sales_session ON sales(session_id);
            CREATE INDEX IF NOT EXISTS idx_stock_movements_prod ON stock_movements(product_id);
            CREATE INDEX IF NOT EXISTS idx_sync_queue_status ON sync_queue(status, created_at);

            -- Registro da Versão 1
            INSERT INTO schema_migrations (version, applied_at)
            VALUES (1, datetime('now'));
            "
        )?;

        tx.commit()?;
    }

    if current_version < 2 {
        let tx = conn.transaction()?;

        tx.execute_batch(
            "
            -- 15. Tabela de Variantes de Produtos
            CREATE TABLE IF NOT EXISTS product_variants (
                id TEXT PRIMARY KEY NOT NULL,
                product_id TEXT NOT NULL,
                name TEXT NOT NULL,
                sku TEXT UNIQUE,
                barcode TEXT UNIQUE,
                cost_price_cents INTEGER,
                sale_price_cents INTEGER,
                current_stock REAL NOT NULL DEFAULT 0,
                min_stock REAL NOT NULL DEFAULT 0,
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                deleted_at TEXT,
                FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_product_variants_prod ON product_variants(product_id);
            CREATE INDEX IF NOT EXISTS idx_product_variants_barcode ON product_variants(barcode);
            CREATE INDEX IF NOT EXISTS idx_product_variants_sku ON product_variants(sku);

            -- Usuário Administrador Inicial do Sistema (admin / admin123, PIN 1234)
            -- Hash no formato sha256$iterations$salt$digest
            INSERT OR IGNORE INTO users (id, name, username, password_hash, role, pin_code, active, created_at, updated_at)
            VALUES (
                'usr-admin-01',
                'Administrador do Sistema',
                'admin',
                'sha256$1000$konnexy_salt_seed_2026$fa14d33145705179267e0a7157d06d7632062db7419c157860121ab78fee74df',
                'admin',
                '1234',
                1,
                datetime('now'),
                datetime('now')
            );

            -- Permissões Totais para o Administrador Inicial
            INSERT OR IGNORE INTO permissions (id, user_id, permission_key, granted)
            VALUES 
                ('prm-01', 'usr-admin-01', 'pos.apply_discount', 1),
                ('prm-02', 'usr-admin-01', 'pos.cancel_item', 1),
                ('prm-03', 'usr-admin-01', 'pos.cancel_sale', 1),
                ('prm-04', 'usr-admin-01', 'pos.bleed_cash', 1),
                ('prm-05', 'usr-admin-01', 'pos.supply_cash', 1),
                ('prm-06', 'usr-admin-01', 'inventory.adjust', 1),
                ('prm-07', 'usr-admin-01', 'inventory.view_cost', 1),
                ('prm-08', 'usr-admin-01', 'financial.view_profit', 1),
                ('prm-09', 'usr-admin-01', 'users.manage', 1),
                ('prm-10', 'usr-admin-01', 'settings.manage', 1);

            -- Registro da Versão 2
            INSERT INTO schema_migrations (version, applied_at)
            VALUES (2, datetime('now'));
            "
        )?;

        tx.commit()?;
    }

    if current_version < 3 {
        let tx = conn.transaction()?;

        tx.execute_batch(
            "
            -- 16. Clientes e Fidelização (CRM)
            CREATE TABLE IF NOT EXISTS customers (
                id TEXT PRIMARY KEY NOT NULL,
                name TEXT NOT NULL,
                cpf_cnpj TEXT UNIQUE,
                email TEXT,
                phone TEXT,
                address TEXT,
                loyalty_points INTEGER NOT NULL DEFAULT 0,
                credit_balance_cents INTEGER NOT NULL DEFAULT 0,
                notes TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                deleted_at TEXT
            );

            CREATE INDEX IF NOT EXISTS idx_customers_cpf_cnpj ON customers(cpf_cnpj);
            CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);

            -- 17. Fornecedores
            CREATE TABLE IF NOT EXISTS suppliers (
                id TEXT PRIMARY KEY NOT NULL,
                name TEXT NOT NULL,
                company_name TEXT,
                cnpj TEXT UNIQUE,
                contact_name TEXT,
                email TEXT,
                phone TEXT,
                address TEXT,
                notes TEXT,
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                deleted_at TEXT
            );

            CREATE INDEX IF NOT EXISTS idx_suppliers_cnpj ON suppliers(cnpj);
            CREATE INDEX IF NOT EXISTS idx_suppliers_name ON suppliers(name);

            -- 18. Compras / Entrada de Mercadorias
            CREATE TABLE IF NOT EXISTS purchases (
                id TEXT PRIMARY KEY NOT NULL,
                purchase_number INTEGER NOT NULL,
                supplier_id TEXT,
                invoice_number TEXT,
                total_cents INTEGER NOT NULL,
                status TEXT NOT NULL CHECK(status IN ('pending', 'received', 'canceled')),
                notes TEXT,
                created_at TEXT NOT NULL,
                received_at TEXT,
                FOREIGN KEY(supplier_id) REFERENCES suppliers(id)
            );

            CREATE INDEX IF NOT EXISTS idx_purchases_created ON purchases(created_at);
            CREATE INDEX IF NOT EXISTS idx_purchases_supplier ON purchases(supplier_id);

            -- 19. Itens da Compra
            CREATE TABLE IF NOT EXISTS purchase_items (
                id TEXT PRIMARY KEY NOT NULL,
                purchase_id TEXT NOT NULL,
                product_id TEXT NOT NULL,
                quantity REAL NOT NULL,
                unit_cost_cents INTEGER NOT NULL,
                total_cents INTEGER NOT NULL,
                FOREIGN KEY(purchase_id) REFERENCES purchases(id) ON DELETE CASCADE,
                FOREIGN KEY(product_id) REFERENCES products(id)
            );

            -- 20. Categorias Financeiras (Plano de Contas)
            CREATE TABLE IF NOT EXISTS financial_categories (
                id TEXT PRIMARY KEY NOT NULL,
                name TEXT NOT NULL,
                type TEXT NOT NULL CHECK(type IN ('income', 'expense')),
                color_hex TEXT
            );

            INSERT OR IGNORE INTO financial_categories (id, name, type, color_hex)
            VALUES 
                ('cat-fin-01', 'Vendas de Produtos', 'income', '#10b981'),
                ('cat-fin-02', 'Outras Receitas', 'income', '#06b6d4'),
                ('cat-fin-03', 'Fornecedores de Mercadorias', 'expense', '#f59e0b'),
                ('cat-fin-04', 'Aluguel e Condomínio', 'expense', '#ef4444'),
                ('cat-fin-05', 'Energia, Água e Internet', 'expense', '#8b5cf6'),
                ('cat-fin-06', 'Folha e Pró-labore', 'expense', '#ec4899'),
                ('cat-fin-07', 'Manutenção e Equipamentos', 'expense', '#64748b'),
                ('cat-fin-08', 'Impostos e Taxas', 'expense', '#dc2626');

            -- 21. Contas a Pagar
            CREATE TABLE IF NOT EXISTS accounts_payable (
                id TEXT PRIMARY KEY NOT NULL,
                description TEXT NOT NULL,
                supplier_id TEXT,
                category_id TEXT,
                purchase_id TEXT,
                amount_cents INTEGER NOT NULL,
                due_date TEXT NOT NULL,
                paid_amount_cents INTEGER NOT NULL DEFAULT 0,
                paid_at TEXT,
                status TEXT NOT NULL CHECK(status IN ('pending', 'paid', 'canceled', 'overdue')),
                notes TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY(supplier_id) REFERENCES suppliers(id),
                FOREIGN KEY(category_id) REFERENCES financial_categories(id),
                FOREIGN KEY(purchase_id) REFERENCES purchases(id)
            );

            CREATE INDEX IF NOT EXISTS idx_payable_due_date ON accounts_payable(due_date);
            CREATE INDEX IF NOT EXISTS idx_payable_status ON accounts_payable(status);

            -- 22. Contas a Receber
            CREATE TABLE IF NOT EXISTS accounts_receivable (
                id TEXT PRIMARY KEY NOT NULL,
                description TEXT NOT NULL,
                customer_id TEXT,
                sale_id TEXT,
                amount_cents INTEGER NOT NULL,
                due_date TEXT NOT NULL,
                received_amount_cents INTEGER NOT NULL DEFAULT 0,
                received_at TEXT,
                status TEXT NOT NULL CHECK(status IN ('pending', 'received', 'canceled', 'overdue')),
                notes TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY(customer_id) REFERENCES customers(id),
                FOREIGN KEY(sale_id) REFERENCES sales(id)
            );

            CREATE INDEX IF NOT EXISTS idx_receivable_due_date ON accounts_receivable(due_date);
            CREATE INDEX IF NOT EXISTS idx_receivable_status ON accounts_receivable(status);

            -- Permissões adicionais para o Admin
            INSERT OR IGNORE INTO permissions (id, user_id, permission_key, granted)
            VALUES 
                ('prm-11', 'usr-admin-01', 'financial.manage', 1),
                ('prm-12', 'usr-admin-01', 'crm.manage', 1),
                ('prm-13', 'usr-admin-01', 'purchases.manage', 1),
                ('prm-14', 'usr-admin-01', 'reports.view', 1);

            -- Registro da Versão 3
            INSERT INTO schema_migrations (version, applied_at)
            VALUES (3, datetime('now'));
            "
        )?;

        tx.commit()?;
    }

    if current_version < 4 {
        let tx = conn.transaction()?;

        tx.execute_batch(
            "
            -- Migration 4: suporte completo a variantes em sale_items e stock_movements + configuração de sincronização
            ALTER TABLE sale_items ADD COLUMN variant_id TEXT;
            ALTER TABLE stock_movements ADD COLUMN variant_id TEXT;

            CREATE INDEX IF NOT EXISTS idx_sale_items_variant ON sale_items(variant_id);
            CREATE INDEX IF NOT EXISTS idx_stock_movements_variant ON stock_movements(variant_id);

            CREATE TABLE IF NOT EXISTS sync_settings (
                id INTEGER PRIMARY KEY CHECK(id = 1),
                api_url TEXT NOT NULL DEFAULT '',
                installation_id TEXT NOT NULL DEFAULT '',
                sync_token TEXT NOT NULL DEFAULT '',
                enabled INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL
            );

            INSERT OR IGNORE INTO sync_settings (id, api_url, installation_id, sync_token, enabled, updated_at)
            VALUES (1, '', '', '', 0, datetime('now'));

            INSERT INTO schema_migrations (version, applied_at)
            VALUES (4, datetime('now'));
            "
        )?;

        tx.commit()?;
    }

    if current_version < 5 {
        let tx = conn.transaction()?;

        tx.execute_batch(
            "
            -- Migration 5: corrigir hash inicial incorreto do usuário admin sem sobrescrever senhas já alteradas
            UPDATE users
            SET password_hash = 'sha256$1000$konnexy_salt_seed_2026$fa14d33145705179267e0a7157d06d7632062db7419c157860121ab78fee74df',
                updated_at = datetime('now')
            WHERE id = 'usr-admin-01'
              AND password_hash = 'sha256$1000$konnexy_salt_seed_2026$83103fe36691c49b0ff64205510657a07775960ce017833075b349cae22bc7ad';

            INSERT INTO schema_migrations (version, applied_at)
            VALUES (5, datetime('now'));
            "
        )?;

        tx.commit()?;
    }

    if current_version < 6 {
        let tx = conn.transaction()?;

        tx.execute_batch(
            "
            -- Migration 6: suporte opcional a sincronização bidirecional multi-caixas (pull idempotente + conflitos explícitos)
            ALTER TABLE sync_settings ADD COLUMN multi_terminal_enabled INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE sync_settings ADD COLUMN last_pull_cursor TEXT NOT NULL DEFAULT '';

            CREATE TABLE IF NOT EXISTS sync_applied_events (
                event_id TEXT PRIMARY KEY NOT NULL,
                source_installation_id TEXT NOT NULL,
                entity_name TEXT NOT NULL,
                operation TEXT NOT NULL,
                applied_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sync_conflicts (
                id TEXT PRIMARY KEY NOT NULL,
                event_id TEXT NOT NULL,
                entity_name TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                conflict_reason TEXT NOT NULL,
                remote_payload_json TEXT NOT NULL,
                resolved INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_sync_conflicts_resolved ON sync_conflicts(resolved, created_at DESC);

            INSERT INTO schema_migrations (version, applied_at)
            VALUES (6, datetime('now'));
            "
        )?;

        tx.commit()?;
    }

    if current_version < 7 {
        let tx = conn.transaction()?;

        tx.execute_batch(
            "
            -- Migration 7 (P0 Hardening): suporte a primeiro acesso obrigatório, bloqueio de credenciais padrão e estado de segurança
            ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;

            CREATE TABLE IF NOT EXISTS app_security_state (
                id INTEGER PRIMARY KEY CHECK(id = 1),
                setup_completed INTEGER NOT NULL DEFAULT 0,
                default_admin_blocked INTEGER NOT NULL DEFAULT 1,
                license_revoked INTEGER NOT NULL DEFAULT 0,
                last_license_check_at TEXT,
                offline_grace_until TEXT,
                updated_at TEXT NOT NULL
            );

            -- Marcar administrador padrão para troca obrigatória se ainda usa o hash legado de admin123
            UPDATE users
            SET must_change_password = 1
            WHERE id = 'usr-admin-01'
              AND password_hash = 'sha256$1000$konnexy_salt_seed_2026$fa14d33145705179267e0a7157d06d7632062db7419c157860121ab78fee74df';

            -- Se o admin já alterou sua senha anteriormente, preservar setup_completed = 1; caso contrário exigir Assistente de Primeiro Acesso
            INSERT OR IGNORE INTO app_security_state (id, setup_completed, default_admin_blocked, license_revoked, updated_at)
            VALUES (
                1,
                CASE
                    WHEN EXISTS (
                        SELECT 1 FROM users
                        WHERE id = 'usr-admin-01'
                          AND password_hash = 'sha256$1000$konnexy_salt_seed_2026$fa14d33145705179267e0a7157d06d7632062db7419c157860121ab78fee74df'
                    ) THEN 0
                    ELSE 1
                END,
                1,
                0,
                datetime('now')
            );

            INSERT INTO schema_migrations (version, applied_at)
            VALUES (7, datetime('now'));
            "
        )?;

        tx.commit()?;
    }

    if current_version < 8 {
        let tx = conn.transaction()?;

        tx.execute_batch(
            "
            -- Migration 8 (P1/P2): configuração de backup automático + índices compostos de performance
            CREATE TABLE IF NOT EXISTS backup_settings (
                id INTEGER PRIMARY KEY CHECK(id = 1),
                auto_enabled INTEGER NOT NULL DEFAULT 1,
                interval_hours INTEGER NOT NULL DEFAULT 24,
                retention_count INTEGER NOT NULL DEFAULT 14,
                custom_dir TEXT NOT NULL DEFAULT '',
                last_auto_backup_at TEXT,
                updated_at TEXT NOT NULL
            );

            INSERT OR IGNORE INTO backup_settings (id, auto_enabled, interval_hours, retention_count, custom_dir, updated_at)
            VALUES (1, 1, 24, 14, '', datetime('now'));

            -- Índices compostos aditivos para relatórios, auditoria, catálogo e fechamento de caixa (P2)
            CREATE INDEX IF NOT EXISTS idx_sales_status_created ON sales(status, created_at);
            CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
            CREATE INDEX IF NOT EXISTS idx_sale_items_product ON sale_items(product_id);
            CREATE INDEX IF NOT EXISTS idx_sale_payments_sale ON sale_payments(sale_id);
            CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_products_active_deleted ON products(deleted_at, active, name);
            CREATE INDEX IF NOT EXISTS idx_cash_movements_session ON cash_movements(session_id, type);

            INSERT INTO schema_migrations (version, applied_at)
            VALUES (8, datetime('now'));
            "
        )?;

        tx.commit()?;
    }

    Ok(())
}
