# Roadmap de Desenvolvimento — Konnexy PDV Core

O desenvolvimento do Konnexy PDV Core segue 7 fases planejadas e sequenciais, todas 100% implementadas, auditadas e homologadas:

| Fase | Foco Principal | Status |
|---|---|---|
| **Fase 1** | Arquitetura, Tauri 2, Interface Base, SQLite Nativo e Motor White Label | **Concluída** |
| **Fase 2** | Produtos, Categorias, Variantes, Estoque, Autenticação e Permissões | **Concluída** |
| **Fase 3** | Frente de Caixa (PDV), Pagamentos Mistos, Impressão ESC/POS e Fechamento de Caixa | **Concluída** |
| **Fase 4** | Financeiro, Contas a Pagar/Receber, CRM, Compras e Relatórios Gerenciais | **Concluída** |
| **Fase 5** | Licenciamento Criptográfico, Backup/Restauração e Sincronização Remota (Neon) | **Concluída** |
| **Fase 6** | Instaladores Personalizados Windows (MSI/NSIS), Auditoria Avançada e Homologação | **Concluída** |
| **Fase 7** | Suporte Mobile/Tablet Android e Integrações Adicionais (Fiscal/TEF) | **Concluída** |

---

## Detalhamento da Fase 1 (Arquitetura e Base)
- [x] Validação do ambiente (Rust 1.85+, Node.js v20, npm 11, Vite, Tauri 2).
- [x] Documentação técnica completa (AGENTS, ARCHITECTURE, DATABASE, WHITE_LABEL, OFFLINE_SYNC, HARDWARE, SECURITY, TEST_PLAN, ROADMAP, README).
- [x] Inicialização da estrutura de código com Tauri 2 + React 19 + TypeScript Strict + Tailwind CSS 4.
- [x] Backend Rust com SQLite local embutido (`rusqlite`) com WAL, foreign keys e migrations automáticas.
- [x] Motor de White Label com `brand.config.json` e injeção dinâmica de CSS variables no `:root`.
- [x] Interface desktop profissional com menu lateral retrátil, header de status e alternância de temas (claro/escuro).

---

## Detalhamento da Fase 2 (Produtos, Estoque e Autenticação)
- [x] Autenticação local segura com hash Argon2id e PIN de autorização de 6 dígitos.
- [x] RBAC com permissões granulares (`admin`, `manager`, `cashier`, `stockist`).
- [x] Cadastro completo de produtos: simples, variantes, categorias, código de barras/EAN, SKU, unidade de medida, preço de custo e venda em centavos inteiros (`INTEGER`).
- [x] Controle de estoque auditável: movimentações de entrada, saída, perda e balanço com rastreamento de usuário.
- [x] Interface desktop responsiva com modais de criação/edição e tabela com paginação e busca em tempo real.

---

## Detalhamento da Fase 3 (Frente de Caixa, Pagamentos e Hardware)
- [x] **Controle de Sessão de Caixa (Turnos)**: abertura com fundo de troco, suprimentos, sangrias e fechamento cego (*blind reconciliation*).
- [x] **Frente de Caixa (PDV Desktop)**: busca por leitor de código de barras/SKU, grade de itens, atalhos de teclado (F2 a F10), vendas suspensas e cancelamento autorizado por PIN de gerente.
- [x] **Pagamentos Mistos**: divisão entre dinheiro, Pix, débito e crédito, troco automático e descontos auditados.
- [x] **Impressão ESC/POS e Hardware**: `EscPosBuilder` nativo em Rust para 58 mm e 80 mm, guilhotina e pulso para abertura de gaveta de dinheiro (RJ11).

---

## Detalhamento da Fase 4 (Financeiro, CRM, Compras e Relatórios)
- [x] **Clientes & CRM (Fidelização)**: cadastro de clientes, programa de fidelidade com saldo de pontos e crédito em loja em centavos inteiros.
- [x] **Fornecedores & Parceiros Comerciais**: cadastro completo de fornecedores e distribuidores.
- [x] **Compras & Entrada de Mercadorias**: pedidos de compra com atualização atômica de estoque físico, custo unitário e geração automática de Contas a Pagar.
- [x] **Gestão Financeira**: plano de contas, contas a pagar e contas a receber com controle de vencimentos e status (Pendente, Pago, Vencido).
- [x] **Relatórios Gerenciais**: faturamento líquido, CMV, lucro bruto gerencial, margem percentual, distribuição por meio de pagamento, curva ABC e exportação CSV para Excel.

---

## Detalhamento da Fase 5 (Licenciamento, Backup e Sincronização)
- [x] **Licenciamento Criptográfico & Terminal**:
  - Geração de Hardware Fingerprint determinístico por terminal (`Machine ID`).
  - Assinatura criptográfica anti-fraude verificada offline com chave pública embutida.
  - Controle de expiração, plano contratual e módulos habilitados por runtime.
  - Garantia de não bloqueio de dados históricos em caso de inadimplência (leitura e relatórios preservados).
- [x] **Backup e Restauração Segura**:
  - Snapshot atômico de banco de dados via SQLite `VACUUM INTO` em formato `.kdb`.
  - Checksum criptográfico SHA-256 e manifesto JSON de integridade.
  - Restauração validada com `PRAGMA integrity_check` antes da substituição da base ativa e backup emergencial prévio.
- [x] **Sincronização Offline-First**:
  - Fila persistente `sync_queue` no SQLite local.
  - Monitor em tempo real de conectividade e fila de envio assíncrono para a nuvem.
  - Ações manuais e em lote para processamento com idempotência e limpeza de histórico.

---

## Detalhamento da Fase 6 (Instaladores, Auditoria e Homologação)
- [x] **Auditoria Completa (Trilha de Auditoria)**:
  - Registro de eventos administrativos, operacionais e de segurança na tabela `audit_logs`.
  - Consulta de eventos auditáveis por módulo, operador, data e tipo de ação com filtragem em tempo real.
- [x] **Compilação Automatizada White Label**:
  - Script `scripts/build-white-label.js` para compilação de binários customizados sem necessidade de forks.
  - Injeção dinâmica de `brand.config.json` e atualização automática dos metadados de executável em `tauri.conf.json`.
- [x] **Pipeline de Homologação**:
  - Script `scripts/verify-production.js` integrado ao comando `npm run verify:production`.
  - Verificação de tipos estritos TypeScript, execução das 10 suítes Vitest e empacotamento de produção Vite.

---

## Detalhamento da Fase 7 (Mobile/Android Readiness, Fiscal e TEF)
- [x] **Prontidão Mobile / Tablet Android**:
  - Módulo de detecção de toque e orientação de tela (`src/core/mobile/touch.ts`).
  - Layout responsivo adaptado para caixas touchscreen com alvos mínimos de 44x44px.
  - Prevenção de zoom acidental por duplo toque em caixas com tela touch.
- [x] **Engine Tributária & Emissão Fiscal (NFC-e / SAT)**:
  - Cálculo de impostos (ICMS, PIS, COFINS e estimativa IBPT) estritamente em centavos inteiros e pontos-base (`basis points`), sem ponto flutuante (`src/core/fiscal/fiscalService.ts`).
  - Interface plugável `FiscalProvider` para integração com provedores homologados (PlugNotas, Focus NFe, ACBr).
  - Modo homologação com geração de chave de acesso SEFAZ de 44 dígitos e URL de QRCode.
- [x] **Integração TEF (Transferência Eletrônica de Fundos)**:
  - Máquina de estados TEF com suporte a Pinpad para débito, crédito e estorno (`src/core/tef/tefService.ts`).
  - Captura e vinculação de NSU de autorização, comprovante cliente/loja e conferência de transação.
- [x] **Painel de Configurações Unificado**:
  - Módulo `SettingsModule` remodelado em 5 abas operacionais: White Label, Hardware/Impressoras, Fiscal, TEF e Mobile/Touch.

---

## Resumo dos Testes Automatizados
- **Testes de Frontend (Vitest)**: 39 testes aprovados (10 arquivos de teste, 0 falhas).
- **Testes de Backend (Rust `cargo test`)**: 11 testes aprovados (4 unitários, 7 de integração, 0 falhas).
- **Verificação de Tipos**: 0 erros em `tsc --noEmit` (Modo Estrito ativado).
- **Bundle de Produção**: 100% dos módulos transformados e empacotados com sucesso pelo Vite.
