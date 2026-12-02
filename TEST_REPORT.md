# Relatório de Testes e Evidências — Konnexy PDV White Label

- **Data da Execução:** 2026-12-02
- **Branch:** `feat/commercial-admin`
- **Ambiente de Validação:** Windows x64 (Node.js 20, Vite 6.4.6, Vitest 3.2.7, Rust / Cargo MinGW UCRT, Tauri 2)

---

## 1. Resumo Executivo

Comando consolidado executado: `npm run verify:production` → **EXIT CODE 0 (100% APROVADO)**.

| Suíte / Gate | Comando | Resultado | Cobertura Principal |
|---|---|---|---|
| **TypeScript Strict** | `npm run typecheck` (`tsc --noEmit`) | ✅ 0 erros | Verificação estrita de todo o frontend desktop e serviços IPC |
| **Vitest (Frontend)** | `npm run test` | ✅ **40/40** (10 arquivos) | Centavos inteiros, validação, fiscal/TEF stubs, primeiro acesso/auth/PIN, produtos, caixa, vendas, hardware, fases 4 e 5 |
| **Desktop Bundle (Vite)** | `npm run build` | ✅ 1.645 módulos | Bundle inicial `383.82 kB` (gzip `108.80 kB`) + 13 chunks lazy-loaded (zero alerta > 500 kB) |
| **Admin Bundle (Vite)** | `npm --prefix apps/admin run build` | ✅ Compilado | `40.86 kB` (gzip `10.05 kB`) |
| **Cloud E2E (Gateway → Core)** | `node --test apps/core/cloud.test.mjs` | ✅ **2/2** suítes | Ed25519 canônico + anti-adulteração, CSRF, login `scrypt`, cookies `HttpOnly`, emissão `.klic`, White Label, sync idempotente push/pull multi-caixa, **isolamento multi-tenant Empresa A vs Empresa B** |
| **Pipeline White Label** | `node scripts/build-branded.mjs --brand=brand.config.json --dry-run` | ✅ Aprovado | Validação de `brandId`, `identifier` exclusivo e diretório `%APPDATA%` isolado |
| **Rust Check** | `cargo check --manifest-path src-tauri/Cargo.toml` | ✅ 0 erros | Backend Tauri 2, auth Argon2id, RBAC, DPAPI, sync worker, SQLite |
| **Rust Test Suite** | `cargo test --manifest-path src-tauri/Cargo.toml` | ✅ **28/28** (12 alvos) | Detalhamento por alvo abaixo |
| **Build Instaladores Comerciais** | `node scripts/build-branded.mjs --brand=brand.config.json --public-key=<hex>` | ✅ Gerados | `.msi` (9,09 MiB) + `-setup.exe` (6,27 MiB) + `SHA256SUMS.txt` + `release-manifest.json` + `latest.json` |

---

## 2. Detalhamento da Suíte Rust (`cargo test` — 28/28)

| Alvo de Teste | Testes | Status | O que foi Comprovado |
|---|---|---|---|
| `konnexy_pdv_core_lib` (unit) | 6 | ✅ OK | Argon2id com salts aleatórios individuais, verificação SHA-256 legado + `needs_rehash`, política de senha/PIN forte, **Windows DPAPI roundtrip real (`CryptProtectData`/`CryptUnprotectData`)**, ESC/POS init/cut/gaveta |
| `security_p0_test.rs` | 5 | ✅ OK | Migração transparente SHA-256 → Argon2id no login + auditoria; bloqueio de `admin123`/`1234` no primeiro acesso + anti-sequestro; RBAC + lock de terminal + anti-spoofing + brute-force throttling; rejeição de adulteração de preço e cancelamento sem permissão; matriz completa de política de licença (`full`, `grace_offline`, `read_only_historical`, `revoked`, `tampered`) preservando leitura histórica |
| `sync_p1_test.rs` | 3 | ✅ OK | Proteção DPAPI + lock de concorrência (`SyncWorkerState`) + backoff exponencial com jitter; bloqueio de sobrescrita silenciosa em conflito financeiro de preço local mais recente; importação CSV sem float + backup automático agendado + restauração completa após perda de dados |
| `perf_volume_test.rs` | 1 | ✅ OK | Benchmark com **2.000 produtos + 500 vendas** (1.000 itens + 500 pagamentos): busca por código de barras `< 50 ms`, listagem ordenada `< 250 ms`, relatório financeiro `< 150 ms`, Curva ABC `< 200 ms` e `EXPLAIN QUERY PLAN` comprovando uso de `idx_sales_status_created` |
| `sync_http_test.rs` | 2 | ✅ OK | Push HTTP autenticado idempotente + preservação offline; pull multi-caixa idempotente + registro explícito de conflito de estoque negativo |
| `sales_integrity_test.rs` | 2 | ✅ OK | Preço autoritativo SQLite, variantes, pagamento misto, troco, cancelamento com estorno atômico, rejeição de estoque insuficiente, fracionamento e descontos inválidos |
| `backup_recovery_test.rs` | 1 | ✅ OK | Snapshot `VACUUM INTO`, detecção de adulteração SHA-256, snapshot emergencial `pre_restore_*` e restauração online |
| `db_test.rs` | 1 | ✅ OK | Migrations 1..8 idempotentes, CRUD + soft-delete de produto com FK ativa |
| `hardware_test.rs` | 2 | ✅ OK | ESC/POS 58 mm / 80 mm e enumeração real Win32 Spooler (`EnumPrintersW`) + rejeição de impressora inexistente |
| `phase4_test.rs` | 1 | ✅ OK | Schema CRM, fornecedores, compras e financeiro |
| `phase5_test.rs` | 2 | ✅ OK | Assinatura Ed25519, máquina inválida, adulteração, expiração e fila `sync_queue` |
| `white_label_test.rs` | 2 | ✅ OK | Configuração padrão e carregamento de `brand.config.json` |

---

## 3. Evidências de Build Comercial (EXE + MSI)

Diretório local de saída (ignorado no Git): `dist-installers/konnexy-default/`

| Artefato | Tamanho | SHA-256 |
|---|---|---|
| `Konnexy PDV Core_0.1.0_x64_en-US.msi` | 9,09 MiB | `189cc9932ae3569eb8af76155ab039cb6d594b3bc5189fb91d2137d3b4127a69` |
| `Konnexy PDV Core_0.1.0_x64-setup.exe` | 6,27 MiB | `7cb648eaedc4e515724001ec16dd2a9af9695954701abbceefe1402a22c9fc13` |
| `SHA256SUMS.txt` / `release-manifest.json` / `latest.json` | Metadados | Chave pública Ed25519 embutida (`6cfd82c0b9dd...`), `preservesDatabaseOnUpgrade: true` |

---

## 4. Limites Declarados (Não Homologados sem Hardware Real)

Testes de bancada física (impressoras térmicas 58 mm e 80 mm reais, gaveta RJ11, leitor USB HID, corte de energia real e operação simultânea em dois computadores Windows 10/11) **não foram executados em hardware físico nesta sessão** e permanecem listados como pendentes no checklist de [HOMOLOGATION_REPORT.md](file:///c:/Users/massa/Desktop/pdv_white_label/HOMOLOGATION_REPORT.md).
