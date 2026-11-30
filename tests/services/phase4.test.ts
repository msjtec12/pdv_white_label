import { describe, it, expect, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { 
  listCustomersIpc, 
  createCustomerIpc, 
  adjustLoyaltyPointsIpc 
} from "../../src/services/customers";
import { 
  listSuppliersIpc, 
  createSupplierIpc 
} from "../../src/services/suppliers";
import { 
  listPurchasesIpc, 
  createPurchaseIpc, 
  receivePurchaseIpc 
} from "../../src/services/purchases";
import { 
  getFinancialSummaryIpc, 
  listAccountsPayableIpc, 
  payAccountPayableIpc,
  listAccountsReceivableIpc,
  receiveAccountReceivableIpc
} from "../../src/services/financial";
import { 
  getSalesReportIpc, 
  getTopProductsReportIpc, 
  getCashFlowReportIpc 
} from "../../src/services/reports";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

describe("Phase 4 Services - CRM, Suppliers, Purchases, Financial & Reports", () => {
  it("deve gerenciar clientes e fidelidade via IPC", async () => {
    const mockCustomer = {
      id: "cli-01",
      name: "João Silva",
      cpf_cnpj: "123.456.789-00",
      loyalty_points: 50,
      credit_balance_cents: 1500,
      created_at: "2026-11-29T10:00:00Z",
      updated_at: "2026-11-29T10:00:00Z",
    };

    vi.mocked(invoke).mockResolvedValueOnce([mockCustomer]);
    const customers = await listCustomersIpc("João");
    expect(customers).toHaveLength(1);
    expect(customers[0].name).toBe("João Silva");

    vi.mocked(invoke).mockResolvedValueOnce(mockCustomer);
    const created = await createCustomerIpc({ name: "João Silva" });
    expect(created.id).toBe("cli-01");

    vi.mocked(invoke).mockResolvedValueOnce(60);
    const newPoints = await adjustLoyaltyPointsIpc("cli-01", 10);
    expect(newPoints).toBe(60);
  });

  it("deve gerenciar fornecedores via IPC", async () => {
    const mockSupplier = {
      id: "sup-01",
      name: "Distribuidora Alimentos",
      cnpj: "12.345.678/0001-90",
      active: true,
      created_at: "2026-11-29T10:00:00Z",
      updated_at: "2026-11-29T10:00:00Z",
    };

    vi.mocked(invoke).mockResolvedValueOnce([mockSupplier]);
    const list = await listSuppliersIpc();
    expect(list).toHaveLength(1);
    expect(list[0].cnpj).toBe("12.345.678/0001-90");

    vi.mocked(invoke).mockResolvedValueOnce(mockSupplier);
    const created = await createSupplierIpc({ name: "Distribuidora Alimentos" });
    expect(created.id).toBe("sup-01");
  });

  it("deve registrar e receber compras atualizando estoque e contas a pagar", async () => {
    const mockPurchase = {
      id: "pur-01",
      purchase_number: 1,
      total_cents: 25000,
      status: "pending" as const,
      created_at: "2026-11-29T10:00:00Z",
      items: [
        {
          id: "pit-01",
          purchase_id: "pur-01",
          product_id: "prod-01",
          product_name: "Refrigerante 2L",
          quantity: 50,
          unit_cost_cents: 500,
          total_cents: 25000,
        },
      ],
    };

    vi.mocked(invoke).mockResolvedValueOnce(mockPurchase);
    const createdPurchase = await createPurchaseIpc({ items: [] });
    expect(createdPurchase.id).toBe("pur-01");

    vi.mocked(invoke).mockResolvedValueOnce([mockPurchase]);
    const list = await listPurchasesIpc();
    expect(list[0].purchase_number).toBe(1);

    vi.mocked(invoke).mockResolvedValueOnce({
      ...mockPurchase,
      status: "received" as const,
      received_at: "2026-11-29T11:00:00Z",
    });

    const received = await receivePurchaseIpc({
      purchase_id: "pur-01",
      user_id: "usr-admin",
      generate_account_payable: true,
    });
    expect(received.status).toBe("received");
  });

  it("deve gerenciar contas a pagar e a receber com valores em centavos", async () => {
    const mockSummary = {
      total_payable_pending_cents: 50000,
      total_payable_paid_cents: 120000,
      total_payable_overdue_cents: 15000,
      total_receivable_pending_cents: 80000,
      total_receivable_received_cents: 210000,
      total_receivable_overdue_cents: 0,
    };

    vi.mocked(invoke).mockResolvedValueOnce(mockSummary);
    const summary = await getFinancialSummaryIpc();
    expect(summary.total_payable_pending_cents).toBe(50000);
    expect(summary.total_receivable_received_cents).toBe(210000);

    vi.mocked(invoke).mockResolvedValueOnce([]);
    const payables = await listAccountsPayableIpc();
    expect(payables).toEqual([]);

    vi.mocked(invoke).mockResolvedValueOnce([]);
    const receivables = await listAccountsReceivableIpc();
    expect(receivables).toEqual([]);

    vi.mocked(invoke).mockResolvedValueOnce(true);
    const paid = await payAccountPayableIpc("pay-01");
    expect(paid).toBe(true);

    vi.mocked(invoke).mockResolvedValueOnce(true);
    const rec = await receiveAccountReceivableIpc("rec-01");
    expect(rec).toBe(true);
  });

  it("deve gerar relatórios gerenciais e curva ABC sem floats fictícios", async () => {
    const mockReport = {
      period_start: "2026-11-01 00:00:00",
      period_end: "2026-11-29 23:59:59",
      sales_count: 142,
      gross_sales_cents: 450000,
      total_discount_cents: 20000,
      net_sales_cents: 430000,
      cost_of_goods_cents: 250000,
      gross_profit_cents: 180000,
      gross_margin_percent: 41.86,
      payments_by_method: [
        { method: "pix", count: 80, total_cents: 250000 },
        { method: "credit_card", count: 40, total_cents: 130000 },
        { method: "cash", count: 22, total_cents: 50000 },
      ],
    };

    vi.mocked(invoke).mockResolvedValueOnce(mockReport);
    const report = await getSalesReportIpc();
    expect(report.sales_count).toBe(142);
    expect(report.gross_profit_cents).toBe(180000);
    expect(report.gross_margin_percent).toBeCloseTo(41.86);

    const mockTop = [
      {
        product_id: "prod-01",
        product_name: "Água Mineral 500ml",
        quantity_sold: 120,
        total_revenue_cents: 36000,
        percentage_of_revenue: 25.5,
      },
    ];

    vi.mocked(invoke).mockResolvedValueOnce(mockTop);
    const top = await getTopProductsReportIpc(5);
    expect(top[0].product_name).toBe("Água Mineral 500ml");

    vi.mocked(invoke).mockResolvedValueOnce([
      { date: "2026-11-29", inflows_cents: 1000, outflows_cents: 200, net_cents: 800 }
    ]);
    const flow = await getCashFlowReportIpc(7);
    expect(flow[0].net_cents).toBe(800);
  });
});
