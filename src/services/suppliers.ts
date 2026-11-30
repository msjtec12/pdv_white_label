import { invoke } from "@tauri-apps/api/core";

export interface Supplier {
  id: string;
  name: string;
  company_name?: string | null;
  cnpj?: string | null;
  contact_name?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreateSupplierPayload {
  name: string;
  company_name?: string | null;
  cnpj?: string | null;
  contact_name?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
}

export interface UpdateSupplierPayload {
  id: string;
  name: string;
  company_name?: string | null;
  cnpj?: string | null;
  contact_name?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
  active: boolean;
}

export async function listSuppliersIpc(search?: string): Promise<Supplier[]> {
  return await invoke<Supplier[]>("list_suppliers", { search: search || null });
}

export async function createSupplierIpc(payload: CreateSupplierPayload): Promise<Supplier> {
  return await invoke<Supplier>("create_supplier", { payload });
}

export async function updateSupplierIpc(payload: UpdateSupplierPayload): Promise<Supplier> {
  return await invoke<Supplier>("update_supplier", { payload });
}

export async function deleteSupplierIpc(supplierId: string): Promise<boolean> {
  return await invoke<boolean>("delete_supplier", { supplierId });
}
