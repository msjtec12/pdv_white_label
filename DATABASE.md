# Esquema e Modelagem de Banco de Dados — SQLite Local

O banco de dados operacional local do **Konnexy PDV Core** é o **SQLite 3**, operado em modo WAL (`PRAGMA journal_mode = WAL`) com chaves estrangeiras ativadas (`PRAGMA foreign_keys = ON`).

## 1. Convenções de Dados

1. **Chaves Primárias**: UUID v4 (`TEXT PRIMARY KEY NOT NULL`).
2. **Moedas e Valores**: Inteiro representando centavos (`INTEGER NOT NULL`). R$ 19,90 = `1990`.
3. **Datas e Horários**: ISO 8601 UTC (`TEXT NOT NULL`, ex: `2026-11-28T22:00:00.000Z`).
4. **Campos Booleanos**: `INTEGER NOT NULL DEFAULT 0` (0 = falso, 1 = verdadeiro).
5. **Soft Delete**: `deleted_at TEXT NULL` para entidades de catálogo e cadastros que precisam ser arquivados sem quebrar integridade referencial histórica.

## 2. Entidades Principais e Relacionamentos

```mermaid
erDiagram
    COMPANIES ||--o{ USERS : has
    COMPANIES ||--o{ PRODUCTS : owns
    COMPANIES ||--o{ SALES : registers
    USERS ||--o{ POS_SESSIONS : opens
    POS_SESSIONS ||--o{ CASH_MOVEMENTS : contains
    POS_SESSIONS ||--o{ SALES : contains
    SALES ||--|{ SALE_ITEMS : contains
    SALES ||--|{ SALE_PAYMENTS : contains
    PRODUCTS ||--o{ SALE_ITEMS : references
    PRODUCTS ||--o{ STOCK_MOVEMENTS : tracks
    COMPANIES ||--o{ AUDIT_LOGS : records
```

## 3. Esquema DDL Inicial (Migrations v1)

```sql
-- Versão 1: Core, Configuração, Usuários, Auditoria e White Label

CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY NOT NULL,
    applied_at TEXT NOT NULL
);

-- Configurações e White Label da Instalação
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

-- Módulos Habilitados na Instalação (White Label Feature Flags)
CREATE TABLE IF NOT EXISTS module_flags (
    module_key TEXT PRIMARY KEY NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
);

-- Usuários e Operadores do Sistema
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin', 'manager', 'cashier', 'operator')),
    pin_code TEXT, -- Para liberação rápida no caixa
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

-- Permissões Granulares por Perfil/Usuário
CREATE TABLE IF NOT EXISTS permissions (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    permission_key TEXT NOT NULL,
    granted INTEGER NOT NULL DEFAULT 1,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Categorias de Produtos
CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    color_hex TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

-- Produtos
CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY NOT NULL,
    category_id TEXT,
    name TEXT NOT NULL,
    description TEXT,
    sku TEXT UNIQUE,
    barcode TEXT UNIQUE,
    unit_type TEXT NOT NULL DEFAULT 'UN', -- UN, KG, LT, MT, CX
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

-- Sessões de Caixa (Abertura / Fechamento)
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

-- Movimentações de Caixa (Suprimento / Sangria)
CREATE TABLE IF NOT EXISTS cash_movements (
    id TEXT PRIMARY KEY NOT NULL,
    session_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('supply', 'bleed')), -- Suprimento ou Sangria
    amount_cents INTEGER NOT NULL,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY(session_id) REFERENCES pos_sessions(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
);

-- Vendas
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

-- Itens da Venda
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

-- Pagamentos da Venda (Suporta pagamentos mistos)
CREATE TABLE IF NOT EXISTS sale_payments (
    id TEXT PRIMARY KEY NOT NULL,
    sale_id TEXT NOT NULL,
    method TEXT NOT NULL CHECK(method IN ('cash', 'pix', 'debit_card', 'credit_card', 'store_credit', 'voucher')),
    amount_cents INTEGER NOT NULL,
    installments INTEGER NOT NULL DEFAULT 1,
    reference_code TEXT, -- NSU ou comprovante gerencial
    created_at TEXT NOT NULL,
    FOREIGN KEY(sale_id) REFERENCES sales(id) ON DELETE CASCADE
);

-- Movimentações de Estoque (Auditáveis)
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

-- Fila Persistente de Sincronização (Outbox)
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

-- Logs de Auditoria do Sistema (Imutáveis)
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

-- Índices Estratégicos para Performance
CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku);
CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at);
CREATE INDEX IF NOT EXISTS idx_sales_session ON sales(session_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_prod ON stock_movements(product_id);
CREATE INDEX IF NOT EXISTS idx_sync_queue_status ON sync_queue(status, created_at);
```
