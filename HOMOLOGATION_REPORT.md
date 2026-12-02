# Relatório de Homologação Comercial — Konnexy PDV White Label

- **Repositório:** `msjtec12/pdv_white_label`
- **Branch homologada:** `feat/commercial-admin` *(sem merge automático na `main` e sem deploy automático em produção)*
- **Data desta rodada de hardening:** 2026-12-02
- **Arquitetura preservada:** Tauri 2 + Rust + React 19 + TypeScript Strict + SQLite WAL (Offline-First) + Vercel Services (`admin`, `gateway`, `core`) + Neon PostgreSQL (`konnexy_pdv`).

---

## 1. Resumo das Correções P0, P1 e P2

### P0 — Segurança e Integridade (`0f2787c`)
1. **Argon2id + Migração Transparente:** `src-tauri/src/auth/mod.rs` migrado para Argon2id v19 com salt aleatório individual (`OsRng`). Hashes legados `sha256$1000$...` são verificados em tempo constante e promovidos automaticamente para `$argon2id$` no primeiro login (`PASSWORD_UPGRADED_ARGON2ID`).
2. **Assistente de Primeiro Acesso & Bloqueio de Credenciais Padrão:** Migration 7 (`app_security_state` + `users.must_change_password`), bloqueio backend de `admin / admin123` em instalações novas, remoção das credenciais pré-preenchidas em `LoginView.tsx` e novo `FirstAccessWizard.tsx`.
3. **Sessão Autoritativa, RBAC e Validação IPC em Rust:** `SessionManager` gerenciado em Rust com bloqueio de terminal, throttling contra força bruta (5 falhas → 30s), anti-spoofing de `cashier_id`/`user_id`, validação de permissões (`users.manage`, `settings.manage`, `inventory.adjust`, `financial.manage`, `crm.manage`, `purchases.manage`, `pos.*`) em todos os comandos IPC e validação backend de permissão `pos.cancel_sale` no cancelamento de vendas.
4. **Política Explícita de Licenciamento Ed25519:** Enforcement de módulos licenciados nos comandos mutantes Rust, janela explícita de **7 dias de tolerância offline (`grace_offline`)** após vencimento, modo `read_only_historical` após carência/revogação/adulteração e preservação absoluta de consultas históricas, relatórios, auditoria, backups e exportações.

### P1 — Sincronização, Implantação e Distribuição Comercial (`bd06b4f`)
1. **Windows DPAPI (`src-tauri/src/security/dpapi.rs`):** Criptografia nativa do `sync_token` via `crypt32.dll` (`CryptProtectData` / `CryptUnprotectData`), armazenado como `dpapi:<hex>` com migração transparente.
2. **Worker de Sincronização em Segundo Plano:** Thread dedicada com conexão SQLite própria (`busy_timeout=5s` + WAL, zero trava na UI), lock de concorrência atômico (`SyncWorkerState` / `AtomicBool`), backoff exponencial (15s → 300s) com jitter (±20%) e execução combinada de push + pull multi-caixa + backup automático agendado.
3. **Proteção contra Sobrescrita Silenciosa de Conflitos Financeiros:** Pull multi-caixa registra conflitos explícitos em `sync_conflicts` sempre que detectar venda com total/status divergente, preço local mais recente divergente ou saldo negativo por concorrência offline.
4. **Indicadores Operacionais & Experiência de Implantação:** Indicadores em tempo real na `Navbar.tsx` e `SyncModule.tsx` (status online/offline, sincronizando, pendências, última sync, conflitos, DPAPI); importação CSV de produtos e estoque inicial (`import_products_csv` + modal em `ProductsModule.tsx`); configuração de backup automático com retenção (`backup_settings` + `BackupModule.tsx`); seleção real de impressoras Windows Spooler + teste ESC/POS + teste de gaveta + painel de diagnóstico de conexão e equipamentos em `SettingsModule.tsx`.
5. **Distribuição Comercial (`scripts/build-branded.mjs`):** Validação de `brandId`/`identifier` exclusivo por cliente, isolamento garantido em `%APPDATA%\<identifier>\pdv_core.db`, preservação de dados durante upgrades e emissão de `SHA256SUMS.txt`, `release-manifest.json` e manifesto assinável `latest.json`.

### P2 — Performance e Qualidade (`bd06b4f`)
1. **Lazy Loading de Módulos Secundários:** `React.lazy` + `Suspense` em `src/App.tsx` reduziu o bundle principal de **532 kB** para **383,82 kB** (gzip 108,80 kB), eliminando o alerta de chunk > 500 kB.
2. **Eliminação de Consulta N+1:** `list_products` reescrito de `N+1` queries para 2 queries agrupadas em `HashMap`.
3. **Índices Aditivos SQLite (Migration 8) e Neon (`cloud/migrations/004_performance_indexes.sql`):** Índices compostos para relatórios de vendas, itens, pagamentos, auditoria, catálogo ativo e pull multi-caixa.
4. **Benchmark de Volume (`perf_volume_test.rs`):** Validado com **2.000 produtos + 500 vendas** (1.000 itens + 500 pagamentos), confirmando uso de índice composto via `EXPLAIN QUERY PLAN` e latências bem abaixo do limite interativo.
5. **Classificação `npm audit`:** Vulnerabilidades documentadas por impacto real em [SECURITY.md](file:///c:/Users/massa/Desktop/pdv_white_label/SECURITY.md) sem aplicar `--force` cegamente.

---

## 2. Evidências Automatizadas Comprovadas

Comando oficial: `npm run verify:production` — **EXIT CODE 0 (100% APROVADO)**. Detalhamento completo em [TEST_REPORT.md](file:///c:/Users/massa/Desktop/pdv_white_label/TEST_REPORT.md).

- **TypeScript Strict (`tsc --noEmit`):** 0 erros.
- **Vitest:** 40/40 testes aprovados (10/10 arquivos).
- **Desktop Vite Build:** 1.645 módulos; bundle inicial `383.82 kB` + 13 chunks lazy-loaded.
- **Admin Vite Build:** `40.86 kB` compilado sem erros.
- **Cloud E2E (`apps/core/cloud.test.mjs`):** 2/2 suítes aprovadas (inclui isolamento multi-tenant Empresa A vs Empresa B).
- **Rust Check & Test (`cargo test`):** **28/28 testes aprovados** em 12 alvos (inclui `security_p0_test`, `sync_p1_test`, `perf_volume_test`, `security::dpapi::tests`).
- **Build White Label EXE + MSI (com chave pública Ed25519 embutida):**
  - `Konnexy PDV Core_0.1.0_x64_en-US.msi` (9,09 MiB) — SHA-256: `189cc9932ae3569eb8af76155ab039cb6d594b3bc5189fb91d2137d3b4127a69`
  - `Konnexy PDV Core_0.1.0_x64-setup.exe` (6,27 MiB) — SHA-256: `7cb648eaedc4e515724001ec16dd2a9af9695954701abbceefe1402a22c9fc13`

---

## 3. Checklist Obrigatório de Homologação Física (Bancada Real)

> **IMPORTANTE:** Nenhum item abaixo foi declarado aprovado sem equipamento físico real. Todos devem ser validados em bancada comercial antes do Go-Live em produção.

| # | Cenário de Bancada Real | Critério de Aceite | Status |
|---|---|---|---|
| 1 | **Windows 10 (x64)** | Instalação limpa via `.exe` e `.msi`, conclusão do Assistente de Primeiro Acesso, abertura/fechamento de caixa e persistência em `%APPDATA%\<identifier>`. | [ ] Pendente bancada física |
| 2 | **Windows 11 (x64)** | Instalação limpa via `.exe` e `.msi`, comportamento SmartScreen documentado, DPAPI protegendo `sync_token` após reinício do Windows. | [ ] Pendente bancada física |
| 3 | **Impressora Térmica 58 mm** | Teste ESC/POS em 32 colunas, acentuação PT-BR sanitizada, quebra correta de nomes longos de produtos e cupom de venda real. | [ ] Pendente equipamento real |
| 4 | **Impressora Térmica 80 mm** | Teste ESC/POS em 48 colunas, corte parcial de guilhotina (`GS V 0`), impressão direta via Windows Spooler sem pop-up de navegador. | [ ] Pendente equipamento real |
| 5 | **Leitor de Código de Barras USB (HID)** | Bipagem rápida sequencial de EAN-13 / EAN-8 / SKU no campo do PDV sem perda de dígitos nem foco perdido. | [ ] Pendente equipamento real |
| 6 | **Gaveta de Dinheiro (RJ11)** | Abertura física do solenoide pelo comando `ESC p 0 25 250` na finalização em dinheiro e no botão de teste em Configurações. | [ ] Pendente equipamento real |
| 7 | **Queda de Conexão (Internet)** | Desconectar cabo/Wi-Fi durante vendas intensas; confirmar zero lentidão no PDV, acúmulo em `sync_queue` e envio automático pelo worker ao reconectar (backoff+jitter). | [ ] Pendente bancada física |
| 8 | **Interrupção Durante uma Venda** | Encerrar o processo abruptamente no meio da montagem/finalização de venda; reabrir o PDV e validar integridade SQLite WAL (`PRAGMA integrity_check = ok`) sem meia-transação. | [ ] Pendente bancada física |
| 9 | **Reinicialização Inesperada (Queda de Energia)** | Simular desligamento abrupto em máquina de teste; reabrir o sistema, validar recuperação automática do WAL e consistência do saldo de caixa e estoque. | [ ] Pendente bancada física |
| 10 | **Backup e Restauração Completa** | Gerar snapshot manual e automático, verificar SHA-256, excluir/alterar registros de teste, restaurar snapshot validado e comprovar recuperação integral + criação do snapshot `pre_restore_*`. | [ ] Pendente bancada física |
| 11 | **Atualização de Versão (Upgrade)** | Instalar versão `0.1.0`, registrar produtos e vendas, instalar pacote superior sobre o mesmo `identifier` e confirmar 100% de preservação do SQLite, licença `.klic` e configurações. | [ ] Pendente bancada física |
| 12 | **Operação com Dois Terminais (Multi-Caixa)** | Configurar Caixa 01 e Caixa 02 na mesma empresa (Modo Multi-Caixa ativo); vender no Caixa 01, validar sincronização de catálogo/delta de estoque no Caixa 02 e revisar conflito simulado offline em `sync_conflicts`. | [ ] Pendente bancada física |

---

## 4. Riscos Residuais Conhecidos

1. **Assinatura de Código Windows (Authenticode):** Sem certificado Code Signing pago (OV/EV), o Windows SmartScreen exibirá aviso de editor desconhecido na primeira execução do `.exe`/`.msi`. Fluxo de verificação SHA-256 e requisitos de certificação documentados em [INSTALLATION_GUIDE.md](file:///c:/Users/massa/Desktop/pdv_white_label/INSTALLATION_GUIDE.md).
2. **NFC-e e TEF Pinpad:** Explicitamente fora de escopo desta etapa (interfaces desacopladas preservadas sem simulação de emissão fiscal real).
3. **Migration `004_performance_indexes.sql` no Neon:** Aditiva e pronta em repositório; aguarda janela aprovada de manutenção para aplicação no banco Neon de produção.
4. **Atualizações maiores de dependências (`zod` v4 e `vitest` v4):** Classificadas como baixo/nulo risco em produção em [SECURITY.md](file:///c:/Users/massa/Desktop/pdv_white_label/SECURITY.md); agendadas para janela dedicada de manutenção sem `--force`.
