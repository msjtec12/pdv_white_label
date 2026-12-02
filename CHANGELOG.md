# Changelog — Konnexy PDV White Label

Todas as alterações relevantes deste projeto são documentadas neste arquivo.

## [Unreleased] — Branch `feat/commercial-admin` (2026-12-02)

### Segurança e Integridade (P0 — Commit `0f2787c`)
- **Argon2id:** Migração do hashing local de senhas em `src-tauri/src/auth/mod.rs` para Argon2id v19 com salt aleatório individual (`OsRng`).
- **Migração Transparente:** Compatibilidade de leitura para hashes legados `sha256$1000$...` com promoção automática para `$argon2id$` no primeiro login válido e auditoria `PASSWORD_UPGRADED_ARGON2ID`.
- **Primeiro Acesso e Bloqueio Padrão:** Adicionada Migration 7 (`app_security_state`, `users.must_change_password`), Assistente de Primeiro Acesso (`src/modules/onboarding/FirstAccessWizard.tsx`) exigindo senha forte exclusiva e PIN exclusivo, e remoção de credenciais pré-preenchidas em `LoginView.tsx`.
- **Autorização e Sessão em Rust:** Criado `SessionManager` (`src-tauri/src/auth/session.rs`) com sessão autoritativa no backend, bloqueio de terminal por PIN, throttling contra força bruta (5 falhas → 30s), anti-spoofing de operador e enforcement RBAC em todos os comandos IPC.
- **Política de Licenciamento Ed25519:** Adicionado enforcement de módulos licenciados em operações de escrita, janela explícita de 7 dias de tolerância offline (`grace_offline`), modo `read_only_historical` após expiração/revogação e garantia absoluta de acesso a consultas históricas, relatórios, auditoria, backups e exportações.
- **Integridade Financeira:** Eliminado cálculo com float em `purchases.rs`, adicionada validação de valores positivos em liquidações financeiras (`financial.rs`) e validação backend de permissão `pos.cancel_sale` em `cancel_sale_in_conn`.
- **Testes P0:** Criada suíte `src-tauri/tests/security_p0_test.rs` (5 testes) e atualizada `tests/services/auth.test.ts` (6 testes).

### Sincronização, Implantação e Distribuição Comercial (P1 — Commit `bd06b4f`)
- **Windows DPAPI:** Criado `src-tauri/src/security/dpapi.rs` protegendo `sync_token` com `CryptProtectData` / `CryptUnprotectData` (`dpapi:<hex>`) e migração transparente.
- **Worker de Sincronização em Segundo Plano:** Implementado `SyncWorkerState` (lock atômico de concorrência contra operações simultâneas) e `spawn_background_sync_worker` com conexão SQLite independente, backoff exponencial, jitter (±20%) e execução automática de push, pull multi-caixa e backup agendado.
- **Conflitos Financeiros Explícitos:** Bloqueada sobrescrita silenciosa de vendas divergentes e preços locais mais recentes no pull multi-caixa, registrando conflitos revisáveis em `sync_conflicts`.
- **Indicadores Operacionais:** Adicionados indicadores ao vivo de conectividade, sincronização ativa, eventos pendentes, última sync, DPAPI e conflitos em `Navbar.tsx` e `SyncModule.tsx`.
- **Isolamento Multi-Tenant Cloud:** Adicionados testes E2E em `apps/core/cloud.test.mjs` provando isolamento total entre Empresa A e Empresa B.
- **Implantação Comercial:** Adicionada importação CSV de produtos e estoque inicial (`import_products_csv` + modal em `ProductsModule.tsx`), política de backup automático com retenção (`backup_settings` na Migration 8 + `BackupModule.tsx`), seleção real de impressoras Windows Spooler, teste ESC/POS, teste de gaveta e diagnóstico de conexão/equipamentos em `SettingsModule.tsx`.
- **Distribuição White Label:** Reforçada validação de `identifier` exclusivo e diretório `%APPDATA%` isolado em `scripts/build-branded.mjs`, com geração de manifesto `latest.json` verificável (SHA-256 + assinatura Ed25519 opcional).
- **Testes P1:** Criada suíte `src-tauri/tests/sync_p1_test.rs` (3 testes) e teste unitário DPAPI em `src-tauri/src/security/dpapi.rs`.

### Performance e Qualidade (P2 — Commit `bd06b4f`)
- **Code Splitting:** Implementado `React.lazy` + `Suspense` para 13 módulos secundários em `src/App.tsx`, reduzindo o chunk principal de 532 kB para 383,82 kB (gzip 108,80 kB).
- **Eliminação de N+1:** Otimizado `list_products` para carregar variantes em consulta única agrupada por `product_id`.
- **Índices SQLite e Neon:** Adicionados 8 índices compostos aditivos na Migration 8 do SQLite e 3 índices aditivos em `cloud/migrations/004_performance_indexes.sql`.
- **Benchmark de Volume:** Criado `src-tauri/tests/perf_volume_test.rs` validando 2.000 produtos + 500 vendas + plano de consulta `EXPLAIN QUERY PLAN`.
- **Auditoria `npm audit`:** Classificação de impacto real documentada em `SECURITY.md`.
