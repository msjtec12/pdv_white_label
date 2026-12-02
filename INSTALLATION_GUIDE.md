# Guia de Instalação, Atualização, Recuperação e Distribuição — Konnexy PDV White Label

---

## 1. Requisitos do Terminal Windows

- **Sistema Operacional:** Windows 10 (64 bits, 1903+) ou Windows 11 (64 bits).
- **Runtime:** Microsoft Edge WebView2 Runtime (já incluso no Windows 11 e instalado automaticamente pelo instalador no Windows 10).
- **Hardware Recomendado:** 4 GB RAM (mínimo), 500 MB livres em disco (SSD recomendado para SQLite WAL), porta USB/Serial para impressora térmica ESC/POS 58 mm ou 80 mm e leitor de código de barras USB HID.
- **Rede:** Operação 100% offline-first. Internet é necessária apenas quando a sincronização remota em nuvem ou o modo Multi-Caixa estiver habilitado.

---

## 2. Geração de Instaladores White Label por Cliente (Sem Forks)

Cada cliente comercial recebe um `brand.config.json` próprio com `brandId` exclusivo (gerando um `identifier` único, ex.: `com.padariacentral.pdvcore`), garantindo isolamento completo dos dados locais em `%APPDATA%\<identifier>\`.

```powershell
# 1. Validar configuração sem gerar binários (dry-run)
node scripts/build-branded.mjs --brand=clientes/padaria.json --dry-run

# 2. Gerar instaladores EXE (NSIS) + MSI (WiX) com chave pública Ed25519 comercial
node scripts/build-branded.mjs `
  --brand=clientes/padaria.json `
  --public-key=<KONNEXY_LICENSE_PUBLIC_KEY_HEX_64_CHARS> `
  --update-base-url=https://downloads.seudominio.com.br/padaria
```

Artefatos gerados em `dist-installers/<brandId>/`:
- `<AppName>_<versao>_x64-setup.exe` (Instalador NSIS — recomendado para instalação direta no caixa).
- `<AppName>_<versao>_x64_en-US.msi` (Instalador MSI — recomendado para implantação corporativa / GPO).
- `SHA256SUMS.txt` (Hashes SHA-256 para validação de integridade antes de instalar).
- `release-manifest.json` (Metadados de build, `identifier`, diretório `%APPDATA%` isolado e checksums).
- `latest.json` (Manifesto de atualização compatível com verificação SHA-256 e assinatura Ed25519 opcional via `KONNEXY_UPDATER_ED25519_PRIVATE_KEY`).

---

## 3. Instalação Limpa no Terminal do Cliente

1. **Verifique a integridade do instalador** (opcional recomendado):
   ```powershell
   Get-FileHash ".\Konnexy PDV Core_0.1.0_x64-setup.exe" -Algorithm SHA256
   ```
   Compare com o valor presente em `SHA256SUMS.txt`.
2. Execute o `.exe` (ou `.msi`) como usuário do terminal e avance até concluir.
3. Abra o aplicativo pelo atalho da Área de Trabalho ou Menu Iniciar.
4. **Assistente de Primeiro Acesso (Obrigatório):**
   - **Passo 1 (Empresa):** Preencha Razão Social, Nome Fantasia, Nome do PDV (White Label), CNPJ, telefone e e-mail.
   - **Passo 2 (Administrador Exclusivo):** Cadastre o nome do administrador, usuário, **senha forte** (mín. 8 caracteres com letras e números; senhas padrão como `admin123` são bloqueadas) e **PIN exclusivo** (4–8 dígitos; `1234`/`0000` bloqueados).
   - **Passo 3 (Licença `.klic`):** Copie o **Machine ID** exibido (`KNX-XXXX-XXXX-XXXX`), emita a licença no Painel Admin comercial e cole o conteúdo `.klic` (ou avance e importe posteriormente em **Licença & Terminal**).
5. **Implantação Inicial Pós-Login:**
   - **Produtos & Estoque Inicial:** Use **Produtos & Variantes → Importar CSV** (`nome;sku;codigo_barras;unidade;custo;venda;estoque_inicial;estoque_minimo`).
   - **Operadores & RBAC:** Cadastre caixas e gerentes em **Operadores & RBAC** com senhas individuais e permissões mínimas necessárias.
   - **Impressora & Gaveta:** Em **White Label & Ajustes → Hardware & Impressão**, selecione a impressora térmica no Windows Spooler, escolha `58 mm` ou `80 mm`, clique em **Testar Impressão ESC/POS**, **Abrir Gaveta (Teste)** e **Executar Diagnóstico Agora**.
   - **Backup Automático:** Em **Backup & Restauração**, confirme o intervalo (padrão 24h), retenção (padrão 14 cópias) e, se desejar, configure uma pasta secundária (ex.: unidade `D:\BackupsPDV` ou pasta sincronizada).
   - **Sincronização Nuvem / Multi-Caixa (Opcional):** Em **Sincronização & Fila**, informe a URL do Gateway, Installation ID e Bearer Token (criptografado automaticamente via Windows DPAPI). Ative **Modo Multi-Caixa** somente quando a loja operar com 2 ou mais terminais.

---

## 4. Atualização de Versão (Preservando SQLite e Configurações)

Os dados do cliente ficam armazenados **fora** da pasta de instalação do executável, em:
```text
%APPDATA%\<identifier>\
├── pdv_core.db          # Banco SQLite WAL principal
├── pdv_core.db-wal      # Journal WAL ativo
├── license.klic         # Licença assinada Ed25519
└── backups\             # Snapshots manuais e automáticos (.kdb + .kdb.json)
```

### Procedimento Seguro de Upgrade
1. Feche o caixa aberto (se houver) e gere um **Backup Manual** em **Backup & Restauração**.
2. Encerre o aplicativo completamente.
3. Valide o `SHA-256` (e assinatura em `latest.json`, se configurada) do novo instalador compilado com o **mesmo `identifier` (`brandId`)**.
4. Execute o novo `.exe` ou `.msi` por cima da instalação existente.
5. Reabra o aplicativo:
   - O banco `pdv_core.db` e o arquivo `license.klic` permanecem intactos.
   - Eventuais migrations SQLite aditivas são aplicadas automaticamente na inicialização em transação atômica.
   - Usuários, senhas Argon2id, vendas históricas, produtos, configurações White Label e token DPAPI são preservados integralmente.

---

## 5. Recuperação de Desastres (Backup e Restauração)

### Restauração pelo Próprio Aplicativo
1. Acesse **Backup & Restauração** (disponível inclusive se a licença estiver expirada).
2. Localize o snapshot `.kdb` desejado na tabela (validado por SHA-256 + `PRAGMA integrity_check`).
3. Clique em **Restaurar** e digite `RESTAURAR`.
4. O motor Rust cria automaticamente um snapshot emergencial `pre_restore_konnexy_*.kdb` da base atual antes de copiar as páginas online via SQLite Backup API e reaplicar migrations pendentes.

### Recuperação em Nova Máquina (Falha Total de Hardware)
1. Instale o aplicativo na nova máquina com o mesmo `brandId`.
2. Copie o último arquivo `.kdb` (e seu `.kdb.json`) para a nova máquina.
3. Conclua a instalação e utilize o snapshot para restaurar a base em `%APPDATA%\<identifier>\pdv_core.db` (ou via módulo Backup).
4. Copie o novo **Machine ID** do terminal e emita a reemissão de licença `.klic` no Painel Admin.
5. Reinsira o `sync_token` em **Sincronização & Fila** (pois tokens protegidos por Windows DPAPI são vinculados criptograficamente à conta do Windows da máquina original).

---

## 6. Requisitos de Assinatura de Código Windows (Sem Contratar Serviços Pagos nesta Etapa)

O Windows Defender SmartScreen exibe o aviso *"O Windows protegeu o computador"* para executáveis `.exe` e `.msi` que não possuem assinatura digital Authenticode emitida por uma Autoridade Certificadora (CA) comercial confiável pela Microsoft.

### Opções Documentadas para Distribuição Comercial

| Cenário | Custo | Comportamento no Windows | Quando Usar |
|---|---|---|---|
| **1. Distribuição Atual (SHA-256 + Ed25519 `latest.json`)** | Gratuito | SmartScreen exige clique em *"Mais informações → Executar assim mesmo"* na 1ª instalação; integridade garantida por `SHA256SUMS.txt` e assinatura Ed25519 do manifesto. | Homologação, pilotos e implantação assistida por técnico. |
| **2. Certificado Autoassinado Interno (PowerShell `New-SelfSignedCertificate`)** | Gratuito | Confiável apenas em máquinas onde a CA interna foi instalada no repositório `Trusted Root Certification Authorities` (via GPO/TI). | Redes corporativas fechadas com domínio Active Directory. |
| **3. Certificado Code Signing OV / EV Comercial (ex.: DigiCert, Sectigo, SSL.com, Azure Trusted Signing)** | Pago (a contratar pelo cliente/operador comercial no Go-Live em escala) | **EV** ou **Azure Trusted Signing** estabelece reputação imediata no SmartScreen sem alertas para clientes finais; exige armazenamento de chave em HSM/token USB FIPS 140-2 ou nuvem (política CA/B Forum). | Distribuição pública em massa sem suporte assistido. |

### Integração Futura com `signtool.exe` (quando um certificado for adquirido)
- Configurar `bundle.windows.certificateThumbprint` e `bundle.windows.timestampUrl` (`http://timestamp.digicert.com`) no `tauri.conf.json` ou assinar os artefatos em `dist-installers/<brandId>/` com:
  ```powershell
  signtool sign /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 /sha1 <THUMBPRINT> "<instalador>.exe"
  ```
- **Nenhum serviço pago foi contratado nesta etapa**; toda a verificação de integridade dos pacotes e atualizações opera com SHA-256 e criptografia assimétrica Ed25519 sem custo recorrente.
