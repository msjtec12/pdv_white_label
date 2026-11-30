import React from "react";
import { useWhiteLabel } from "../../white-label/WhiteLabelContext";
import { useAuth } from "../../auth/AuthContext";
import { Sun, Moon, Wifi, Store, Lock, LogOut, User } from "lucide-react";
import { Badge } from "./Badge";

export const Navbar: React.FC = () => {
  const { config, isDark, toggleTheme } = useWhiteLabel();
  const { currentUser, lockTerminal, logout } = useAuth();

  return (
    <header className="h-14 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 flex items-center justify-between select-none">
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-[var(--radius)] bg-[var(--primary)] flex items-center justify-center text-white shadow-xs">
          <Store className="w-5 h-5" />
        </div>
        <div>
          <h1 className="font-bold text-sm tracking-tight text-slate-800 dark:text-slate-100 flex items-center gap-2">
            {config?.appName || "Konnexy PDV Core"}
            <span className="text-[10px] font-normal text-slate-400">v0.2.0 (Fase 2)</span>
          </h1>
          <p className="text-[11px] text-slate-500 truncate max-w-xs">
            {config?.companyName || "Konnexy Tecnologia Comercial"}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3.5">
        {/* Indicador de Operação Offline-First */}
        <div className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-full border border-emerald-200 dark:border-emerald-800">
          <Wifi className="w-3.5 h-3.5" />
          <span className="font-medium">Offline-First Ativo</span>
        </div>

        {/* Informações do Operador Autenticado */}
        {currentUser && (
          <div className="flex items-center gap-2 pl-2 border-l border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
              <div className="w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500">
                <User className="w-3.5 h-3.5" />
              </div>
              <span className="font-semibold">{currentUser.name.split(" ")[0]}</span>
              <Badge variant={currentUser.role === "admin" ? "default" : "neutral"} className="text-[10px] py-0 px-1.5">
                {currentUser.role}
              </Badge>
            </div>

            <button
              onClick={lockTerminal}
              title="Bloquear Terminal"
              className="p-1.5 rounded-[var(--radius)] text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-amber-500 transition-colors cursor-pointer"
            >
              <Lock className="w-4 h-4" />
            </button>

            <button
              onClick={logout}
              title="Encerrar Sessão (Logout)"
              className="p-1.5 rounded-[var(--radius)] text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-red-500 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        )}

        <button
          onClick={toggleTheme}
          aria-label="Alternar tema claro/escuro"
          className="p-2 rounded-[var(--radius)] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>
    </header>
  );
};
