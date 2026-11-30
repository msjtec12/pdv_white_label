import { invoke } from "@tauri-apps/api/core";

export interface Customer {
  id: String;
  name: string;
  cpf_cnpj?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  loyalty_points: number;
  credit_balance_cents: number;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateCustomerPayload {
  name: string;
  cpf_cnpj?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
}

export interface UpdateCustomerPayload {
  id: string;
  name: string;
  cpf_cnpj?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
}

export async function listCustomersIpc(search?: string): Promise<Customer[]> {
  return await invoke<Customer[]>("list_customers", { search: search || null });
}

export async function createCustomerIpc(payload: CreateCustomerPayload): Promise<Customer> {
  return await invoke<Customer>("create_customer", { payload });
}

export async function updateCustomerIpc(payload: UpdateCustomerPayload): Promise<Customer> {
  return await invoke<Customer>("update_customer", { payload });
}

export async function deleteCustomerIpc(customerId: string): Promise<boolean> {
  return await invoke<boolean>("delete_customer", { customerId });
}

export async function adjustLoyaltyPointsIpc(customerId: string, pointsDelta: number): Promise<number> {
  return await invoke<number>("adjust_loyalty_points", { customerId, pointsDelta });
}
