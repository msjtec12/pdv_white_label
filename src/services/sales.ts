/**
 * Konnexy PDV Core — Camada de Vendas, Pagamentos Mistos e Transação Atômica (Fase 3)
 */

export interface CreateSaleItemData {
  product_id: string;
  variant_id?: string;
  product_name: string;
  unit_price_cents: number;
  cost_price_cents: number;
  quantity: number;
  discount_cents: number;
  total_cents: number;
}

export interface CreateSalePaymentData {
  method: "cash" | "pix" | "debit_card" | "credit_card" | "voucher" | "store_credit";
  amount_cents: number;
  installments?: number;
  reference_code?: string;
}

export interface CreateSaleData {
  session_id: string;
  cashier_id: string;
  customer_id?: string;
  discount_cents: number;
  notes?: string;
  items: CreateSaleItemData[];
  payments: CreateSalePaymentData[];
}

export interface SaleDetail {
  id: string;
  session_id: string;
  cashier_id: string;
  cashier_name: string;
  customer_id?: string;
  sale_number: number;
  subtotal_cents: number;
  discount_cents: number;
  total_cents: number;
  change_cents: number;
  status: "completed" | "canceled" | "suspended" | "refunded";
  notes?: string;
  created_at: string;
  items: CreateSaleItemData[];
  payments: CreateSalePaymentData[];
}

export interface CancelSaleData {
  sale_id: string;
  canceled_by_user_id: string;
  cancel_reason: string;
}

export interface SuspendSaleData {
  session_id: string;
  cashier_id: string;
  customer_name?: string;
  items: CreateSaleItemData[];
  discount_cents: number;
}

export interface SuspendedSaleRecord {
  id: string;
  session_id: string;
  sale_number: number;
  customer_name?: string;
  total_cents: number;
  items_count: number;
  created_at: string;
  items: CreateSaleItemData[];
  discount_cents: number;
}

const isTauriEnv = () => {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
};

// Memória local para desenvolvimento web
let mockRecentSales: SaleDetail[] = [
  {
    id: "sale-demo-01",
    session_id: "session-mock-01",
    cashier_id: "usr-admin-01",
    cashier_name: "Administrador do Sistema",
    sale_number: 1001,
    subtotal_cents: 5580,
    discount_cents: 0,
    total_cents: 5580,
    change_cents: 420,
    status: "completed",
    notes: "Venda gerencial PDV",
    created_at: new Date(Date.now() - 3600000).toISOString(),
    items: [
      {
        product_id: "p1",
        product_name: "Café Especial Torrado 250g",
        unit_price_cents: 2490,
        cost_price_cents: 1200,
        quantity: 2,
        discount_cents: 0,
        total_cents: 4980,
      },
      {
        product_id: "p3",
        product_name: "Pão de Queijo Tradicional",
        unit_price_cents: 600,
        cost_price_cents: 220,
        quantity: 1,
        discount_cents: 0,
        total_cents: 600,
      },
    ],
    payments: [
      {
        method: "cash",
        amount_cents: 6000,
      },
    ],
  },
];

let mockSuspendedSales: SuspendedSaleRecord[] = [];

export async function createSaleIpc(payload: CreateSaleData): Promise<SaleDetail> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<SaleDetail>("create_sale", { payload });
  }

  const subtotal = payload.items.reduce((acc, i) => acc + i.total_cents, 0);
  const total = Math.max(0, subtotal - payload.discount_cents);
  const paidTotal = payload.payments.reduce((acc, p) => acc + p.amount_cents, 0);
  const hasCash = payload.payments.some((p) => p.method === "cash");
  const change = hasCash ? Math.max(0, paidTotal - total) : 0;

  const newSale: SaleDetail = {
    id: `sale-${Date.now()}`,
    session_id: payload.session_id,
    cashier_id: payload.cashier_id,
    cashier_name: "Operador de Caixa",
    customer_id: payload.customer_id,
    sale_number: mockRecentSales.length + 1002,
    subtotal_cents: subtotal,
    discount_cents: payload.discount_cents,
    total_cents: total,
    change_cents: change,
    status: "completed",
    notes: payload.notes,
    created_at: new Date().toISOString(),
    items: payload.items,
    payments: payload.payments,
  };

  mockRecentSales.unshift(newSale);
  return newSale;
}

export async function cancelSaleIpc(payload: CancelSaleData): Promise<boolean> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<boolean>("cancel_sale", { payload });
  }

  const sale = mockRecentSales.find((s) => s.id === payload.sale_id);
  if (!sale) throw new Error("Venda não encontrada");
  sale.status = "canceled";
  return true;
}

export async function suspendSaleIpc(payload: SuspendSaleData): Promise<string> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<string>("suspend_sale", { payload });
  }

  const subtotal = payload.items.reduce((acc, i) => acc + i.total_cents, 0);
  const total = Math.max(0, subtotal - payload.discount_cents);
  const id = `susp-${Date.now()}`;

  mockSuspendedSales.push({
    id,
    session_id: payload.session_id,
    sale_number: mockSuspendedSales.length + 1,
    customer_name: payload.customer_name || "Cliente sem identificação",
    total_cents: total,
    items_count: payload.items.length,
    created_at: new Date().toISOString(),
    items: payload.items,
    discount_cents: payload.discount_cents,
  });

  return id;
}

export async function listSuspendedSalesIpc(sessionId: string): Promise<SuspendedSaleRecord[]> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<SuspendedSaleRecord[]>("list_suspended_sales", { sessionId });
  }
  return mockSuspendedSales;
}

export async function resumeSuspendedSaleIpc(saleId: string): Promise<SuspendedSaleRecord> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<SuspendedSaleRecord>("resume_suspended_sale", { saleId });
  }

  const idx = mockSuspendedSales.findIndex((s) => s.id === saleId);
  if (idx === -1) throw new Error("Venda suspensa não encontrada");
  const [resumed] = mockSuspendedSales.splice(idx, 1);
  return resumed;
}

export async function listRecentSalesIpc(limit: number = 20): Promise<SaleDetail[]> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<SaleDetail[]>("list_recent_sales", { limit });
  }
  return mockRecentSales.slice(0, limit);
}
