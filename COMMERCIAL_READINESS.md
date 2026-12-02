# Prontidão Comercial (Commercial Readiness) — Konnexy PDV White Label

- **Data de Avaliação:** 2026-12-02
- **Branch Avaliada:** `feat/commercial-admin`
- **Status Geral:** **APROVADO EM SOFTWARE PARA HOMOLOGAÇÃO COMERCIAL EM BANCADA** *(aguardando apenas validação física em hardware real e aprovação humana para merge/produção)*

---

## 1. Matriz de Prontidão por Pilar

| Pilar | Requisito | Status | Evidência |
|---|---|---|---|
| **P0 — Segurança** | Hash Argon2id + salt aleatório + migração transparente SHA-256 | ✅ Concluído | `src-tauri/src/auth/mod.rs`, `security_p0_test.rs` |
| **P0 — Segurança** | Assistente de Primeiro Acesso + bloqueio de `admin123` | ✅ Concluído | `FirstAccessWizard.tsx`, Migration 7, `security_p0_test.rs` |
| **P0 — Segurança** | Sessão autoritativa, RBAC e validação de parâmetros nos comandos Rust | ✅ Concluído | `SessionManager`, auditoria de todos os comandos IPC |
| **P0 — Licenciamento** | Enforcement Ed25519 por módulo + carência offline 7d + histórico sempre liberado | ✅ Concluído | `commands/license.rs`, `security_p0_test.rs` |
| **P1 — Sincronização** | Proteção do `sync_token` via Windows DPAPI | ✅ Concluído | `src-tauri/src/security/dpapi.rs`, `sync_p1_test.rs` |
| **P1 — Sincronização** | Worker em segundo plano + lock de concorrência + backoff + jitter | ✅ Concluído | `SyncWorkerState`, `spawn_background_sync_worker` |
| **P1 — Sincronização** | Isolamento multi-tenant na Cloud API + proteção de conflitos financeiros | ✅ Concluído | `apps/core/cloud.test.mjs`, `sync_p1_test.rs` |
| **P1 — Implantação** | Setup inicial, empresa, CSV, operadores, licença, White Label, impressoras, teste, auto-backup e diagnóstico | ✅ Concluído | `FirstAccessWizard`, `ProductsModule`, `BackupModule`, `SettingsModule` |
| **P1 — Distribuição** | Build White Label sem forks, isolamento `%APPDATA%`, EXE + MSI + `latest.json` | ✅ Concluído | `scripts/build-branded.mjs`, `dist-installers/konnexy-default/` |
| **P2 — Performance** | Lazy loading, eliminação de N+1, índices SQLite/Neon, benchmark 2.000 prod / 500 vendas, `npm audit` classificado | ✅ Concluído | Bundle 383,82 kB, `perf_volume_test.rs`, Migration 8 + `004_performance_indexes.sql` |
| **Físico — Bancada** | Testes reais em Win 10/11, impressoras 58/80mm, leitor USB, gaveta, queda de energia e 2 terminais | ⏳ Pendente | Checklist em [HOMOLOGATION_REPORT.md](file:///c:/Users/massa/Desktop/pdv_white_label/HOMOLOGATION_REPORT.md) |
| **Escopo Futuro** | Emissão Fiscal (NFC-e / SAT) e TEF Pinpad | ⏸️ Fora desta etapa | Interfaces preservadas em `src/core/fiscal` e `src/core/tef` |

---

## 2. Checklist de Aprovação Comercial (Go / No-Go)

### Critérios Técnicos (Concluídos)
- [x] `npm run verify:production` com saída `0` (TypeScript, Vitest 40/40, Builds Desktop/Admin, Cloud E2E, Dry-Run White Label, Cargo Check, Cargo Test 28/28).
- [x] Zero cálculos monetários com float (centavos inteiros em vendas, compras, financeiro, CSV e recibos ESC/POS).
- [x] Zero segredos ou chaves privadas expostas no binário desktop ou no repositório.
- [x] Migrations 100% aditivas e retrocompatíveis (SQLite v8 e Neon `004_performance_indexes.sql`).
- [x] Instaladores EXE e MSI gerados com chave pública Ed25519 comercial embutida e checksums SHA-256.
- [x] GitHub Actions CI aprovado na branch `feat/commercial-admin`.

### Critérios Operacionais para Liberação em Produção (Ação Humana)
- [ ] Executar os 12 testes físicos de bancada listados em [HOMOLOGATION_REPORT.md](file:///c:/Users/massa/Desktop/pdv_white_label/HOMOLOGATION_REPORT.md).
- [ ] Aplicar `cloud/migrations/004_performance_indexes.sql` no Neon PostgreSQL em janela aprovada (operação aditiva `CREATE INDEX IF NOT EXISTS`).
- [ ] Revisar e aprovar o Pull Request `feat/commercial-admin` → `main`.
- [ ] Autorizar promoção do deploy Vercel para Produção após validação do Preview.
- [ ] *(Opcional recomendado para escala)* Contratar certificado Code Signing OV/EV Windows para eliminar aviso SmartScreen.
