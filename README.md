# Konnexy PDV Core — White Label

Sistema profissional de gestão comercial e ponto de venda (PDV) desktop offline-first, modular, white label e distribuível.

## 🚀 Tecnologias Principais

- **Desktop Framework**: [Tauri 2](https://v2.tauri.app/) (Rust nativo de alta performance e baixo consumo de memória).
- **Frontend**: [React 19](https://react.dev/), [TypeScript](https://www.typescriptlang.org/) (strict mode), [Vite](https://vitejs.dev/).
- **Design System & Estilização**: [Tailwind CSS 4](https://tailwindcss.com/), [Radix UI](https://www.radix-ui.com/), [Lucide Icons](https://lucide.dev/).
- **Gerenciamento de Estado**: [TanStack Query](https://tanstack.com/query), [React Hook Form](https://react-hook-form.com/), [Zod](https://zod.dev/).
- **Persistência Local**: [SQLite](https://www.sqlite.org/) embarcado (`rusqlite bundled` com modo WAL e integridade referencial).
- **White Label**: Injeção dinâmica de temas, dados da empresa e módulos via `brand.config.json` e tabela de banco de dados.
- **Qualidade & Testes**: [Vitest](https://vitest.dev/), Linting estrito e validação de tipos.

## 📁 Estrutura do Projeto

Consulte [ARCHITECTURE.md](ARCHITECTURE.md) e [AGENTS.md](AGENTS.md) para detalhes da arquitetura modular e diretrizes de desenvolvimento.

## 🛠️ Execução em Desenvolvimento

```bash
# 1. Instalar dependências do frontend
npm install

# 2. Executar em modo desenvolvimento web
npm run dev

# 3. Executar como aplicativo desktop nativo Tauri 2
npm run tauri dev
```

## 🧪 Testes e Verificação de Qualidade

```bash
npm run lint       # Executa verificação de código
npm run typecheck  # Checagem estrita de tipos TypeScript
npm run test       # Executa suíte de testes com Vitest
```
