# Konnexy PDV Core — Guia para Agentes e Engenheiros de Software

Este documento define os princípios obrigatórios e convenções de engenharia para o desenvolvimento do **Konnexy PDV Core**.

## 1. Princípios Absolutos

1. **Valores Monetários em Centavos Inteiros (`INTEGER` / `bigint` / `number` centavos)**:
   - NUNCA utilize números de ponto flutuante (`float`, `double`) para cálculos ou armazenamento de moedas e preços.
   - Exemplo: R$ 10,50 é armazenado e manipulado como `1050`. R$ 0,01 é `1`.
   - Conversões de exibição acontecem exclusivamente na camada de UI de apresentação.

2. **Offline-First Real**:
   - Toda operação essencial do PDV (abertura de caixa, registro de itens, cancelamento, desconto, finalização, suprimento, sangria, fechamento) opera 100% no SQLite local.
   - A indisponibilidade de internet nunca pode impedir nem atrasar a venda no caixa.
   - Mudanças são registradas na tabela `sync_queue` para envio assíncrono à nuvem quando houver conectividade.

3. **Transações Atômicas**:
   - Venda completa, cancelamento, devolução e movimentações de estoque/caixa DEVEM ocorrer dentro de uma única transação atômica (`BEGIN TRANSACTION` ... `COMMIT`).
   - Se qualquer passo falhar (ex: falta de saldo de sessão, erro de validação), a operação inteira sofre `ROLLBACK`.

4. **White Label sem Forks**:
   - Toda personalização de marca (nome, cores, logotipos, CNPJ, dados de contato, recibos, módulos habilitados) é configurável por runtime ou por arquivo de configuração de compilação `brand.config.json`.
   - NUNCA crie branches ou forks separados por cliente. Uma única base de código atende a todos.

5. **Segurança e Privacidade**:
   - NUNCA armazene senhas em texto puro. Utilize algoritmos de hash seguros (ex: Argon2id ou PBKDF2/bcrypt).
   - NUNCA armazene dados sensíveis de cartões (PAN completo, CVV).
   - NUNCA exponha credenciais de banco de dados remoto (Neon PostgreSQL) no cliente. O cliente se comunica apenas com API autenticada por token/licença.

6. **Não Simular Funcionalidades Concluídas**:
   - Se uma funcionalidade ainda não foi implementada, declare explicitamente como pendente ou reserve sua interface/stub documentado. Não crie dados falsos que mascarem a ausência de implementação real.

## 2. Estrutura de Diretórios

```
pdv_white_label/
├── src-tauri/             # Backend Desktop nativo em Rust (Tauri 2)
│   ├── src/
│   │   ├── commands/      # Tauri IPC commands (database, white_label, hardware, etc.)
│   │   ├── db/            # Conexão SQLite local, pool e migrations versionadas
│   │   ├── domain/        # Regras de negócio e modelos Rust
│   │   ├── hardware/      # Abstração de impressoras ESC/POS, gaveta e balança
│   │   ├── white_label/   # Carregamento e validação da configuração de marca
│   │   ├── lib.rs         # Inicialização de plugins e registros de comandos
│   │   └── main.rs
│   ├── Cargo.toml
│   └── tauri.conf.json
├── src/                   # Frontend React 19 + TypeScript Strict + Vite
│   ├── core/              # Regras de negócio puras (cálculo de descontos, troco, validações)
│   ├── design-system/     # Componentes de UI (Radix UI, Tailwind CSS 4, White Label provider)
│   ├── modules/           # Módulos funcionais (pos, products, inventory, financial, etc.)
│   ├── services/          # Camada de comunicação com IPC do Tauri / SQLite
│   ├── shared/            # Tipos globais, formatadores de centavos/data, utilitários
│   ├── white-label/       # Hooks, contextos e temas dinâmicos por cliente
│   ├── App.tsx
│   └── main.tsx
└── tests/                 # Testes automatizados (Vitest e testes de integração)
```

## 3. Checklist de Validação por Pull Request

- [ ] `npm run lint` passa sem erros nem warnings suprimidos indevidamente.
- [ ] `npm run typecheck` (`tsc --noEmit`) passa com modo estrito ativado.
- [ ] `npm run test` passa 100% dos testes unitários e de integração.
- [ ] Nenhum cálculo monetário usando float.
- [ ] Migrations SQL retrocompatíveis com rollback previsto.
- [ ] Auditoria registrada para qualquer ação administrativa ou sensível.
