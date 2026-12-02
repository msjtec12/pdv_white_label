import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import {
  UserProfile,
  SetupStatus,
  InitialSetupPayload,
  LoginCredentials,
  isTauriEnv,
  loginIpc,
  getSetupStatusIpc,
  completeInitialSetupIpc,
  getActiveSessionIpc,
  logoutSessionIpc,
  lockSessionIpc,
  unlockSessionWithPinIpc,
} from "../services/auth";

interface AuthContextType {
  currentUser: UserProfile | null;
  isAuthenticated: boolean;
  isLocked: boolean;
  isLoadingAuth: boolean;
  setupStatus: SetupStatus | null;
  login: (credentials: LoginCredentials) => Promise<UserProfile>;
  completeInitialSetup: (payload: InitialSetupPayload) => Promise<UserProfile>;
  refreshSetupStatus: () => Promise<void>;
  logout: () => Promise<void>;
  lockTerminal: () => Promise<void>;
  unlockWithPin: (pin: string) => Promise<boolean>;
  hasPermission: (permissionKey: string) => boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [isLocked, setIsLocked] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [setupStatus, setSetupStatus] = useState<SetupStatus | null>(null);

  const refreshSetupStatus = useCallback(async () => {
    try {
      const status = await getSetupStatusIpc();
      setSetupStatus(status);
    } catch {
      setSetupStatus({
        setup_completed: true,
        requires_initial_setup: false,
        default_admin_blocked: true,
        has_company_settings: true,
        commercial_mode: false,
      });
    }
  }, []);

  useEffect(() => {
    let active = true;
    const bootstrapAuth = async () => {
      try {
        // Nunca confiar em localStorage como autoridade de sessão no desktop Tauri;
        // sincronizar estado diretamente com SessionManager no backend Rust.
        const [status, session] = await Promise.all([
          getSetupStatusIpc(),
          getActiveSessionIpc(),
        ]);
        if (!active) return;
        setSetupStatus(status);
        setCurrentUser(session.user);
        setIsLocked(session.locked);
        if (isTauriEnv()) {
          localStorage.removeItem("konnexy_active_user");
        }
      } catch {
        if (!active) return;
        setSetupStatus({
          setup_completed: true,
          requires_initial_setup: false,
          default_admin_blocked: true,
          has_company_settings: false,
          commercial_mode: false,
        });
      } finally {
        if (active) setIsLoadingAuth(false);
      }
    };

    bootstrapAuth();
    return () => {
      active = false;
    };
  }, []);

  const login = async (credentials: LoginCredentials): Promise<UserProfile> => {
    const user = await loginIpc(credentials);
    setCurrentUser(user);
    setIsLocked(false);
    return user;
  };

  const completeInitialSetup = async (payload: InitialSetupPayload): Promise<UserProfile> => {
    const user = await completeInitialSetupIpc(payload);
    setCurrentUser(user);
    setIsLocked(false);
    await refreshSetupStatus();
    return user;
  };

  const logout = async () => {
    try {
      await logoutSessionIpc();
    } catch {
      // Garantir limpeza da UI mesmo em erro de IPC
    }
    setCurrentUser(null);
    setIsLocked(false);
    localStorage.removeItem("konnexy_active_user");
  };

  const lockTerminal = async () => {
    try {
      await lockSessionIpc();
    } catch {
      // fallback local
    }
    setIsLocked(true);
  };

  const unlockWithPin = async (pin: string): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      await unlockSessionWithPinIpc(pin);
      setIsLocked(false);
      return true;
    } catch {
      return false;
    }
  };

  const hasPermission = (permissionKey: string): boolean => {
    if (!currentUser) return false;
    if (currentUser.role === "admin") return true;
    return currentUser.permissions.includes(permissionKey);
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        isAuthenticated: !!currentUser,
        isLocked,
        isLoadingAuth,
        setupStatus,
        login,
        completeInitialSetup,
        refreshSetupStatus,
        logout,
        lockTerminal,
        unlockWithPin,
        hasPermission,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth deve ser utilizado dentro de um AuthProvider");
  }
  return ctx;
}
