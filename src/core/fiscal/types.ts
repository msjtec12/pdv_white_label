/**
 * Konnexy PDV Core — Módulo Fiscal (NFC-e / NF-e / SAT)
 *
 * Princípios Absolutos:
 * 1. Todos os valores tributários (Base de Cálculo, ICMS, PIS, COFINS) são em centavos inteiros (INTEGER).
 * 2. Emissão fiscal desacoplada em interface de provedor plugável.
 * 3. Validação prévia de NCM, CFOP, CSOSN e alíquotas baseadas em centavos.
 */

export type SefazEnvironment = "homologacao" | "producao";
export type FiscalDocumentType = "nfce_65" | "nfe_55" | "sat_cf_e";

export interface FiscalTaxCalculation {
  itemIndex: number;
  ncm: string;
  cfop: string;
  csosn: string;
  grossValueCents: number;
  discountCents: number;
  netValueCents: number;
  // Alíquotas em pontos-base (ex: 1800 = 18.00%)
  icmsRateBasisPoints: number;
  icmsAmountCents: number;
  pisRateBasisPoints: number;
  pisAmountCents: number;
  cofinsRateBasisPoints: number;
  cofinsAmountCents: number;
  approximateTotalTaxesCents: number; // IBPT estimativa
}

export interface FiscalConfig {
  environment: SefazEnvironment;
  documentType: FiscalDocumentType;
  series: number;
  lastNumber: number;
  cscId: string;
  cscToken: string;
  certificateType: "a1" | "a3" | "cloud";
  certificateExpiryDate?: string;
  enabled: boolean;
}

export interface FiscalEmissionPayload {
  saleId: string;
  customerDocument?: string; // CPF/CNPJ
  customerName?: string;
  items: Array<{
    code: string;
    description: string;
    ncm: string;
    cfop: string;
    unit: string;
    quantityCents: number; // Ex: 1.500 kg = 1500
    unitPriceCents: number;
    totalPriceCents: number;
    discountCents: number;
  }>;
  totalGrossCents: number;
  totalDiscountCents: number;
  totalNetCents: number;
  payments: Array<{
    method: "cash" | "pix" | "debit_card" | "credit_card" | "voucher";
    amountCents: number;
  }>;
}

export interface FiscalEmissionResult {
  success: boolean;
  status: "AUTHORIZED" | "REJECTED" | "CONTINGENCY" | "DENIED" | "STUB_RESERVED";
  xmlAuthorized?: string;
  accessKey?: string;
  protocolNumber?: string;
  qrCodeUrl?: string;
  rejectionReason?: string;
  contingencyReason?: string;
}

/**
 * Interface padronizada para provedores fiscais (PlugNotas, ACBr, Focus NFe, SEFAZ direta).
 */
export interface FiscalProvider {
  name: string;
  configure(config: FiscalConfig): Promise<void>;
  calculateTaxes(items: FiscalEmissionPayload["items"]): FiscalTaxCalculation[];
  emitNfce(payload: FiscalEmissionPayload): Promise<FiscalEmissionResult>;
  cancelNfce(accessKey: string, reason: string): Promise<boolean>;
  checkStatus(): Promise<{ online: boolean; message: string }>;
}
