import { describe, it, expect, beforeEach } from "vitest";
import { 
  loadHardwareConfig, 
  saveHardwareConfig, 
  listPrintersIpc, 
  testPrinterIpc, 
  triggerDrawerIpc 
} from "../../src/services/hardware";

describe("Konnexy PDV Core — Hardware e Configuração ESC/POS (Fase 3)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("deve carregar configuração padrão de hardware", () => {
    const config = loadHardwareConfig();
    expect(config.paperWidthMm).toBe(80);
    expect(config.autoCut).toBe(true);
    expect(config.autoOpenDrawerOnCash).toBe(true);
  });

  it("deve salvar e persistir preferências de impressora", () => {
    saveHardwareConfig({
      selectedPrinter: "Impressora Térmica 58mm (ESC/POS)",
      paperWidthMm: 58,
      autoCut: true,
      autoOpenDrawerOnCash: false,
    });

    const reloaded = loadHardwareConfig();
    expect(reloaded.selectedPrinter).toBe("Impressora Térmica 58mm (ESC/POS)");
    expect(reloaded.paperWidthMm).toBe(58);
    expect(reloaded.autoOpenDrawerOnCash).toBe(false);
  });

  it("deve listar impressoras disponíveis", async () => {
    const printers = await listPrintersIpc();
    expect(printers.length).toBeGreaterThan(0);
    expect(printers.some((p) => p.name.includes("80mm"))).toBe(true);
  });

  it("deve executar teste de impressão e acionamento de gaveta", async () => {
    const printOk = await testPrinterIpc("Impressora Térmica 80mm", 80);
    expect(printOk).toBe(true);

    const drawerOk = await triggerDrawerIpc("Impressora Térmica 80mm");
    expect(drawerOk).toBe(true);
  });
});
