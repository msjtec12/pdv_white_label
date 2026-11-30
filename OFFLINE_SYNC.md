# Arquitetura Offline-First e Sincronização Remota

## 1. Princípios de Operação Offline-First

1. **Autonomia Local**: Todas as operações críticas (Venda no PDV, Movimentação de Estoque, Caixa e Emissão de Recibos) operam no banco local SQLite, independentemente de conexão ativa com a internet.
2. **Padrão Outbox Transacional**: Toda mutação local gera concomitantemente um registro na tabela `sync_queue` dentro da mesma transação atômica.
3. **Idempotência**: Cada evento de sincronização possui um UUID único (`sync_id`). O servidor remoto ignora eventos duplicados.
4. **Tentativas com Backoff Exponencial**: Caso haja falha de conexão com a API do Neon PostgreSQL, a rotina de sincronização aguarda intervalos crescentes (1s, 2s, 5s, 15s, 60s) evitando sobrecarga.

## 2. Resolução de Conflitos

- **Vendas e Pagamentos**: Não sofrem conflito de sobreposição pois são imutáveis e baseadas em UUIDs únicos gerados localmente no terminal.
- **Cadastros (Produtos e Preços)**: Seguem a regra de "Last Write Wins" baseada no timestamp ISO 8601 UTC auditado, ou confirmação manual pelo operador quando a discrepância de versão for detectada.
- **Estoque entre Múltiplos Terminais Offline**:
  - Cada terminal mantém sua cota local ou opera com registro delta de movimentação (`stock_movements`).
  - No momento da reconexão, a nuvem agrega os deltas de movimentação de todos os caixas, recalculando o saldo global de estoque com auditoria completa.

## 3. Segurança na Comunicação Remota

- O aplicativo cliente NUNCA armazena a string de conexão direta do PostgreSQL Neon.
- A comunicação com a nuvem ocorre através de uma API Gateway autenticada via mTLS ou JWT assinado contendo a chave de identificação da licença do cliente.
- Isolamento estrito de dados por cliente (Tenant ID).
