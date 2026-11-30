/**
 * Konnexy PDV Core — Módulo TEF (Transferência Eletrônica de Fundos)
 *
 * Interfaces e stubs para integração com Pinpads (Sitef, PayGo, Stone TEF, Auttar).
 * Todos os valores em centavos inteiros (INTEGER).
 */

export type TefProviderType = "sitef" | "paygo" | "stone" | "auttar" | "manual_stub";
export type TefOperationType = "credit" | "debit" | "voucher" | "pix_pinpad" | "cancellation";

export interface TefConfig {
  provider: TefProviderType;
  serverIp: string;
  serverPort: number;
  merchantId: string;
  terminalId: string;
  companyCnpj: string;
  timeoutSeconds: number;
  autoConfirm: boolean;
  enabled: boolean;
}

export interface TefTransactionRequest {
  operationType: TefOperationType;
  amountCents: number;
  installments?: number;
  saleReferenceId: string;
  operatorId: string;
}

export interface TefTransactionResponse {
  success: boolean;
  code: number;
  message: string;
  nsuHost?: string;
  nsuTerminal?: string;
  authorizationCode?: string;
  cardBrand?: string; // Visa, Mastercard, Elo, etc.
  cardType?: "CREDIT" | "DEBIT" | "VOUCHER";
  installments?: number;
  customerReceipt?: string;
  merchantReceipt?: string;
}

export interface TefProvider {
  name: string;
  configure(config: TefConfig): Promise<void>;
  processPayment(request: TefTransactionRequest): Promise<TefTransactionResponse>;
  confirmTransaction(nsuTerminal: string): Promise<boolean>;
  cancelTransaction(nsuTerminal: string, amountCents: number): Promise<TefTransactionResponse>;
  checkPinpad(): Promise<{ connected: boolean; message: string }>;
}
