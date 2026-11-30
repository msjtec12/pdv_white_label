# Plano de Testes Automatizados e Homologação — Konnexy PDV Core

## 1. Estratégia de Testes

A integridade do PDV é garantida através de uma pirâmide rigorosa de testes:

```
         / \
        / E2E \       Validação de fluxo de caixa e venda completa
       /-------\
      / Integr. \     Testes de IPC Tauri, SQLite nativo e White Label
     /-----------\
    /  Unitários  \   Cálculos em centavos, troco, descontos, Zod schemas
   /---------------\
```

## 2. Cenários Obrigatórios de Teste

### 2.1 Frente de Caixa & Regras Financeiras
- [ ] **Arredondamento e Centavos**: Garantir precisão decimal absoluta em vendas de múltiplos itens com centavos fracionados e descontos percentuais.
- [ ] **Pagamento Misto**: Venda com pagamento composto (ex: Dinheiro + Pix + Cartão) deve somar o total exato sem sobras ou faltas.
- [ ] **Cálculo de Troco**: Validar cálculo de troco para pagamentos em dinheiro com valor entregue superior ao total.
- [ ] **Cancelamento Atômico**: Cancelamento de venda deve estornar simultaneamente o saldo do caixa e o estoque dos itens, registrando auditoria.

### 2.2 Estoque & Movimentações
- [ ] **Impedir Estoque Negativo não Autorizado**: Testar venda com quantidade superior ao saldo em estoque quando o parâmetro de bloqueio estiver ativo.
- [ ] **Entradas Fracionadas**: Produtos por KG/Litro fracionados (ex: 1.450 kg) com cálculo preciso de preço unitário e valor total.

### 2.3 Resiliência e Offline
- [ ] **Operação sem Conexão**: Sistema inicializa e realiza vendas completas sem falhas mesmo sem acesso à rede.
- [ ] **Fila Outbox**: Todas as mutações locais são registradas em `sync_queue` aguardando envio.

### 2.4 White Labeling
- [ ] **Carregamento de Cores e Marca**: Mudança no `brand.config.json` ou tabela `company_settings` altera instantaneamente as variáveis de CSS e os dados nos comprovantes.
