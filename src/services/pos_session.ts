/**
 * Konnexy PDV Core — Camada de Sessões de Caixa (Fase 3)
 */

export interface PosSessionDetail {
  id: string;
  terminal_id: string;
  user_id: string;
  user_name: string;
  opened_at: string;
  initial_cash_cents: number;
  current_cash_calculated_cents: number;
  total_sales_cents: number;
  total_supplies_cents: number;
  total_bleeds_cents: number;
  sales_count: number;
  status: "open" | "closed";
}

export interface OpenSessionData {
  terminal_id: string;
  user_id: string;
  initial_cash_cents: number;
  notes?: string;
}

export interface CashMovementData {
  session_id: string;
  user_id: string;
  movement_type: "supply" | "bleed";
  amount_cents: number;
  reason: string;
}

export interface CashMovementRecord {
  id: string;
  session_id: string;
  user_id: string;
  user_name: string;
  movement_type: string;
  amount_cents: number;
  reason: string;
  created_at: string;
}

export interface CloseSessionData {
  session_id: string;
  user_id: string;
  final_cash_counted_cents: number;
  notes?: string;
}

export interface ClosedSessionReport {
  session_id: string;
  terminal_id: string;
  opened_at: string;
  closed_at: string;
  user_name: string;
  initial_cash_cents: number;
  total_cash_sales_cents: number;
  total_pix_sales_cents: number;
  total_card_sales_cents: number;
  total_supplies_cents: number;
  total_bleeds_cents: number;
  calculated_cash_cents: number;
  counted_cash_cents: number;
  difference_cents: number;
  notes?: string;
}

const isTauriEnv = () => {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
};

// Fallback de memória para ambiente browser
let mockActiveSession: PosSessionDetail | null = {
  id: "session-mock-01",
  terminal_id: "Terminal 01",
  user_id: "usr-admin-01",
  user_name: "Administrador do Sistema",
  opened_at: new Date(Date.now() - 3600000 * 2).toISOString(),
  initial_cash_cents: 10000, // R$ 100,00
  current_cash_calculated_cents: 10000,
  total_sales_cents: 0,
  total_supplies_cents: 0,
  total_bleeds_cents: 0,
  sales_count: 0,
  status: "open",
};

export async function getCurrentPosSessionIpc(terminalId: string): Promise<PosSessionDetail | null> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<PosSessionDetail | null>("get_current_pos_session", { terminalId });
  }
  return mockActiveSession;
}

export async function openPosSessionIpc(payload: OpenSessionData): Promise<PosSessionDetail> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<PosSessionDetail>("open_pos_session", { payload });
  }

  mockActiveSession = {
    id: `session-${Date.now()}`,
    terminal_id: payload.terminal_id,
    user_id: payload.user_id,
    user_name: "Administrador do Sistema",
    opened_at: new Date().toISOString(),
    initial_cash_cents: payload.initial_cash_cents,
    current_cash_calculated_cents: payload.initial_cash_cents,
    total_sales_cents: 0,
    total_supplies_cents: 0,
    total_bleeds_cents: 0,
    sales_count: 0,
    status: "open",
  };
  return mockActiveSession;
}

export async function recordCashMovementIpc(payload: CashMovementData): Promise<CashMovementRecord> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<CashMovementRecord>("record_cash_movement", { payload });
  }

  if (mockActiveSession) {
    if (payload.movement_type === "supply") {
      mockActiveSession.total_supplies_cents += payload.amount_cents;
      mockActiveSession.current_cash_calculated_cents += payload.amount_cents;
    } else {
      mockActiveSession.total_bleeds_cents += payload.amount_cents;
      mockActiveSession.current_cash_calculated_cents -= payload.amount_cents;
    }
  }

  return {
    id: `mov-${Date.now()}`,
    session_id: payload.session_id,
    user_id: payload.user_id,
    user_name: "Administrador",
    movement_type: payload.movement_type,
    amount_cents: payload.amount_cents,
    reason: payload.reason,
    created_at: new Date().toISOString(),
  };
}

export async function closePosSessionIpc(payload: CloseSessionData): Promise<ClosedSessionReport> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<ClosedSessionReport>("close_pos_session", { payload });
  }

  const s = mockActiveSession || {
    id: payload.session_id,
    terminal_id: "Terminal 01",
    user_id: payload.user_id,
    user_name: "Administrador",
    opened_at: new Date().toISOString(),
    initial_cash_cents: 10000,
    current_cash_calculated_cents: 10000,
    total_sales_cents: 0,
    total_supplies_cents: 0,
    total_bleeds_cents: 0,
    sales_count: 0,
    status: "closed" as const,
  };

  const calculated = s.current_cash_calculated_cents;
  const difference = payload.final_cash_counted_cents - calculated;

  mockActiveSession = null;

  return {
    session_id: s.id,
    terminal_id: s.terminal_id,
    opened_at: s.opened_at,
    closed_at: new Date().toISOString(),
    user_name: s.user_name,
    initial_cash_cents: s.initial_cash_cents,
    total_cash_sales_cents: s.total_sales_cents,
    total_pix_sales_cents: 0,
    total_card_sales_cents: 0,
    total_supplies_cents: s.total_supplies_cents,
    total_bleeds_cents: s.total_bleeds_cents,
    calculated_cash_cents: calculated,
    counted_cash_cents: payload.final_cash_counted_cents,
    difference_cents: difference,
    notes: payload.notes,
  };
}
