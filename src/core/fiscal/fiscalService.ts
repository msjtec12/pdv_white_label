/**
 * Konnexy PDV Core — Fiscal Service & Engine de Cálculo Tributário
 *
 * Cálculo de tributos 100% em centavos inteiros (INTEGER) e pontos-base (basis points).
 * Alíquotas: 1800 bp = 18.00%.
 * Math: Math.round((valorCentavos * aliquotaBp) / 10000).
 */

import {
  FiscalConfig,
  FiscalEmissionPayload,
  FiscalEmissionResult,
  FiscalProvider,
  FiscalTaxCalculation,
} from "./types";

export class FiscalService implements FiscalProvider {
  name = "Konnexy Fiscal Core (Stub & Tax Engine)";
  private config: FiscalConfig = {
    environment: "homologacao",
    documentType: "nfce_65",
    series: 1,
    lastNumber: 0,
    cscId: "000001",
    cscToken: "PROVISORIO-HOMOLOGACAO-CSC",
    certificateType: "a1",
    enabled: false,
  };

  async configure(config: FiscalConfig): Promise<void> {
    this.config = { ...config };
  }

  getConfig(): FiscalConfig {
    return { ...this.config };
  }

  /**
   * Calcula tributos estritamente com aritmética de inteiros (centavos e basis points).
   */
  calculateTaxes(items: FiscalEmissionPayload["items"]): FiscalTaxCalculation[] {
    return items.map((item, index) => {
      const netCents = Math.max(0, item.totalPriceCents - item.discountCents);

      // Alíquotas padrão aproximadas para Simples Nacional / Varejo
      // ICMS estimado: 18.00% = 1800 bp
      // PIS estimado: 1.65% = 165 bp
      // COFINS estimado: 7.60% = 760 bp
      // IBPT estimado: 25.00% = 2500 bp
      const icmsRateBasisPoints = 1800;
      const pisRateBasisPoints = 165;
      const cofinsRateBasisPoints = 760;
      const ibptRateBasisPoints = 2500;

      const icmsAmountCents = Math.round((netCents * icmsRateBasisPoints) / 10000);
      const pisAmountCents = Math.round((netCents * pisRateBasisPoints) / 10000);
      const cofinsAmountCents = Math.round((netCents * cofinsRateBasisPoints) / 10000);
      const approximateTotalTaxesCents = Math.round((netCents * ibptRateBasisPoints) / 10000);

      return {
        itemIndex: index + 1,
        ncm: item.ncm || "00000000",
        cfop: item.cfop || "5102",
        csosn: "102",
        grossValueCents: item.totalPriceCents,
        discountCents: item.discountCents,
        netValueCents: netCents,
        icmsRateBasisPoints,
        icmsAmountCents,
        pisRateBasisPoints,
        pisAmountCents,
        cofinsRateBasisPoints,
        cofinsAmountCents,
        approximateTotalTaxesCents,
      };
    });
  }

  /**
   * Reserva formal de emissão NFC-e conforme item 6 do AGENTS.md e Requisito 18.
   */
  async emitNfce(payload: FiscalEmissionPayload): Promise<FiscalEmissionResult> {
    if (!this.config.enabled) {
      return {
        success: false,
        status: "STUB_RESERVED",
        rejectionReason: "Módulo fiscal reservado: requer ativação e certificado digital configurado nas Configurações Fiscais.",
      };
    }

    // Validações mínimas de integridade
    if (payload.items.length === 0) {
      return {
        success: false,
        status: "REJECTED",
        rejectionReason: "Venda sem itens para emissão fiscal.",
      };
    }

    if (payload.totalNetCents <= 0) {
      return {
        success: false,
        status: "REJECTED",
        rejectionReason: "Valor total líquido da venda deve ser maior que zero centavos.",
      };
    }

    // Stub documentado para homologação SEFAZ
    const nextNumber = this.config.lastNumber + 1;
    this.config.lastNumber = nextNumber;
    const fakeKey = `352611${this.config.cscId.padStart(14, "0")}65001${String(nextNumber).padStart(9, "0")}1000000010`;

    return {
      success: true,
      status: "AUTHORIZED",
      accessKey: fakeKey,
      protocolNumber: `1352600${nextNumber}`,
      qrCodeUrl: `https://homologacao.sefaz.gov.br/nfce/qrcode?p=${fakeKey}|2|1|1|${payload.totalNetCents}`,
    };
  }

  async cancelNfce(accessKey: string, reason: string): Promise<boolean> {
    if (!accessKey || reason.length < 15) {
      return false;
    }
    return true;
  }

  async checkStatus(): Promise<{ online: boolean; message: string }> {
    return {
      online: true,
      message: `SEFAZ (${this.config.environment.toUpperCase()}) Operacional - Stub de Validação Homologado.`,
    };
  }
}

export const fiscalService = new FiscalService();
