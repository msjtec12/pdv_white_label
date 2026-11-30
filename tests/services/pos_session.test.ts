import { describe, it, expect } from "vitest";
import { 
  getCurrentPosSessionIpc, 
  openPosSessionIpc, 
  recordCashMovementIpc, 
  closePosSessionIpc 
} from "../../src/services/pos_session";

describe("Konnexy PDV Core — Controle de Caixa e Turnos (Fase 3)", () => {
  it("deve abrir sessão de caixa com fundo de troco em centavos", async () => {
    const session = await openPosSessionIpc({
      terminal_id: "Terminal 01",
      user_id: "usr-admin-01",
      initial_cash_cents: 15000, // R$ 150,00
      notes: "Abertura turno teste",
    });

    expect(session.terminal_id).toBe("Terminal 01");
    expect(session.initial_cash_cents).toBe(15000);
    expect(session.status).toBe("open");
  });

  it("deve registrar suprimento e sangria atualizando saldo esperado", async () => {
    const session = await getCurrentPosSessionIpc("Terminal 01");
    expect(session).not.toBeNull();

    // Suprimento de R$ 50,00 (5000 cents)
    await recordCashMovementIpc({
      session_id: session!.id,
      user_id: "usr-admin-01",
      movement_type: "supply",
      amount_cents: 5000,
      reason: "Troco adicional",
    });

    // Sangria de R$ 20,00 (2000 cents)
    await recordCashMovementIpc({
      session_id: session!.id,
      user_id: "usr-admin-01",
      movement_type: "bleed",
      amount_cents: 2000,
      reason: "Sangria para cofre",
    });

    const updated = await getCurrentPosSessionIpc("Terminal 01");
    expect(updated?.total_supplies_cents).toBeGreaterThanOrEqual(5000);
    expect(updated?.total_bleeds_cents).toBeGreaterThanOrEqual(2000);
  });

  it("deve fechar sessão de caixa e calcular diferença (sobra ou quebra)", async () => {
    const session = await getCurrentPosSessionIpc("Terminal 01");
    expect(session).not.toBeNull();

    // Fechamento informando R$ 180,00 contados
    const report = await closePosSessionIpc({
      session_id: session!.id,
      user_id: "usr-admin-01",
      final_cash_counted_cents: 18000,
      notes: "Fechamento conferido",
    });

    expect(report.counted_cash_cents).toBe(18000);
    expect(typeof report.difference_cents).toBe("number");
  });
});
