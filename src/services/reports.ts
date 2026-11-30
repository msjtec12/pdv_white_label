import { invoke } from "@tauri-apps/api/core";

export interface PaymentMethodBreakdown {
  method: string;
  count: number;
  total_cents: number;
}

export interface SalesReportSummary {
  period_start: string;
  period_end: string;
  sales_count: number;
  gross_sales_cents: number;
  total_discount_cents: number;
  net_sales_cents: number;
  cost_of_goods_cents: number;
  gross_profit_cents: number;
  gross_margin_percent: number;
  payments_by_method: PaymentMethodBreakdown[];
}

export interface TopProductReportItem {
  product_id: string;
  product_name: string;
  quantity_sold: number;
  total_revenue_cents: number;
  percentage_of_revenue: number;
}

export interface CashFlowReportItem {
  date: string;
  inflows_cents: number;
  outflows_cents: number;
  net_cents: number;
}

export async function getSalesReportIpc(startDate?: string, endDate?: string): Promise<SalesReportSummary> {
  return await invoke<SalesReportSummary>("get_sales_report", {
    startDate: startDate || null,
    endDate: endDate || null,
  });
}

export async function getTopProductsReportIpc(limit?: number): Promise<TopProductReportItem[]> {
  return await invoke<TopProductReportItem[]>("get_top_products_report", {
    limit: limit || null,
  });
}

export async function getCashFlowReportIpc(days?: number): Promise<CashFlowReportItem[]> {
  return await invoke<CashFlowReportItem[]>("get_cash_flow_report", {
    days: days || null,
  });
}
