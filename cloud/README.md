# Serviços em Nuvem — Konnexy PDV Core

O aplicativo desktop Tauri continua 100% offline-first no SQLite local. A Vercel hospeda apenas os três serviços isolados definidos em `vercel.json`:

1. **`admin` (`apps/admin`)**: Painel administrativo comercial em PT-BR (login, dashboard, empresas, instalações, emissão de licenças offline Ed25519, configurações White Label e auditoria/sincronização).
2. **`gateway` (`apps/gateway`)**: Proxy autenticado de borda que encaminha `/api/health`, `/api/admin/*` e `/api/sync/*` ao serviço `core` pelo binding `PDV_CORE_URL`.
3. **`core` (`apps/core`)**: API Express conectada ao Neon PostgreSQL (`konnexy_pdv`) via `DATABASE_URL`.

## Variáveis de Ambiente (Servidor — Nunca expor ao frontend ou Git)

- `DATABASE_URL` (serviço `core`): connection string do Neon PostgreSQL (`konnexy_pdv`).
- `ADMIN_EMAIL` (serviço `core`): e-mail do administrador comercial.
- `ADMIN_PASSWORD_HASH` (serviço `core`): hash `scrypt` no formato `<32-hex-salt>:<128-hex-digest>`.
- `LICENSE_ED25519_PRIVATE_KEY` (serviço `core`): chave privada Ed25519 (seed 64 hex ou PEM PKCS#8) usada exclusivamente no servidor para assinar licenças `.klic`. Nunca embutir no aplicativo desktop.
- `PDV_CORE_URL` (serviço `gateway`): injetada automaticamente pela Vercel via binding de serviço.

## Migrations Aditivas (Preservam Dados Existentes)

Execute na ordem (todas usam `IF NOT EXISTS` e nunca recriam tabelas):

1. `cloud/migrations/001_initial.sql`
2. `cloud/migrations/002_admin.sql`
3. `cloud/migrations/003_commercial_homologation.sql`
