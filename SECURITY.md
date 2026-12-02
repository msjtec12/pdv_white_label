# Políticas de Segurança e Controle de Acesso — Konnexy PDV Core

Última atualização: 2026-12-02 (Branch `feat/commercial-admin` — Hardening P0/P1/P2)

---

## 1. Autenticação Local, Argon2id e Primeiro Acesso

- **Algoritmo de Hash Local (Desktop SQLite):** Todas as senhas novas ou atualizadas são armazenadas exclusivamente com **Argon2id v19** (`argon2 = "0.5"`, formato PHC `$argon2id$v=19$m=19456,t=2,p=1$...`) com **salt aleatório individual** gerado via `OsRng` (`rand_core`).
- **Migração Transparente de Hashes Legados:** Operadores cadastrados em versões anteriores com `sha256$<iter>$<salt>$<digest>` são validados em tempo constante (`constant_time_eq`) no primeiro login bem-sucedido e migrados atomicamente para `$argon2id$` com registro `PASSWORD_UPGRADED_ARGON2ID` em `audit_logs`.
- **Bloqueio de Credenciais Padrão Comerciais:** A Migration 7 cria `app_security_state` (`setup_completed`, `default_admin_blocked`) e marca `usr-admin-01` com `must_change_password = 1` caso ainda contenha o hash legado `admin123`. Enquanto `setup_completed = 0`, qualquer login com credenciais padrão é rejeitado no backend Rust e a interface abre exclusivamente o **Assistente de Primeiro Acesso** (`FirstAccessWizard.tsx`).
- **Política de Complexidade:** Senhas administrativas e de operadores exigem mínimo de 8 caracteres combinando letras e números, rejeitando senhas triviais (`admin123`, `12345678`, `konnexy123`, etc.). PINs no setup inicial exigem 4–8 dígitos numéricos e rejeitam sequências triviais (`1234`, `0000`, `1111`, `9999`).
- **Proteção contra Força Bruta:** `SessionManager` aplica bloqueio temporário de 30 segundos após 5 tentativas consecutivas inválidas por usuário.

---

## 2. Sessão Autoritativa e RBAC no Backend Rust

A sessão autenticada não depende mais de `localStorage` no frontend. O estado `SessionManager` (gerenciado via `tauri::State`) valida no backend Rust **todos os comandos IPC protegidos**:

- **Pré-autenticação (somente comandos públicos estritos):** `get_system_status`, `get_white_label_config`, `get_setup_status`, `complete_initial_setup` (apenas enquanto `setup_completed = 0`), `login`, `get_active_session`, `get_machine_id`, `get_license_status`.
- **Bloqueio de Terminal:** Ao acionar `lock_session`, todas as chamadas IPC que exigem sessão autenticada são recusadas até o desbloqueio válido via `unlock_session_with_pin`.
- **Anti-Falsificação de Identidade (Anti-Spoofing):** `require_actor_matches_or_manager` garante que `cashier_id` / `user_id` enviados em vendas, sessões de caixa, movimentações de caixa/estoque e recebimentos correspondam ao usuário autenticado (exceto quando autorizado por `admin` ou `manager`). `record_custom_audit_log` força `user_id = actor.id`.
- **Validação Financeira e de Cancelamento:** Preços unitários, custos, descontos, fracionamento e pagamentos de vendas são recalculados no backend Rust diretamente contra o catálogo SQLite (`create_sale_in_conn`). `cancel_sale_in_conn` exige no banco que `canceled_by_user_id` esteja ativo e possua papel `admin`/`manager` ou permissão `pos.cancel_sale`. Contas a pagar/receber rejeitam valores `<= 0` ou liquidação duplicada.

### Papéis Base e Permissões Granulares

| Papel | Escopo |
|---|---|
| `admin` | Acesso total (usuários, White Label, backups, restauração, licenças, financeiro, PDV). |
| `manager` | Operação gerencial, estoque, compras, autorização de cancelamentos e conferência de caixa. |
| `cashier` | Frente de caixa (abertura/fechamento, vendas, descontos/sangria/suprimento conforme permissões). |
| `operator` | Consultas e operações básicas conforme permissões explícitas. |

Permissões enforçadas nos comandos Rust: `pos.apply_discount`, `pos.cancel_item`, `pos.cancel_sale`, `pos.bleed_cash`, `pos.supply_cash`, `inventory.adjust`, `inventory.view_cost`, `financial.manage`, `crm.manage`, `purchases.manage`, `users.manage`, `settings.manage`.

---

## 3. Licenciamento Criptográfico Ed25519 e Política Offline

- **Assinatura Assimétrica:** Arquivos `.klic` são assinados no servidor `apps/core` com chave privada Ed25519 (`LICENSE_ED25519_PRIVATE_KEY` na Vercel). O executável desktop embute **apenas** a chave pública (`KONNEXY_LICENSE_PUBLIC_KEY_HEX` em tempo de compilação).
- **Garantia Absoluta de Dados Históricos:** Independentemente do estado da licença (`no_license`, `expired`, `revoked`, `invalid_machine`, `tampered`), **consultas históricas, listagens, relatórios, auditoria, reimpressão de recibos, geração/verificação/restauração de backups, fechamento de caixa aberto e instalação de nova licença NUNCA são bloqueados** (`allows_historical_read_and_export = true`).
- **Política Explícita por Estado (`evaluate_license_file_with_policy`):**

| Estado | `policy_mode` | Escrita Comercial | Comportamento |
|---|---|---|---|
| `active` (`days_remaining >= 0`) | `full` | Permitida (módulos licenciados) | Operação integral; módulos não contratados são bloqueados no backend Rust (`check_license_module_write_access`). |
| `expired` (`-7 <= days_remaining < 0`) | `grace_offline` | Permitida com aviso | **7 dias corridos de tolerância offline** para evitar interrupções inesperadas durante o expediente comercial. |
| `expired` (`days_remaining < -7`) | `read_only_historical` | Bloqueada (builds comerciais) | Somente leitura histórica, relatórios, auditoria, backup/exportação e renovação `.klic`. |
| `revoked` / `no_license` / `invalid_machine` / `tampered` | `read_only_historical` | Bloqueada (builds comerciais) | Somente leitura histórica, relatórios, auditoria, backup/exportação e instalação `.klic`. |

---

## 4. Proteção de Segredos e Isolamento na Nuvem

- **Desktop Windows (DPAPI):** O `sync_token` armazenado em `sync_settings` é criptografado via **Windows Data Protection API** (`crypt32.dll`: `CryptProtectData` / `CryptUnprotectData` com `CRYPTPROTECT_UI_FORBIDDEN` e entropia dedicada `KONNEXY_PDV_DPAPI_SYNC_V1`, persistido como `dpapi:<hex>`), vinculado ao usuário do Windows. Tokens legados em texto plano são migrados transparentemente ao salvar.
- **Cloud API (`apps/gateway` + `apps/core` + Neon):**
  - `DATABASE_URL`, `ADMIN_PASSWORD_HASH` (scrypt) e `LICENSE_ED25519_PRIVATE_KEY` existem apenas no servidor `apps/core`.
  - Sessões administrativas usam cookies `HttpOnly` + proteção CSRF (`X-PDV-Request: 1`) + rate limit duplo.
  - Tokens de sincronização são armazenados no Neon apenas como hash SHA-256 (`installations.sync_token_hash`).
  - Isolamento multi-tenant validado em `apps/core/cloud.test.mjs`: `GET /api/sync/events` filtra estritamente por `company_id = installation.company_id AND installation_id <> installation.id`, impedindo leitura cruzada entre empresas e emissão cruzada de licenças.

---

## 5. Auditoria de Dependências (`npm audit`) — Classificação por Impacto Real

Avaliação executada sem uso indiscriminado de `npm audit fix --force` (verificado em 2026-12-02):

| Pacote | Severidade NPM | Escopo | Impacto Real em Produção | Decisão / Mitigação |
|---|---|---|---|---|
| `zod <4.6.6` (`GHSA-mrhx-c7xc-m3w5`) | High | `dependencies` (usado apenas em `src/core/validation.ts`) | **Baixo** — o vetor exige coleções gigantescas não confiáveis; no desktop PDV o `zod` valida apenas formulários locais pequenos, e todas as regras críticas são revalidadas no backend Rust. | Monitorado; migração para Zod v4 planejada em ciclo dedicado para evitar quebra de API (`breaking change`). |
| `tinypool <=2.1.1` (`GHSA-5gmw-xhrv-c9v3`, `GHSA-85c8-ppgw-ccpr`) | Critical | `devDependencies` (transitivo de `vitest`) | **Nulo em produção** — nunca empacotado em `dist/`, no binário Tauri nem na API Cloud. | Atualização de `vitest` v3 → v4 planejada em janela de manutenção de devDependencies. |
| `@vitest/mocker <=4.1.11` (`GHSA-82fw-gwwq-j7x9`, `GHSA-qxg6-89mg-rqv8`) | Moderate | `devDependencies` (transitivo de `vitest`) | **Nulo em produção** — utilizado apenas na execução local/CI de testes unitários. | Acompanha a atualização planejada do `vitest`. |

---

## 6. Trilha de Auditoria Imutável

Todas as ações críticas gravam registros append-only em `audit_logs` com `user_id` autenticado, ação, entidade, payload JSON e carimbo temporal ISO-8601: `INITIAL_SETUP_COMPLETED`, `USER_LOGIN`, `USER_LOGOUT`, `PASSWORD_UPGRADED_ARGON2ID`, `CHANGE_OWN_PASSWORD`, `CREATE_USER`, `UPDATE_USER`, `COMPLETE_SALE`, `CANCEL_SALE`, `OPEN_POS_SESSION`, `CLOSE_POS_SESSION`, `CASH_MOVEMENT`, `STOCK_MOVEMENT`, `IMPORT_PRODUCTS_CSV`, `UPDATE_COMPANY_SETTINGS`, `UPDATE_SYNC_SETTINGS`, `UPDATE_BACKUP_SETTINGS`, `CREATE_BACKUP`, `RESTORE_BACKUP`, `INSTALL_LICENSE`, `PAY_ACCOUNT_PAYABLE`, `RECEIVE_ACCOUNT_RECEIVABLE`.
