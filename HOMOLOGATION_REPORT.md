# Relatório de Homologação Comercial — Konnexy PDV White Label

- **Repositório:** `msjtec12/pdv_white_label`
- **Branch homologada:** `feat/commercial-admin` *(sem merge automático na `main`)*
- **Data da homologação:** 2026-11-30
- **Arquitetura validada:** Desktop Tauri 2 + Rust + React 19 + TypeScript Strict + SQLite WAL (Offline-First) + Vercel Services (`admin`, `gateway`, `core`) + Neon PostgreSQL (`konnexy_pdv`).

---

## 1. Commits Registrados por Etapa (Branch `feat/commercial-admin`)

| Etapa | Commit | Escopo Implementado |
|---|---|---|
| **1, 2 e 3** | `6288035` | Painel administrativo comercial PT-BR (`apps/admin`), proxy completo no `apps/gateway` via `PDV_CORE_URL`, autenticação `scrypt` + sessão persistente + CSRF + rate limit duplo + auditoria + API de licenças/brand/sync (`apps/core`) + migration aditiva `003_commercial_homologation.sql`. |
| **4** | `a3f0fd9` | Licenciamento offline assimétrico **Ed25519** (`ed25519-dalek` no Rust, `node:crypto` no Core), serialização canônica determinística, zero chave privada no aplicativo desktop e gerador CLI `scripts/generate-license-keypair.mjs`. |
| **5** | `13f66a5` | Hardening do núcleo de vendas (`sales.rs` + Migration 4): preços e custos autoritativos do catálogo SQLite, aritmética de centavos inteiros, validação de fracionamento, descontos, pagamentos mistos, estoque de produto e variante, e estorno atômico completo no cancelamento. |
| **6** | `435e455` | Impressão física nativa via **Windows Print Spooler (`winspool.drv`)** RAW (`EnumPrintersW`, `GetDefaultPrinterW`, `OpenPrinterW`, `StartDocPrinterW`, `WritePrinter`, `ClosePrinter`), ESC/POS 58 mm (32 cols) e 80 mm (48 cols), sanitização de acentuação PT-BR e zero floats monetários no recibo. |
| **7** | `158ef6c` | Backup atômico parametrizado (`VACUUM INTO ?1`), verificação de integridade (`PRAGMA integrity_check` + tabelas obrigatórias + manifesto SHA-256), snapshot emergencial automático pré-restauração e restauração online segura sobre conexão ativa (`rusqlite::backup::Backup`). |
| **8** | `62060a4` | Sincronização HTTP real autenticada por Bearer Token (`ureq` + TLS `rustls`) contra `/api/sync/events` e `/api/sync/status`, idempotência por UUID, preservação integral da fila local offline em quedas de rede e configuração persistente em `sync_settings`. |
| **9** | `639bbab` | Pipeline comercial de instaladores personalizados EXE (NSIS) e MSI (WiX) em `scripts/build-branded.mjs`, exigência de chave pública Ed25519, geração de `SHA256SUMS.txt` e `release-manifest.json`, e restauração garantida em `finally` sem forks. |
| **10 e 11** | `0376e0f` | Pipeline CI/CD multi-camada (`.github/workflows/ci.yml`), testes de integração Cloud (`apps/core/cloud.test.mjs`), atualização do `scripts/verify-production.js` e validação integral de todas as suítes. |

---

## 2. Resultados Comprovados (Evidências Automatizadas)

Comando executado: `npm run verify:production` — **EXIT CODE 0 (100% APROVADO)**

| Gate | Comando | Resultado Comprovado |
|---|---|---|
| **TypeScript Strict** | `npm run typecheck` (`tsc --noEmit`) | **0 erros** |
| **Frontend Desktop (Vitest)** | `npm run test` | **39/39 testes aprovados** (10/10 arquivos: `money`, `validation`, `fiscal_tef`, `auth`, `products`, `pos_session`, `sales`, `hardware`, `phase4`, `phase5`) |
| **Build Frontend Desktop** | `npm run build` | **1644 módulos** empacotados em `dist/` |
| **Build Painel Admin** | `npm --prefix apps/admin run build` | Bundle de produção compilado (`apps/admin/dist/`) |
| **Integração Cloud (Gateway -> Core)** | `node --test apps/core/cloud.test.mjs` | **2/2 suítes aprovadas**: assinatura/verificação/adulteração Ed25519 + fluxo HTTP real pelo Gateway (`PDV_CORE_URL`) cobrindo `/api/health`, CSRF `403`, login inválido `401` com auditoria, login `scrypt` + cookie `HttpOnly`, cadastro de empresa/instalação/token Bearer, emissão `.klic`, White Label, sincronização idempotente (aceite + replay duplicado) e logout |
| **Pipeline White Label** | `node scripts/build-branded.mjs --brand=brand.config.json --dry-run` | Validação de schema, `identifier` e parâmetros concluída sem alterar arquivos |
| **Rust Check** | `cargo check --manifest-path src-tauri/Cargo.toml` | **0 erros** |
| **Rust Test Suite** | `cargo test --manifest-path src-tauri/Cargo.toml` | **16/16 testes aprovados** em 9 alvos: unit tests (`auth`, `hardware` ESC/POS), `backup_recovery_test`, `db_test` (Migration 1..4 + idempotência), `hardware_test` (Win32 `EnumPrintersW` e rejeição real de impressora inexistente), `phase4_test`, `phase5_test` (Ed25519 offline + anti-adulteração + máquina + expiração), `sales_integrity_test` (anti-adulteração de preço, variantes, fracionamento, pagamento misto, troco, cancelamento e rollback), `sync_http_test` (HTTP real Bearer + idempotência + preservação offline), `white_label_test` |

---

## 3. Verificação das Regras Obrigatórias

- **Sem mocks simulando funcionalidades comerciais:** Removidos dados fictícios de impressoras, licenciamento simétrico com salt fixo e simulação de sincronização concluída.
- **Zero exposição de credenciais ou chaves privadas:** `DATABASE_URL`, `ADMIN_PASSWORD_HASH` e `LICENSE_ED25519_PRIVATE_KEY` permanecem exclusivamente no servidor `apps/core` (Vercel). O aplicativo desktop recebe apenas `KONNEXY_LICENSE_PUBLIC_KEY_HEX` (chave pública de 32 bytes) em tempo de compilação.
- **Banco Neon preservado:** Nenhuma recriação de banco; criada apenas migration aditiva `cloud/migrations/003_commercial_homologation.sql` (`ADD COLUMN IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`).
- **Offline-first preservado:** Todas as operações de caixa continuam 100% no SQLite local com transações atômicas e `sync_queue` persistente.
- **Compatibilidade de dados preservada:** Migration 4 do SQLite local é puramente aditiva (`ALTER TABLE ... ADD COLUMN` e `CREATE TABLE IF NOT EXISTS`).
- **Branch `main` intacta:** Todo o trabalho foi registrado exclusivamente na branch `feat/commercial-admin`.

---

## 4. Pendências Operacionais de Infraestrutura (Pré-Go-Live)

Antes de liberar em produção para clientes finais e fazer merge na `main`, o operador comercial deve concluir:

1. **Aplicar Migration Aditiva no Neon (`konnexy_pdv`):**
   - Executar `cloud/migrations/003_commercial_homologation.sql` no banco Neon existente (sem dropar tabelas existentes).
2. **Configurar Variáveis de Ambiente no Serviço `core` na Vercel:**
   - Gerar par de chaves Ed25519 e hash de senha com `node scripts/generate-license-keypair.mjs --admin-password="..."`.
   - Configurar `LICENSE_ED25519_PRIVATE_KEY`, `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH` e confirmar `DATABASE_URL` no projeto `core` na Vercel.
3. **Homologação do Deploy Preview na Vercel (`feat/commercial-admin`):**
   - Validar `/api/health`, login no painel `admin`, criação de empresa/instalação, emissão de `.klic`, salvamento de `brand_configs` e recepção real de `/api/sync/events` no Neon em ambiente de Preview.
4. **Compilação Comercial Assinada dos Instaladores:**
   - Executar `node scripts/build-branded.mjs --brand=<cliente.json> --public-key=<KONNEXY_LICENSE_PUBLIC_KEY_HEX>` para gerar o par `.exe` + `.msi` com a chave pública Ed25519 comercial embutida.
   - *(Opcional recomendado para Windows SmartScreen)* Assinar os binários `.exe`/`.msi` com certificado Code Signing EV/OV antes da distribuição em massa.
5. **Segurança de Sessão / Dependências:**
   - Avaliar `npm audit` da raiz (4 vulnerabilidades reportadas em devDependencies) antes do fechamento de release.

---

## 5. Testes Obrigatórios que Dependem de Equipamento Físico

Os itens abaixo foram validados em nível de código, protocolo ESC/POS e API Win32 Spooler, mas **não podem ser declarados homologados fisicamente sem bancada real**:

1. **Impressora Térmica 80 mm (USB / Serial via Windows Spooler):**
   - Testar alinhamento real de 48 colunas, acentuação sanitizada, corte parcial/total de guilhotina (`GS V 0`) e impressão contínua sem abertura de janela de navegador (ex.: Epson TM-T20X, Bematech MP-4200 TH, Elgin i8/i9).
2. **Impressora Térmica 58 mm:**
   - Testar alinhamento real de 32 colunas, quebra de nomes longos de produtos e densidade de impressão.
3. **Gaveta de Dinheiro RJ11:**
   - Confirmar disparo físico do solenoide pelo pulso `ESC p 0 25 250` acoplado à impressora térmica durante finalização em dinheiro e comando manual.
4. **Leitor de Código de Barras USB (HID Keyboard Wedge):**
   - Validar leitura rápida EAN-13 / EAN-8 / SKU diretamente no foco da tela do PDV sem perda de dígitos.
5. **Instalação Limpa e Upgrade em Windows 10 e Windows 11:**
   - Executar o `.msi` e o `-setup.exe` em máquina limpa, criar vendas, aplicar um upgrade de versão e comprovar preservação integral do SQLite em `%APPDATA%` e funcionamento após queda real de energia/rede.
6. **Emissão Fiscal (NFC-e / SAT) e TEF Pinpad:**
   - Permanecem reservados como módulos/interfaces desacopladas conforme escopo arquitetural; exigem homologação jurídica, certificado digital A1/A3 e Pinpad físico homologado antes da ativação em produção.
