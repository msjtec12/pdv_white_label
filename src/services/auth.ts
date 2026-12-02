/**
 * Konnexy PDV Core — Camada de Autenticação, Primeiro Acesso, Sessão e RBAC (P0 Hardening)
 */

export interface UserProfile {
  id: string;
  name: string;
  username: string;
  role: "admin" | "manager" | "cashier" | "operator";
  pin_code?: string;
  active: boolean;
  must_change_password?: boolean;
  permissions: string[];
}

export interface SetupStatus {
  setup_completed: boolean;
  requires_initial_setup: boolean;
  default_admin_blocked: boolean;
  has_company_settings: boolean;
  commercial_mode: boolean;
}

export interface InitialSetupPayload {
  admin_name: string;
  admin_username: string;
  admin_password: string;
  admin_pin: string;
  app_name?: string;
  company_name: string;
  trade_name?: string;
  cnpj?: string;
  phone?: string;
  email?: string;
}

export interface SessionSnapshot {
  user: UserProfile | null;
  locked: boolean;
}

export interface ChangePasswordPayload {
  current_password: string;
  new_password: string;
  new_pin?: string;
}

export interface LoginCredentials {
  username: string;
  password: string;
}

export interface VerifyPinPayload {
  pin_code: string;
  required_permission?: string;
}

export interface CreateUserData {
  name: string;
  username: string;
  password: string;
  role: "admin" | "manager" | "cashier" | "operator";
  pin_code?: string;
  permissions: string[];
}

export interface UpdateUserData {
  id: string;
  name: string;
  role: "admin" | "manager" | "cashier" | "operator";
  pin_code?: string;
  password?: string;
  active: boolean;
  permissions: string[];
}

export const isTauriEnv = () => {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
};

// Mock exclusivo para testes unitários/browser dev sem Tauri
let mockSetupCompleted = false;
const mockPasswords: Record<string, string> = {};
let mockUsers: UserProfile[] = [
  {
    id: "usr-admin-01",
    name: "Administrador do Sistema",
    username: "admin",
    role: "admin",
    pin_code: undefined,
    active: true,
    must_change_password: true,
    permissions: [
      "pos.apply_discount",
      "pos.cancel_item",
      "pos.cancel_sale",
      "pos.bleed_cash",
      "pos.supply_cash",
      "inventory.adjust",
      "inventory.view_cost",
      "financial.view_profit",
      "financial.manage",
      "crm.manage",
      "purchases.manage",
      "reports.view",
      "users.manage",
      "settings.manage",
    ],
  },
];

export async function getSetupStatusIpc(): Promise<SetupStatus> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<SetupStatus>("get_setup_status");
  }
  return {
    setup_completed: mockSetupCompleted,
    requires_initial_setup: !mockSetupCompleted,
    default_admin_blocked: true,
    has_company_settings: mockSetupCompleted,
    commercial_mode: false,
  };
}

export async function completeInitialSetupIpc(
  payload: InitialSetupPayload
): Promise<UserProfile> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<UserProfile>("complete_initial_setup", { payload });
  }
  if (payload.admin_password.trim().toLowerCase() === "admin123" || payload.admin_password.length < 8) {
    throw new Error("Senha padrão ou fraca não permitida na configuração inicial.");
  }
  if (["0000", "1111", "1234", "4321", "9999"].includes(payload.admin_pin.trim())) {
    throw new Error("PIN padrão/trivial não permitido na configuração inicial.");
  }
  mockSetupCompleted = true;
  const normalizedUser = payload.admin_username.trim().toLowerCase();
  mockPasswords[normalizedUser] = payload.admin_password;
  const admin: UserProfile = {
    ...mockUsers[0],
    name: payload.admin_name,
    username: normalizedUser,
    pin_code: payload.admin_pin,
    must_change_password: false,
  };
  mockUsers[0] = admin;
  return admin;
}

export async function getActiveSessionIpc(): Promise<SessionSnapshot> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<SessionSnapshot>("get_active_session");
  }
  return { user: null, locked: false };
}

export async function logoutSessionIpc(): Promise<boolean> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<boolean>("logout_session");
  }
  return true;
}

export async function lockSessionIpc(): Promise<boolean> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<boolean>("lock_session");
  }
  return true;
}

export async function unlockSessionWithPinIpc(pinCode: string): Promise<UserProfile> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<UserProfile>("unlock_session_with_pin", { pinCode });
  }
  const user = mockUsers.find((u) => u.pin_code === pinCode && u.active);
  if (!user) throw new Error("PIN incorreto ou não cadastrado");
  return user;
}

export async function changeOwnPasswordIpc(payload: ChangePasswordPayload): Promise<boolean> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<boolean>("change_own_password", { payload });
  }
  return true;
}

export async function loginIpc(credentials: LoginCredentials): Promise<UserProfile> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<UserProfile>("login", { credentials });
  }

  if (!mockSetupCompleted) {
    throw new Error("Configuração inicial pendente: credenciais padrão bloqueadas.");
  }

  const user = mockUsers.find(
    (u) => u.username.toLowerCase() === credentials.username.toLowerCase()
  );
  if (!user) {
    throw new Error("Usuário ou senha inválidos");
  }
  if (!user.active) {
    throw new Error("Usuário desativado pelo administrador");
  }
  if (mockPasswords[user.username.toLowerCase()] !== credentials.password) {
    throw new Error("Usuário ou senha inválidos");
  }
  return user;
}

export async function verifyPinIpc(payload: VerifyPinPayload): Promise<UserProfile> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<UserProfile>("verify_pin", { payload });
  }

  const user = mockUsers.find((u) => u.pin_code === payload.pin_code && u.active);
  if (!user) {
    throw new Error("PIN incorreto ou não cadastrado");
  }
  if (payload.required_permission && user.role !== "admin") {
    if (!user.permissions.includes(payload.required_permission)) {
      throw new Error(`Usuário '${user.name}' não possui a permissão: ${payload.required_permission}`);
    }
  }
  return user;
}

export async function listUsersIpc(): Promise<UserProfile[]> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<UserProfile[]>("list_users");
  }
  return mockUsers;
}

export async function createUserIpc(payload: CreateUserData): Promise<UserProfile> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<UserProfile>("create_user", { payload });
  }

  const newUser: UserProfile = {
    id: `usr-${Date.now()}`,
    name: payload.name,
    username: payload.username,
    role: payload.role,
    pin_code: payload.pin_code,
    active: true,
    permissions: payload.permissions,
  };
  mockUsers.push(newUser);
  return newUser;
}

export async function updateUserIpc(payload: UpdateUserData): Promise<boolean> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<boolean>("update_user", { payload });
  }

  mockUsers = mockUsers.map((u) =>
    u.id === payload.id
      ? {
          ...u,
          name: payload.name,
          role: payload.role,
          pin_code: payload.pin_code,
          active: payload.active,
          permissions: payload.permissions,
        }
      : u
  );
  return true;
}
