# Políticas de Segurança e Controle de Acesso — Konnexy PDV Core

## 1. Autenticação e Hashing de Senhas

- As senhas dos operadores e administradores são armazenadas exclusivamente utilizando hash criptográfico seguro (Argon2id ou PBKDF2 com salt aleatório por usuário).
- Suporte a PIN rápido de 4 a 6 dígitos para autorização de operações no caixa (descontos acima do limite, cancelamento de item, sangria).

## 2. Controle de Acesso Baseado em Funções (RBAC)

O sistema conta com 4 papéis base de acesso:
1. **Administrador (`admin`)**: Acesso total a configurações white label, usuários, relatórios financeiros e backups.
2. **Gerente (`manager`)**: Acesso a estoque, compras, autorização de cancelamentos e conferência de caixa.
3. **Caixa (`cashier`)**: Operação do PDV, abertura/fechamento do próprio caixa, sangria e suprimento.
4. **Operador (`operator`)**: Consulta rápida de preços e cadastro básico de clientes.

### Permissões Granulares
- `pos.apply_discount`: Permite aplicar descontos percentuais ou fixos.
- `pos.cancel_item`: Permite cancelar item lançado na venda atual.
- `pos.cancel_sale`: Permite cancelar venda já finalizada.
- `pos.bleed_cash`: Permite realizar sangria de valores.
- `pos.supply_cash`: Permite realizar suprimento de valores.
- `inventory.adjust`: Permite alterar saldos de estoque fora de inventário formal.
- `financial.view_profit`: Permite visualizar margens e relatórios de lucratividade.

## 3. Integridade e Auditoria Imutável

- Toda ação sensível (login, cancelamento, alteração de preço, abertura de gaveta) gera um registro append-only na tabela `audit_logs`.
- Logs contêm identificador de usuário, ação executada, dados anteriores e novos em formato JSON estruturado, além de carimbo temporal ISO 8601.
