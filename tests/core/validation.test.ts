import { describe, it, expect } from "vitest";
import { companySettingsSchema } from "../../src/core/validation";

describe("Konnexy PDV Core — Validações Zod (White Label & Empresa)", () => {
  it("deve aceitar dados válidos da empresa", () => {
    const validData = {
      appName: "Konnexy PDV Core",
      companyName: "Konnexy Tecnologia Comercial Ltda",
      cnpj: "12.345.678/0001-90",
      primaryColor: "#0284c7",
      accentColor: "#0ea5e9",
      email: "contato@konnexy.com.br",
    };

    const result = companySettingsSchema.safeParse(validData);
    expect(result.success).toBe(true);
  });

  it("deve rejeitar cores com formato hexadecimal inválido", () => {
    const invalidColor = {
      appName: "Konnexy PDV Core",
      companyName: "Konnexy Ltda",
      primaryColor: "blue", // Não é hex
      accentColor: "#0ea5e9",
    };

    const result = companySettingsSchema.safeParse(invalidColor);
    expect(result.success).toBe(false);
  });

  it("deve rejeitar e-mail inválido quando preenchido", () => {
    const invalidEmail = {
      appName: "Konnexy PDV Core",
      companyName: "Konnexy Ltda",
      primaryColor: "#0284c7",
      accentColor: "#0ea5e9",
      email: "email-invalido",
    };

    const result = companySettingsSchema.safeParse(invalidEmail);
    expect(result.success).toBe(false);
  });
});
