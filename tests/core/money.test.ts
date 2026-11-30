import { describe, it, expect } from "vitest";
import { 
  formatCurrency, 
  parseCurrencyToCents, 
  calculateChange, 
  calculateDiscount 
} from "../../src/core/money";

describe("Konnexy PDV Core — Módulo Monetário (Zero Float)", () => {
  it("deve formatar centavos inteiros corretamente para o padrão BRL", () => {
    expect(formatCurrency(1990)).toContain("19,90");
    expect(formatCurrency(100)).toContain("1,00");
    expect(formatCurrency(5)).toContain("0,05");
    expect(formatCurrency(0)).toContain("0,00");
  });

  it("deve lançar erro se um número de ponto flutuante for fornecido a formatCurrency", () => {
    expect(() => formatCurrency(19.9)).toThrow(/Erro de precisão/);
    expect(() => formatCurrency(10.505)).toThrow(/Erro de precisão/);
  });

  it("deve converter strings monetárias para centavos inteiros com exatidão", () => {
    expect(parseCurrencyToCents("19,90")).toBe(1990);
    expect(parseCurrencyToCents("R$ 1.250,50")).toBe(125050);
    expect(parseCurrencyToCents("0,05")).toBe(5);
    expect(parseCurrencyToCents("100")).toBe(10000);
  });

  it("deve calcular o troco corretamente em centavos", () => {
    // Total: R$ 45,00 (4500 cents), Pago: R$ 50,00 (5000 cents) -> Troco: R$ 5,00 (500 cents)
    expect(calculateChange(4500, 5000)).toBe(500);

    // Total: R$ 50,00, Pago: R$ 50,00 -> Troco: 0
    expect(calculateChange(5000, 5000)).toBe(0);

    // Total: R$ 50,00, Pago: R$ 40,00 (insuficiente) -> Troco: 0
    expect(calculateChange(5000, 4000)).toBe(0);
  });

  it("deve calcular descontos percentuais e nominais com precisão", () => {
    // 10% de desconto sobre R$ 100,00 (10000 cents) = R$ 10,00 (1000 cents)
    expect(calculateDiscount(10000, 10, true)).toBe(1000);

    // Desconto fixo de R$ 15,00 (1500 cents) sobre R$ 50,00 (5000 cents)
    expect(calculateDiscount(5000, 1500, false)).toBe(1500);

    // Desconto maior que o total deve ser limitado ao valor da compra
    expect(calculateDiscount(5000, 6000, false)).toBe(5000);
  });
});
