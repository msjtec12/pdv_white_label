import React, { createContext, useContext, useEffect, useState } from "react";
import { BrandConfig, fetchWhiteLabelConfig, saveCompanySettingsIpc, UpdateCompanySettingsPayload } from "../services/ipc";

const THEME_STORAGE_KEY = "konnexy_theme_mode";

interface WhiteLabelContextType {
  config: BrandConfig | null;
  isLoading: boolean;
  isDark: boolean;
  toggleTheme: () => void;
  updateSettings: (payload: UpdateCompanySettingsPayload) => Promise<boolean>;
  refreshConfig: () => Promise<void>;
}

const WhiteLabelContext = createContext<WhiteLabelContextType | null>(null);

export const WhiteLabelProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [config, setConfig] = useState<BrandConfig | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "dark") return true;
      if (saved === "light") return false;
    } catch {
      // ignore storage errors
    }
    return false;
  });

  const applyDarkClass = (dark: boolean) => {
    const root = document.documentElement;
    if (dark) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  };

  const applyThemeTokens = (brand: BrandConfig, dark: boolean) => {
    const root = document.documentElement;

    // Injeção de variáveis CSS dinâmicas baseadas na marca
    root.style.setProperty("--primary", brand.theme.primaryColor);
    root.style.setProperty("--primary-hover", brand.theme.primaryHover || brand.theme.primaryColor);
    root.style.setProperty("--accent", brand.theme.accentColor);
    root.style.setProperty("--ring", brand.theme.primaryColor);
    root.style.setProperty("--radius", brand.theme.borderRadius || "0.5rem");

    applyDarkClass(dark);

    // Atualiza o título da janela do navegador / app
    document.title = brand.appName || "Konnexy PDV Core";
  };

  const loadConfig = async () => {
    try {
      setIsLoading(true);
      const data = await fetchWhiteLabelConfig();
      setConfig(data);
      applyThemeTokens(data, isDark);
    } catch (err) {
      console.error("Erro ao carregar configurações White Label:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    applyDarkClass(isDark);
    loadConfig();
  }, []);

  useEffect(() => {
    applyDarkClass(isDark);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
    if (config) {
      applyThemeTokens(config, isDark);
    }
  }, [isDark]);

  const toggleTheme = () => {
    setIsDark((prev) => !prev);
  };

  const updateSettings = async (payload: UpdateCompanySettingsPayload): Promise<boolean> => {
    const success = await saveCompanySettingsIpc(payload);
    if (success) {
      await loadConfig();
    }
    return success;
  };

  return (
    <WhiteLabelContext.Provider
      value={{
        config,
        isLoading,
        isDark,
        toggleTheme,
        updateSettings,
        refreshConfig: loadConfig,
      }}
    >
      {children}
    </WhiteLabelContext.Provider>
  );
};

export function useWhiteLabel(): WhiteLabelContextType {
  const context = useContext(WhiteLabelContext);
  if (!context) {
    throw new Error("useWhiteLabel deve ser utilizado dentro de um WhiteLabelProvider");
  }
  return context;
}
