import { describe, it, expect } from "vitest";
import { fiscalService } from "../../src/core/fiscal/fiscalService";
import { tefService } from "../../src/core/tef/tefService";
import { detectDeviceContext } from "../../src/core/mobile/touch";

describe("Phase 7: Fiscal Tax Engine (Centavos Inteiros)", () => {
  it("calculates ICMS, PIS, COFINS and total taxes strictly in integer cents", () => {
    const items = [
      {
        code: "PROD-001",
        description: "Refrigerante Lata 350ml",
        ncm: "22021000",
        cfop: "5102",
        unit: "UN",
        quantityCents: 1000,
        unitPriceCents: 500, // R$ 5,00
        totalPriceCents: 500,
        discountCents: 50, // R$ 0,50 de desconto -> Líquido R$ 4,50 (450 cents)
      },
      {
        code: "PROD-002",
        description: "Salgado Assado",
        ncm: "19059090",
        cfop: "5102",
        unit: "UN",
        quantityCents: 2000,
        unitPriceCents: 1000, // R$ 10,00
        totalPriceCents: 2000,
        discountCents: 0, // Líquido R$ 20,00 (2000 cents)
      },
    ];

    const taxes = fiscalService.calculateTaxes(items);

    expect(taxes).toHaveLength(2);

    // Item 1: R$ 4,50 líquido (450 cents)
    // ICMS: 18% de 450 = 81 cents
    // PIS: 1.65% de 450 = 7.425 -> 7 cents
    // COFINS: 7.60% de 450 = 34.2 -> 34 cents
    expect(taxes[0].netValueCents).toBe(450);
    expect(taxes[0].icmsAmountCents).toBe(81);
    expect(Number.isInteger(taxes[0].icmsAmountCents)).toBe(true);
    expect(taxes[0].pisAmountCents).toBe(7);
    expect(Number.isInteger(taxes[0].pisAmountCents)).toBe(true);
    expect(taxes[0].cofinsAmountCents).toBe(34);
    expect(Number.isInteger(taxes[0].cofinsAmountCents)).toBe(true);

    // Item 2: R$ 20,00 líquido (2000 cents)
    // ICMS: 18% de 2000 = 360 cents
    // PIS: 1.65% de 2000 = 33 cents
    // COFINS: 7.60% de 2000 = 152 cents
    expect(taxes[1].netValueCents).toBe(2000);
    expect(taxes[1].icmsAmountCents).toBe(360);
    expect(taxes[1].pisAmountCents).toBe(33);
    expect(taxes[1].cofinsAmountCents).toBe(152);
  });

  it("handles NFC-e stub emission when enabled or disabled", async () => {
    // Disabled state
    await fiscalService.configure({
      ...fiscalService.getConfig(),
      enabled: false,
    });

    const payload = {
      saleId: "SALE-001",
      totalGrossCents: 2500,
      totalDiscountCents: 50,
      totalNetCents: 2450,
      items: [
        {
          code: "PROD-001",
          description: "Teste",
          ncm: "22021000",
          cfop: "5102",
          unit: "UN",
          quantityCents: 1000,
          unitPriceCents: 2500,
          totalPriceCents: 2500,
          discountCents: 50,
        },
      ],
      payments: [
        { method: "cash" as const, amountCents: 2450 },
      ],
    };

    const disabledRes = await fiscalService.emitNfce(payload);
    expect(disabledRes.success).toBe(false);
    expect(disabledRes.status).toBe("STUB_RESERVED");

    // Enabled state
    await fiscalService.configure({
      ...fiscalService.getConfig(),
      enabled: true,
      lastNumber: 42,
    });

    const enabledRes = await fiscalService.emitNfce(payload);
    expect(enabledRes.success).toBe(true);
    expect(enabledRes.status).toBe("AUTHORIZED");
    expect(enabledRes.accessKey).toBeDefined();
    expect(enabledRes.protocolNumber).toContain("43");
    expect(enabledRes.qrCodeUrl).toContain("qrcode");
  });
});

describe("Phase 7: TEF Pinpad State Machine", () => {
  it("handles TEF payment transaction authorization and cancellation", async () => {
    await tefService.configure({
      ...tefService.getConfig(),
      enabled: true,
      provider: "sitef",
    });

    const pinpadStatus = await tefService.checkPinpad();
    expect(pinpadStatus.connected).toBe(true);

    const paymentRes = await tefService.processPayment({
      operationType: "credit",
      amountCents: 15000, // R$ 150,00
      installments: 3,
      saleReferenceId: "SALE-777",
      operatorId: "USER-1",
    });

    expect(paymentRes.success).toBe(true);
    expect(paymentRes.nsuTerminal).toBeDefined();
    expect(paymentRes.authorizationCode).toBeDefined();
    expect(paymentRes.customerReceipt).toContain("150.00");

    const confirmed = await tefService.confirmTransaction(paymentRes.nsuTerminal!);
    expect(confirmed).toBe(true);

    // Cancel transaction
    const cancelRes = await tefService.cancelTransaction(paymentRes.nsuTerminal!, 15000);
    expect(cancelRes.success).toBe(true);
    expect(cancelRes.message).toContain("Estorno");
  });
});

describe("Phase 7: Touch / Mobile Detection", () => {
  it("safely detects device context without crashing in Node/JSDOM environment", () => {
    const ctx = detectDeviceContext();
    expect(ctx).toBeDefined();
    expect(typeof ctx.isTouchDevice).toBe("boolean");
    expect(typeof ctx.isAndroid).toBe("boolean");
    expect(typeof ctx.screenWidth).toBe("number");
    expect(typeof ctx.screenHeight).toBe("number");
  });
});
