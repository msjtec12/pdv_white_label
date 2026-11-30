import { invoke } from "@tauri-apps/api/core";

export interface PurchaseItemDetail {
  id: string;
  purchase_id: string;
  product_id: string;
  product_name: string;
  quantity: number;
  unit_cost_cents: number;
  total_cents: number;
}

export interface PurchaseDetail {
  id: string;
  purchase_number: number;
  supplier_id?: string | null;
  supplier_name?: string | null;
  invoice_number?: string | null;
  total_cents: number;
  status: "pending" | "received" | "canceled";
  notes?: string | null;
  created_at: string;
  received_at?: string | null;
  items: PurchaseItemDetail[];
}

export interface CreatePurchaseItemData {
  product_id: string;
  quantity: number;
  unit_cost_cents: number;
}

export interface CreatePurchasePayload {
  supplier_id?: string | null;
  invoice_number?: string | null;
  notes?: string | null;
  items: CreatePurchaseItemData[];
}

export interface ReceivePurchasePayload {
  purchase_id: string;
  user_id: string;
  generate_account_payable: boolean;
  due_date?: string | null;
}

export async function listPurchasesIpc(limit?: number): Promise<PurchaseDetail[]> {
  return await invoke<PurchaseDetail[]>("list_purchases", { limit: limit || null });
}

export async function createPurchaseIpc(payload: CreatePurchasePayload): Promise<PurchaseDetail> {
  return await invoke<PurchaseDetail>("create_purchase", { payload });
}

export async function receivePurchaseIpc(payload: ReceivePurchasePayload): Promise<PurchaseDetail> {
  return await invoke<PurchaseDetail>("receive_purchase", { payload });
}

export async function cancelPurchaseIpc(purchaseId: string): Promise<boolean> {
  return await invoke<boolean>("cancel_purchase", { purchaseId });
}
