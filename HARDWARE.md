# Abstração de Hardware Comercial — Konnexy PDV Core

## 1. Visão Geral

O módulo nativo de hardware em Rust abstrai os periféricos de ponto de venda mais comuns do mercado brasileiro e internacional, eliminando caixas de diálogo do navegador (`window.print()`).

## 2. Tipos de Dispositivos Suportados

1. **Impressoras Térmicas Não Fiscais (58 mm e 80 mm)**:
   - Conexão via USB, Spooler do Windows (WinSpool API nativa) ou Serial (COM).
   - Protocolo padrão **ESC/POS** implementado nativamente:
     - Formatação de texto (negrito, sublinhado, alinhamento).
     - Impressão de código de barras 1D (EAN-13, Code 128) e 2D (QR Code Pix).
     - Comando nativo de acionamento de corte de guilhotina (`GS V 0` / `GS V 1`).
     - Acionamento elétrico de gaveta de dinheiro (`ESC p m t1 t2`).

2. **Leitores de Código de Barras**:
   - Suporte transparente via HID (teclado virtual USB) com detecção inteligente de sufixo `Enter` e buffer de entrada rápida.
   - Suporte opcional a leitura contínua via porta serial/COM sem foco de janela.

3. **Gavetas de Dinheiro**:
   - Acionadas via pulso elétrico enviado através da porta RJ11/RJ12 da própria impressora térmica após a confirmação da venda ou suprimento/sangria.

4. **Balanças Comerciais (Check-out)**:
   - Protocolo Toledo / Filizola padrão via porta Serial RS-232 / USB Virtual COM para pesagem automática de produtos fracionados (KG).

## 3. Diagnóstico e Testes
- A interface de configurações disponibiliza uma ferramenta de teste de impressão direta, permitindo validar densidade, margem, corte de papel e abertura de gaveta em um clique.
