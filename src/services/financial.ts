import { invoke } from "@tauri-apps/api/core";

export interface FinancialCategory {
  id: string;
  name: string;
  category_type: "income" | "expense";
  color_hex?: string | null;
}

export interface AccountPayableDetail {
  id: string;
  description: string;
  supplier_id?: string | null;
  supplier_name?: string | null;
  category_id?: string | null;
  category_name?: string | null;
  purchase_id?: string | null;
  amount_cents: number;
  due_date: string;
  paid_amount_cents: number;
  paid_at?: string | null;
  status: "pending" | "paid" | "canceled" | "overdue";
  notes?: string | null;
  created_at: string;
}

export interface CreateAccountPayablePayload {
  description: string;
  supplier_id?: string | null;
  category_id?: string | null;
  amount_cents: number;
  due_date: string;
  notes?: string | null;
}

export interface AccountReceivableDetail {
  id: string;
  description: string;
  customer_id?: string | null;
  customer_name?: string | null;
  sale_id?: string | null;
  amount_cents: number;
  due_date: string;
  received_amount_cents: number;
  received_at?: string | null;
  status: "pending" | "received" | "canceled" | "overdue";
  notes?: string | null;
  created_at: string;
}

export interface CreateAccountReceivablePayload {
  description: string;
  customer_id?: string | null;
  amount_cents: number;
  due_date: string;
  notes?: string | null;
}

export interface FinancialSummary {
  total_payable_pending_cents: number;
  total_payable_paid_cents: number;
  total_payable_overdue_cents: number;
  total_receivable_pending_cents: number;
  total_receivable_received_cents: number;
  total_receivable_overdue_cents: number;
}

export async function listFinancialCategoriesIpc(): Promise<FinancialCategory[]> {
  return await invoke<FinancialCategory[]>("list_financial_categories");
}

export async function listAccountsPayableIpc(status?: string): Promise<AccountPayableDetail[]> {
  return await invoke<AccountPayableDetail[]>("list_accounts_payable", { status: status || null });
}

export async function createAccountPayableIpc(payload: CreateAccountPayablePayload): Promise<AccountPayableDetail> {
  return await invoke<AccountPayableDetail>("create_account_payable", { payload });
}

export async function payAccountPayableIpc(payableId: string, paidAmountCents?: number): Promise<boolean> {
  return await invoke<boolean>("pay_account_payable", { payableId, paidAmountCents: paidAmountCents || null });
}

export async function cancelAccountPayableIpc(payableId: string): Promise<boolean> {
  return await invoke<boolean>("cancel_account_payable", { payableId });
}

export async function listAccountsReceivableIpc(status?: string): Promise<AccountReceivableDetail[]> {
  return await invoke<AccountReceivableDetail[]>("list_accounts_receivable", { status: status || null });
}

export async function createAccountReceivableIpc(payload: CreateAccountReceivablePayload): Promise<AccountReceivableDetail> {
  return await invoke<AccountReceivableDetail>("create_account_receivable", { payload });
}

export async function receiveAccountReceivableIpc(receivableId: string, receivedAmountCents?: number): Promise<boolean> {
  return await invoke<boolean>("receive_account_receivable", { receivableId, receivedAmountCents: receivedAmountCents || null });
}

export async function cancelAccountReceivableIpc(receivableId: string): Promise<boolean> {
  return await invoke<boolean>("cancel_account_receivable", { receivableId });
}

export async function getFinancialSummaryIpc(): Promise<FinancialSummary> {
  return await invoke<FinancialSummary>("get_financial_summary");
}
