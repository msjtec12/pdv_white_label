import React, { useEffect, useState } from "react";
import { useWhiteLabel } from "../../white-label/WhiteLabelContext";
import { useAuth } from "../../auth/AuthContext";
import { isTauriEnv } from "../../services/auth";
import { getSyncStatusIpc, SyncStatusOverview } from "../../services/sync";
import {
  Sun,
  Moon,
  Wifi,
  WifiOff,
  RefreshCw,
  AlertTriangle,
  Store,
  Lock,
  LogOut,
  User,
} from "lucide-react";
import { Badge } from "./Badge";

export const Navbar: React.FC = () => {
  const { config, isDark, toggleTheme } = useWhiteLabel();
  const { currentUser, lockTerminal, logout } = useAuth();
  const [syncStatus, setSyncStatus] = useState<SyncStatusOverview | null>(null);

  useEffect(() => {
    if (!currentUser || !isTauriEnv()) return;
    let mounted = true;

    const pollSync = async () => {
      try {
        const st = await getSyncStatusIpc();
        if (mounted) setSyncStatus(st);
      } catch {
        // Silencioso para não atrapalhar o PDV
      }
    };

    pollSync();
    const timer = window.setInterval(pollSync, 30000);
    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, [currentUser]);

  return (
    <header className="h-14 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 flex items-center justify-between select-none">
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-[var(--radius)] bg-[var(--primary)] flex items-center justify-center text-white shadow-xs">
          <Store className="w-5 h-5" />
        </div>
        <div>
          <h1 className="font-bold text-sm tracking-tight text-slate-800 dark:text-slate-100 flex items-center gap-2">
            {config?.appName || "Konnexy PDV Core"}
            <span className="text-[10px] font-normal text-slate-400">v0.1.0</span>
          </h1>
          <p className="text-[11px] text-slate-500 truncate max-w-xs">
            {config?.companyName || "Konnexy Tecnologia Comercial"}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        {/* Indicadores em tempo real de conectividade, fila pendente, última sync e conflitos */}
        {syncStatus?.is_syncing ? (
          <div className="flex items-center gap-1.5 text-xs text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/40 px-2.5 py-1 rounded-full border border-sky-200 dark:border-sky-800">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            <span className="font-medium">Sincronizando...</span>
          </div>
        ) : syncStatus?.is_configured ? (
          <div
            title={
              syncStatus.last_sync_at
                ? `Última sincronização: ${new Date(syncStatus.last_sync_at).toLocaleString("pt-BR")}`
                : "Aguardando primeira sincronização confirmada"
            }
            className={`flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border ${
              syncStatus.is_online
                ? "text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800"
                : "text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800"
            }`}
          >
            {syncStatus.is_online ? (
              <Wifi className="w-3.5 h-3.5" />
            ) : (
              <WifiOff className="w-3.5 h-3.5" />
            )}
            <span className="font-medium">
              {syncStatus.is_online ? "Nuvem Online" : "Offline-First"}
            </span>
            {syncStatus.pending_count > 0 && (
              <span className="ml-1 px-1.5 py-0.2 rounded-full bg-amber-500/20 text-[10px] font-bold">
                {syncStatus.pending_count} pend.
              </span>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-full border border-emerald-200 dark:border-emerald-800">
            <Wifi className="w-3.5 h-3.5" />
            <span className="font-medium">Offline-First Local</span>
          </div>
        )}

        {(syncStatus?.unresolved_conflicts_count ?? 0) > 0 && (
          <div
            title="Existem conflitos de sincronização pendentes de revisão manual no módulo Sincronização"
            className="flex items-center gap-1 text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 px-2.5 py-1 rounded-full border border-rose-200 dark:border-rose-800 font-semibold"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>{syncStatus?.unresolved_conflicts_count} conflito(s)</span>
          </div>
        )}

        {/* Informações do Operador Autenticado */}
        {currentUser && (
          <div className="flex items-center gap-2 pl-2 border-l border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
              <div className="w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500">
                <User className="w-3.5 h-3.5" />
              </div>
              <span className="font-semibold">{currentUser.name.split(" ")[0]}</span>
              <Badge
                variant={currentUser.role === "admin" ? "default" : "neutral"}
                className="text-[10px] py-0 px-1.5"
              >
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
