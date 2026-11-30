/**
 * Konnexy PDV Core — Camada de Abstração IPC (Tauri 2 / Browser Fallback)
 * 
 * Permite que a aplicação execute nativamente no Tauri com SQLite,
 * mas também proveja fallback controlado para desenvolvimento web e testes.
 */

export interface SystemStatus {
  app_version: string;
  os: string;
  sqlite_version: string;
  current_time_utc: string;
  is_healthy: boolean;
}

export interface BrandConfig {
  brandId: string;
  appName: string;
  companyName: string;
  tradeName: string;
  cnpj: string;
  ie: string;
  phone: string;
  email: string;
  address: {
    street: string;
    number: string;
    neighborhood: string;
    city: string;
    state: string;
    zip: string;
  };
  theme: {
    mode: string;
    primaryColor: string;
    primaryHover: string;
    accentColor: string;
    borderRadius: string;
  };
  modules: {
    dashboard: boolean;
    pos: boolean;
    products: boolean;
    inventory: boolean;
    customers: boolean;
    suppliers: boolean;
    financial: boolean;
    reports: boolean;
    audit: boolean;
    settings: boolean;
    cloudSync: boolean;
  };
  receipt: {
    showLogo: boolean;
    headerLines: string[];
    footer: string;
  };
}

export interface UpdateCompanySettingsPayload {
  appName: string;
  companyName: string;
  tradeName?: string;
  cnpj?: string;
  ie?: string;
  phone?: string;
  email?: string;
  primaryColor: string;
  accentColor: string;
  receiptFooter?: string;
}

const isTauriEnv = () => {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
};

// Fallback de memória para ambiente browser
let mockBrandConfig: BrandConfig = {
  brandId: "konnexy-default",
  appName: "Konnexy PDV Core",
  companyName: "Konnexy Tecnologia Comercial Ltda",
  tradeName: "Konnexy Automação",
  cnpj: "12.345.678/0001-90",
  ie: "123.456.789.000",
  phone: "(11) 4002-8922",
  email: "contato@konnexy.com.br",
  address: {
    street: "Avenida Paulista",
    number: "1000",
    neighborhood: "Bela Vista",
    city: "São Paulo",
    state: "SP",
    zip: "01310-100",
  },
  theme: {
    mode: "light",
    primaryColor: "#0284c7",
    primaryHover: "#0369a1",
    accentColor: "#0ea5e9",
    borderRadius: "0.5rem",
  },
  modules: {
    dashboard: true,
    pos: true,
    products: true,
    inventory: true,
    customers: true,
    suppliers: true,
    financial: true,
    reports: true,
    audit: true,
    settings: true,
    cloudSync: false,
  },
  receipt: {
    showLogo: true,
    headerLines: [
      "Konnexy PDV - Automação Comercial",
      "CNPJ: 12.345.678/0001-90",
    ],
    footer: "Obrigado pela preferência! Volte sempre.",
  },
};

export async function fetchSystemStatus(): Promise<SystemStatus> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<SystemStatus>("get_system_status");
  }
  return {
    app_version: "0.1.0",
    os: "browser-dev",
    sqlite_version: "3.45.1 (Mock Web)",
    current_time_utc: new Date().toISOString(),
    is_healthy: true,
  };
}

export async function fetchWhiteLabelConfig(): Promise<BrandConfig> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<BrandConfig>("get_white_label_config");
  }
  return mockBrandConfig;
}

export async function saveCompanySettingsIpc(
  payload: UpdateCompanySettingsPayload
): Promise<boolean> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<boolean>("save_company_settings", { payload });
  }
  mockBrandConfig = {
    ...mockBrandConfig,
    appName: payload.appName,
    companyName: payload.companyName,
    tradeName: payload.tradeName ?? mockBrandConfig.tradeName,
    cnpj: payload.cnpj ?? mockBrandConfig.cnpj,
    ie: payload.ie ?? mockBrandConfig.ie,
    phone: payload.phone ?? mockBrandConfig.phone,
    email: payload.email ?? mockBrandConfig.email,
    theme: {
      ...mockBrandConfig.theme,
      primaryColor: payload.primaryColor,
      accentColor: payload.accentColor,
    },
    receipt: {
      ...mockBrandConfig.receipt,
      footer: payload.receiptFooter ?? mockBrandConfig.receipt.footer,
    },
  };
  return true;
}
