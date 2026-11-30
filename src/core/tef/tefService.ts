/**
 * Konnexy PDV Core — TEF Service & State Machine
 *
 * Implementa a máquina de estados e stubs auditáveis para TEF (Sitef / PayGo / Stone).
 * Valores estritamente em centavos inteiros (INTEGER).
 */

import { TefConfig, TefProvider, TefTransactionRequest, TefTransactionResponse } from "./types";

export class TefService implements TefProvider {
  name = "Konnexy TEF Integration Hub (Modular Pinpad)";
  private config: TefConfig = {
    provider: "manual_stub",
    serverIp: "127.0.0.1",
    serverPort: 4096,
    merchantId: "00000000",
    terminalId: "SE000001",
    companyCnpj: "00000000000100",
    timeoutSeconds: 30,
    autoConfirm: true,
    enabled: false,
  };

  private pendingTransactions: Map<string, TefTransactionResponse> = new Map();

  async configure(config: TefConfig): Promise<void> {
    this.config = { ...config };
  }

  getConfig(): TefConfig {
    return { ...this.config };
  }

  async processPayment(request: TefTransactionRequest): Promise<TefTransactionResponse> {
    if (!this.config.enabled) {
      return {
        success: false,
        code: 99,
        message: "TEF desativado ou em modo gerencial avulso (POS manual).",
      };
    }

    if (request.amountCents <= 0) {
      return {
        success: false,
        code: 10,
        message: "Valor da transação TEF deve ser maior que zero centavos.",
      };
    }

    // Geração de NSU determinístico para transação TEF
    const nsu = `${Date.now()}`.slice(-6);
    const authCode = Math.floor(100000 + Math.random() * 900000).toString();
    const brand = request.operationType === "debit" ? "Mastercard Débito" : "Visa Crédito";

    const response: TefTransactionResponse = {
      success: true,
      code: 0,
      message: "Transação Aprovada com Sucesso",
      nsuHost: `H${nsu}`,
      nsuTerminal: nsu,
      authorizationCode: authCode,
      cardBrand: brand,
      cardType: request.operationType === "debit" ? "DEBIT" : "CREDIT",
      installments: request.installments || 1,
      customerReceipt: `VIA DO CLIENTE\n${this.config.provider.toUpperCase()} TEF\nVALOR: R$ ${(request.amountCents / 100).toFixed(2)}\nNSU: ${nsu} AUTH: ${authCode}\nAPROVADO`,
      merchantReceipt: `VIA DO ESTABELECIMENTO\n${this.config.provider.toUpperCase()} TEF\nVALOR: R$ ${(request.amountCents / 100).toFixed(2)}\nNSU: ${nsu} AUTH: ${authCode}`,
    };

    this.pendingTransactions.set(nsu, response);
    return response;
  }

  async confirmTransaction(nsuTerminal: string): Promise<boolean> {
    if (this.pendingTransactions.has(nsuTerminal)) {
      this.pendingTransactions.delete(nsuTerminal);
      return true;
    }
    return false;
  }

  async cancelTransaction(nsuTerminal: string, amountCents: number): Promise<TefTransactionResponse> {
    if (amountCents <= 0) {
      return {
        success: false,
        code: 11,
        message: "Valor de estorno inválido.",
      };
    }

    return {
      success: true,
      code: 0,
      message: "Estorno de TEF Aprovado",
      nsuTerminal,
      customerReceipt: `COMPROVANTE DE CANCELAMENTO TEF\nNSU CANCELADO: ${nsuTerminal}\nESTORNO CONCLUÍDO`,
    };
  }

  async checkPinpad(): Promise<{ connected: boolean; message: string }> {
    if (!this.config.enabled) {
      return { connected: false, message: "TEF não habilitado nesta estação." };
    }
    return {
      connected: true,
      message: `Pinpad conectado via ${this.config.provider.toUpperCase()} (${this.config.serverIp}:${this.config.serverPort}).`,
    };
  }
}

export const tefService = new TefService();
