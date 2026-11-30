import React, { createContext, useContext, useState, useEffect } from "react";
import { UserProfile, loginIpc, verifyPinIpc, LoginCredentials } from "../services/auth";

interface AuthContextType {
  currentUser: UserProfile | null;
  isAuthenticated: boolean;
  isLocked: boolean;
  login: (credentials: LoginCredentials) => Promise<UserProfile>;
  logout: () => void;
  lockTerminal: () => void;
  unlockWithPin: (pin: string) => Promise<boolean>;
  hasPermission: (permissionKey: string) => boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

const STORAGE_KEY = "konnexy_active_user";

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  const [isLocked, setIsLocked] = useState(false);

  useEffect(() => {
    if (currentUser) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(currentUser));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  }, [currentUser]);

  const login = async (credentials: LoginCredentials): Promise<UserProfile> => {
    const user = await loginIpc(credentials);
    setCurrentUser(user);
    setIsLocked(false);
    return user;
  };

  const logout = () => {
    setCurrentUser(null);
    setIsLocked(false);
    localStorage.removeItem(STORAGE_KEY);
  };

  const lockTerminal = () => {
    setIsLocked(true);
  };

  const unlockWithPin = async (pin: string): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const authorizedUser = await verifyPinIpc({ pin_code: pin });
      if (authorizedUser.id === currentUser.id || authorizedUser.role === "admin" || authorizedUser.role === "manager") {
        setIsLocked(false);
        return true;
      }
      return false;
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
        login,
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
