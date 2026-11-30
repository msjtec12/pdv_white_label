# Mecanismo White Label — Konnexy PDV Core

O **Konnexy PDV Core** foi concebido desde sua raiz arquitetural para ser 100% white label sem necessidade de forks de código ou múltiplos repositórios.

## 1. Modelo de Configuração

A identidade da marca é controlada por duas fontes hierárquicas:
1. **Configuração Padrão de Compilação (`brand.config.json`)**: Embutida no instalador para a revenda/distribuidor.
2. **Configuração de Instalação (`company_settings` no SQLite)**: Customizada em tempo de execução pelo próprio estabelecimento ou técnico credenciado.

### Estrutura do `brand.config.json`
```json
{
  "brandId": "konnexy-default",
  "appName": "Konnexy PDV Core",
  "companyName": "Konnexy Tecnologia Comercial",
  "tradeName": "Konnexy PDV",
  "supportEmail": "suporte@konnexy.com.br",
  "supportPhone": "+55 11 99999-9999",
  "theme": {
    "mode": "light",
    "primaryColor": "#0284c7",
    "primaryHover": "#0369a1",
    "accentColor": "#0ea5e9",
    "borderRadius": "0.5rem",
    "fontFamily": "Inter, system-ui, sans-serif"
  },
  "modules": {
    "dashboard": true,
    "pos": true,
    "products": true,
    "inventory": true,
    "customers": true,
    "suppliers": true,
    "financial": true,
    "reports": true,
    "audit": true,
    "cloudSync": false
  },
  "receipt": {
    "showLogo": true,
    "headerLines": ["Konnexy PDV - Automação Comercial", "CNPJ: 00.000.000/0001-00"],
    "footer": "Obrigado pela preferência! Volte sempre."
  }
}
```

## 2. Injeção Dinâmica de CSS (Tailwind v4)

No carregamento da aplicação (`main.tsx`), o provedor `WhiteLabelProvider`:
1. Lê o estado atual da marca (do arquivo local e do SQLite via Tauri IPC).
2. Converte as cores primárias e de destaque em variáveis CSS HSL / OKLCH e as injeta no `:root`:
   ```css
   :root {
     --color-primary: #0284c7;
     --color-primary-hover: #0369a1;
     --color-accent: #0ea5e9;
     --radius-base: 0.5rem;
   }
   ```
3. Permite alternância em tempo real com hot reload de tema e visualização de branding.

## 3. Customização de Artefatos de Instalação
Para compilar instaladores específicos para clientes ou revendedores:
- Um script automatizado (`scripts/build-branded.mjs`) substitui:
  - `src-tauri/tauri.conf.json` (`productName`, `identifier`, `bundle.icon`).
  - Ícone de atalho e executável do Windows (`.ico`).
  - Arquivo `brand.config.json` com os dados do revendedor.
- Executa a compilação do instalador MSI / NSIS EXE através do `tauri build`.
