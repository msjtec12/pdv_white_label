/**
 * Konnexy PDV Core — Camada de Autenticação, Usuários e RBAC (Fase 2)
 */

export interface UserProfile {
  id: string;
  name: string;
  username: string;
  role: "admin" | "manager" | "cashier" | "operator";
  pin_code?: string;
  active: boolean;
  permissions: string[];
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

const isTauriEnv = () => {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
};

// Mock de usuários para ambiente web e desenvolvimento
let mockUsers: UserProfile[] = [
  {
    id: "usr-admin-01",
    name: "Administrador do Sistema",
    username: "admin",
    role: "admin",
    pin_code: "1234",
    active: true,
    permissions: [
      "pos.apply_discount",
      "pos.cancel_item",
      "pos.cancel_sale",
      "pos.bleed_cash",
      "pos.supply_cash",
      "inventory.adjust",
      "inventory.view_cost",
      "financial.view_profit",
      "users.manage",
      "settings.manage",
    ],
  },
  {
    id: "usr-cashier-01",
    name: "Operador de Caixa",
    username: "caixa",
    role: "cashier",
    pin_code: "0000",
    active: true,
    permissions: [
      "pos.apply_discount",
      "pos.cancel_item",
    ],
  },
];

export async function loginIpc(credentials: LoginCredentials): Promise<UserProfile> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<UserProfile>("login", { credentials });
  }

  // Fallback dev browser
  const user = mockUsers.find(
    (u) => u.username.toLowerCase() === credentials.username.toLowerCase()
  );
  if (!user) {
    throw new Error("Usuário ou senha inválidos");
  }
  if (!user.active) {
    throw new Error("Usuário desativado pelo administrador");
  }
  // No mock dev, senha aceita padrão ou admin123
  if (credentials.password !== "admin123" && credentials.password !== "123456") {
    throw new Error("Usuário ou senha inválidos (senha dev: admin123)");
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
