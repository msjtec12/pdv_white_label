# Arquitetura do Sistema — Konnexy PDV Core

## 1. Visão Geral

O **Konnexy PDV Core** é uma aplicação desktop nativa desenvolvida com **Tauri 2**, combinando a performance, segurança e integração de baixo nível do **Rust** com a produtividade e riqueza de interface do **React 19**, **TypeScript** e **Tailwind CSS 4**.

```mermaid
graph TD
    UI[React 19 + TypeScript + Tailwind 4] --> |Tauri IPC Commands| RustCore[Rust Backend - Tauri 2]
    UI --> |Theme & Tokens| WhiteLabelEngine[White Label Engine]
    
    subgraph "Camada Nativa (Rust)"
        RustCore --> DB[SQLite Local + Bundled Migrations]
        RustCore --> Hardware[Abstração de Hardware: ESC/POS, Impressoras Windows]
        RustCore --> AuthAudit[Autenticação, Hashing & Auditoria]
        RustCore --> SyncOutbox[Fila Persistente de Sincronização]
    end

    subgraph "Nuvem (Opcional & Isolada por Tenant)"
        SyncOutbox -.-> |HTTPS REST/gRPC Seguro| CloudGateway[API Gateway / Auth]
        CloudGateway -.-> TenantDB[(Neon PostgreSQL por Cliente)]
    end
```

## 2. Camadas do Sistema

### 2.1 Interface de Usuário (Frontend)
- **Framework**: React 19 executado via Vite no WebView do sistema operacional (WebView2 no Windows).
- **Design System**: Baseado em Radix UI com estilização Tailwind CSS v4. Usa variáveis de CSS dinâmicas injetadas pelo motor White Label.
- **Gerenciamento de Estado**:
  - Estado de Servidor/Banco: TanStack Query (cache e invalidação reativa).
  - Estado de Formulários: React Hook Form com schemas Zod.
  - Estado Efêmero Local: Zustand / React Context para carrinho do PDV e sessão ativa.

### 2.2 Camada de Aplicação e Serviços
- Encapsula as chamadas de IPC do Tauri com tipagem estrita via TypeScript interfaces.
- Provê fallback para mock de desenvolvimento em ambiente puramente web/browser quando necessário, sem afetar o executável Tauri de produção.

### 2.3 Camada Nativa (Rust Backend)
- **Segurança de Memória**: O Rust gerencia o ciclo de vida de conexões, hashing criptográfico de senhas e acesso direto a portas e drivers de hardware.
- **SQLite Nativo**: Gerenciado via `rusqlite` com a flag `bundled`. Garante que uma engine SQLite estável e compilada estaticamente seja distribuída dentro do binário, sem depender de DLLs externas do Windows.
- **Migrações Automáticas**: Na inicialização do aplicativo (`setup`), o Rust executa o pipeline de migrações SQL versionadas de forma transacional.

### 2.4 Persistência Offline-First
- Todas as tabelas de entidades de negócio residem no SQLite local.
- IDs de entidades são gerados usando UUID v4 (strings canônicas de 36 caracteres) para garantir unicidade mesmo em cenários de múltiplos caixas offline sem colisão.
- Toda escrita local que requer replicação é salva simultaneamente na tabela `sync_queue`.

### 2.5 White Labeling Arquitetural
- A configuração da marca reside em um arquivo `brand.config.json` e pode ser sobrescrita pelo registro do banco de dados local na tabela `app_config`.
- As variáveis CSS (`--primary`, `--primary-foreground`, `--background`, `--accent`, etc.) são injetadas no elemento `:root` do DOM na inicialização e em tempo de execução, garantindo troca instantânea de tema e cores sem recompilação.

## 3. Preparação Multiplataforma (Windows e Android)
- Toda a lógica de acesso a hardware e arquivos utiliza traits de Rust ou abstrações condicionais `#[cfg(target_os = "windows")]` e `#[cfg(target_os = "android")]`.
- A interface de usuário foi projetada com layout fluido e suporte a toque para facilitar compilações futuras para tablets Android de ponto de venda móvel.
