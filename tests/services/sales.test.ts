import { describe, it, expect } from "vitest";
import { 
  createSaleIpc, 
  cancelSaleIpc, 
  suspendSaleIpc, 
  listSuspendedSalesIpc, 
  resumeSuspendedSaleIpc, 
  listRecentSalesIpc 
} from "../../src/services/sales";

describe("Konnexy PDV Core — Vendas, Pagamentos Mistos e Suspensão (Fase 3)", () => {
  it("deve finalizar venda com pagamento misto (Dinheiro + Cartão) e troco correto", async () => {
    // Venda de 2 itens totalizando R$ 50,00 (5000 cents)
    const sale = await createSaleIpc({
      session_id: "session-test-01",
      cashier_id: "usr-admin-01",
      discount_cents: 500, // Desconto de R$ 5,00 -> Total R$ 45,00
      items: [
        {
          product_id: "p1",
          product_name: "Café Especial 250g",
          unit_price_cents: 2500,
          cost_price_cents: 1200,
          quantity: 2,
          discount_cents: 0,
          total_cents: 5000,
        },
      ],
      payments: [
        {
          method: "debit_card",
          amount_cents: 2000, // R$ 20,00 no cartão
        },
        {
          method: "cash",
          amount_cents: 3000, // R$ 30,00 em dinheiro (Total entregue R$ 50,00 para pagar R$ 45,00)
        },
      ],
    });

    expect(sale.subtotal_cents).toBe(5000);
    expect(sale.discount_cents).toBe(500);
    expect(sale.total_cents).toBe(4500);
    expect(sale.change_cents).toBe(500); // R$ 5,00 de troco
    expect(sale.status).toBe("completed");
  });

  it("deve permitir suspender uma venda e retomá-la", async () => {
    const suspendedId = await suspendSaleIpc({
      session_id: "session-test-01",
      cashier_id: "usr-admin-01",
      customer_name: "Dona Maria",
      discount_cents: 0,
      items: [
        {
          product_id: "p2",
          product_name: "Água Mineral",
          unit_price_cents: 450,
          cost_price_cents: 150,
          quantity: 3,
          discount_cents: 0,
          total_cents: 1350,
        },
      ],
    });

    expect(suspendedId).toBeDefined();

    const list = await listSuspendedSalesIpc("session-test-01");
    expect(list.some((s) => s.id === suspendedId)).toBe(true);

    const resumed = await resumeSuspendedSaleIpc(suspendedId);
    expect(resumed.customer_name).toBe("Dona Maria");
    expect(resumed.items.length).toBe(1);
  });

  it("deve cancelar uma venda concluída", async () => {
    const recent = await listRecentSalesIpc(1);
    expect(recent.length).toBeGreaterThan(0);

    const ok = await cancelSaleIpc({
      sale_id: recent[0].id,
      canceled_by_user_id: "usr-admin-01",
      cancel_reason: "Erro de lançamento",
    });

    expect(ok).toBe(true);
    expect(recent[0].status).toBe("canceled");
  });
});
