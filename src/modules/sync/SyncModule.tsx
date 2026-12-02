import React, { useState, useEffect } from "react";
import {
  Cloud,
  RefreshCw,
  CheckCircle,
  AlertCircle,
  Clock,
  Trash2,
  Wifi,
  WifiOff,
  ArrowUpRight,
  ArrowDownToLine,
  Layers,
  Settings2,
  RotateCcw,
  AlertTriangle,
} from "lucide-react";
import { Button } from "../../design-system/components/Button";
import { Badge } from "../../design-system/components/Badge";
import {
  SyncStatusOverview,
  SyncConflictItem,
  getSyncSettingsIpc,
  saveSyncSettingsIpc,
  getSyncStatusIpc,
  processSyncQueueIpc,
  pullRemoteSyncEventsIpc,
  listSyncConflictsIpc,
  resolveSyncConflictIpc,
  retryFailedSyncIpc,
  clearCompletedSyncIpc,
} from "../../services/sync";

export const SyncModule: React.FC = () => {
  const [syncStatus, setSyncStatus] = useState<SyncStatusOverview | null>(null);
  const [conflicts, setConflicts] = useState<SyncConflictItem[]>([]);
  const [apiUrl, setApiUrl] = useState("");
  const [installationId, setInstallationId] = useState("");
  const [syncToken, setSyncToken] = useState("");
  const [hasToken, setHasToken] = useState(false);
  const [syncEnabled, setSyncEnabled] = useState(false);
  const [multiTerminalEnabled, setMultiTerminalEnabled] = useState(false);

  const [isProcessing, setIsProcessing] = useState(false);
  const [isPulling, setIsPulling] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = async () => {
    try {
      const [data, conflictList] = await Promise.all([
        getSyncStatusIpc(),
        listSyncConflictsIpc().catch(() => [] as SyncConflictItem[]),
      ]);
      setSyncStatus(data);
      setConflicts(conflictList);
    } catch (err) {
      console.error("Erro ao obter status de sincronização", err);
    }
  };

  const loadSettings = async () => {
    try {
      const cfg = await getSyncSettingsIpc();
      setApiUrl(cfg.api_url || "");
      setInstallationId(cfg.installation_id || "");
      setHasToken(cfg.has_token);
      setSyncEnabled(cfg.enabled);
      setMultiTerminalEnabled(cfg.multi_terminal_enabled);
    } catch (err) {
      console.error("Erro ao carregar configurações de sincronização", err);
    }
  };

  useEffect(() => {
    loadSettings();
    loadStatus();
    const interval = setInterval(loadStatus, 10000);
    return () => clearInterval(interval);
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingConfig(true);
    setError(null);
    try {
      const saved = await saveSyncSettingsIpc(
        apiUrl.trim(),
        installationId.trim(),
        syncToken.trim() || null,
        syncEnabled,
        multiTerminalEnabled
      );
      setHasToken(saved.has_token);
      setMultiTerminalEnabled(saved.multi_terminal_enabled);
      setSyncToken("");
      setFeedback("Configurações de sincronização salvas no SQLite local.");
      setTimeout(() => setFeedback(null), 4000);
      await loadStatus();
    } catch (err) {
      setError(typeof err === "string" ? err : err instanceof Error ? err.message : "Erro ao salvar configurações");
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleProcessQueue = async () => {
    setIsProcessing(true);
    setError(null);
    try {
      const processedCount = await processSyncQueueIpc();
      setFeedback(`Sincronização (Push) concluída! ${processedCount} evento(s) confirmados no Neon.`);
      setTimeout(() => setFeedback(null), 4000);
      await loadStatus();
    } catch (err) {
      setError(typeof err === "string" ? err : err instanceof Error ? err.message : "Erro ao processar fila de sincronização");
      await loadStatus();
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePullRemote = async () => {
    setIsPulling(true);
    setError(null);
    try {
      const res = await pullRemoteSyncEventsIpc();
      setFeedback(
        `Multi-Caixa (Pull): ${res.applied_count} evento(s) aplicado(s), ${res.skipped_count} já existente(s)` +
          (res.conflicts_count > 0 ? `, ${res.conflicts_count} conflito(s) registrado(s) para revisão.` : ".")
      );
      setTimeout(() => setFeedback(null), 5000);
      await loadStatus();
    } catch (err) {
      setError(typeof err === "string" ? err : err instanceof Error ? err.message : "Erro ao baixar alterações de outros caixas");
      await loadStatus();
    } finally {
      setIsPulling(false);
    }
  };

  const handleResolveConflict = async (conflictId: string) => {
    try {
      await resolveSyncConflictIpc(conflictId);
      setFeedback("Conflito marcado como reconciliado.");
      setTimeout(() => setFeedback(null), 3000);
      await loadStatus();
    } catch (err) {
      setError(typeof err === "string" ? err : err instanceof Error ? err.message : "Erro ao resolver conflito");
    }
  };

  const handleRetryFailed = async () => {
    try {
      const reset = await retryFailedSyncIpc();
      setFeedback(`${reset} registro(s) com falha retornaram para a fila pendente.`);
      setTimeout(() => setFeedback(null), 3500);
      await loadStatus();
    } catch (err) {
      setError(typeof err === "string" ? err : err instanceof Error ? err.message : "Erro ao reenviar falhas");
    }
  };

  const handleClearCompleted = async () => {
    try {
      const cleared = await clearCompletedSyncIpc();
      setFeedback(`${cleared} registro(s) concluído(s) removidos do histórico local.`);
      setTimeout(() => setFeedback(null), 3000);
      await loadStatus();
    } catch (err) {
      setError(typeof err === "string" ? err : err instanceof Error ? err.message : "Erro ao limpar registros");
    }
  };

  const unresolvedConflicts = conflicts.filter((c) => !c.resolved);

  return (
    <div className="p-8 flex flex-col gap-6 max-w-6xl mx-auto select-none">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-2.5">
            <Cloud className="w-7 h-7 text-[var(--primary)]" />
            Sincronização Remota & Fila Offline-First
          </h1>
          <p className="text-sm text-slate-500">
            Operação 100% autônoma no SQLite local com envio autenticado, worker automático em segundo plano e proteção Windows DPAPI.
          </p>
          {syncStatus && (
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <Badge variant={syncStatus.worker_active ? "success" : "neutral"} className="text-[11px]">
                Worker em Segundo Plano: {syncStatus.worker_active ? "Ativo" : "Aguardando"}
              </Badge>
              <Badge variant={syncStatus.token_protected_dpapi ? "success" : "warning"} className="text-[11px]">
                Token: {syncStatus.token_protected_dpapi ? "Protegido via Windows DPAPI" : hasToken ? "Configurado" : "Não configurado"}
              </Badge>
              {syncStatus.is_syncing && (
                <Badge variant="default" className="text-[11px]">
                  Sincronização em andamento...
                </Badge>
              )}
              {(syncStatus.consecutive_failures ?? 0) > 0 && syncStatus.next_retry_at && (
                <Badge variant="warning" className="text-[11px]">
                  Backoff ({syncStatus.consecutive_failures} falha(s)) • Próxima tentativa:{" "}
                  {new Date(syncStatus.next_retry_at).toLocaleTimeString("pt-BR")}
                </Badge>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {syncStatus && syncStatus.failed_count > 0 && (
            <Button variant="outline" onClick={handleRetryFailed} className="gap-2 text-xs">
              <RotateCcw className="w-3.5 h-3.5" /> Reenfileirar Falhas ({syncStatus.failed_count})
            </Button>
          )}

          <Button
            variant="outline"
            onClick={handleClearCompleted}
            disabled={!syncStatus || syncStatus.completed_count === 0}
            className="gap-2 text-xs"
          >
            <Trash2 className="w-3.5 h-3.5" /> Limpar Concluídos
          </Button>

          {syncStatus?.multi_terminal_enabled && (
            <Button
              variant="outline"
              onClick={handlePullRemote}
              disabled={isPulling || !syncStatus?.is_configured}
              className="gap-2 text-xs font-bold"
            >
              <ArrowDownToLine className={`w-3.5 h-3.5 ${isPulling ? "animate-bounce" : ""}`} />
              {isPulling ? "Baixando..." : "Baixar de Outros Caixas"}
            </Button>
          )}

          <Button
            onClick={handleProcessQueue}
            disabled={isProcessing || !syncStatus?.is_configured}
            className="gap-2 font-bold shadow-md"
          >
            <RefreshCw className={`w-4 h-4 ${isProcessing ? "animate-spin" : ""}`} />
            {isProcessing ? "Sincronizando..." : "Sincronizar Fila Agora"}
          </Button>
        </div>
      </div>

      {feedback && (
        <div className="bg-emerald-500 text-white text-xs px-4 py-3 rounded-lg flex items-center justify-between font-medium">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4" />
            <span>{feedback}</span>
          </div>
          <button onClick={() => setFeedback(null)}>✕</button>
        </div>
      )}

      {error && (
        <div className="bg-rose-500 text-white text-xs px-4 py-3 rounded-lg flex items-center justify-between font-medium">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4" />
            <span>{error}</span>
          </div>
          <button onClick={() => setError(null)}>✕</button>
        </div>
      )}

      {/* KPI Cards de Sincronização */}
      {syncStatus && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                Conectividade
              </span>
              {syncStatus.is_online ? (
                <Wifi className="w-4 h-4 text-emerald-500" />
              ) : (
                <WifiOff className="w-4 h-4 text-amber-500" />
              )}
            </div>
            <div
              className={`text-xl font-extrabold mt-2 flex items-center gap-2 ${
                syncStatus.is_online ? "text-emerald-600" : "text-amber-600"
              }`}
            >
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  syncStatus.is_online ? "bg-emerald-500 animate-pulse" : "bg-amber-500"
                }`}
              />
              {syncStatus.is_online
                ? "Online (API Autenticada)"
                : syncStatus.is_configured
                ? "Offline (Modo Local)"
                : "Não configurada"}
            </div>
            <span className="text-[11px] text-slate-400 mt-1">
              {syncStatus.multi_terminal_enabled
                ? "Modo Multi-Caixa (Push + Pull) ativo"
                : "Caixa único (somente envio local → nuvem)"}
            </span>
          </div>

          <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                Fila Pendente
              </span>
              <Clock className="w-4 h-4 text-amber-500" />
            </div>
            <div className="text-2xl font-extrabold text-amber-500 mt-2">
              {syncStatus.pending_count} registros
            </div>
            <span className="text-[11px] text-slate-400 mt-1">
              {syncStatus.failed_count > 0
                ? `${syncStatus.failed_count} com falha aguardando revisão`
                : "Aguardando envio assíncrono"}
            </span>
          </div>

          <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                Confirmados na Nuvem
              </span>
              <CheckCircle className="w-4 h-4 text-emerald-500" />
            </div>
            <div className="text-2xl font-extrabold text-slate-800 dark:text-slate-100 mt-2">
              {syncStatus.completed_count} registros
            </div>
            <span className="text-[11px] text-slate-400 mt-1">
              Recebidos com idempotência no Neon
            </span>
          </div>

          <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                Conflitos Multi-Caixa
              </span>
              <ArrowUpRight className="w-4 h-4 text-slate-400" />
            </div>
            <div
              className={`text-2xl font-extrabold mt-2 ${
                unresolvedConflicts.length > 0 ? "text-rose-500" : "text-emerald-600"
              }`}
            >
              {unresolvedConflicts.length} pendente(s)
            </div>
            <span className="text-[11px] text-slate-400 mt-1">
              {syncStatus.last_sync_at
                ? `Último envio: ${new Date(syncStatus.last_sync_at).toLocaleTimeString("pt-BR")}`
                : "Sem envio confirmado"}
            </span>
          </div>
        </div>
      )}

      {/* Alerta explícito de conflitos multi-caixa pendentes */}
      {unresolvedConflicts.length > 0 && (
        <div className="border border-rose-300 dark:border-rose-800 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300 font-bold text-sm">
            <AlertTriangle className="w-4 h-4" />
            Conflitos de Estoque / Catálogo Multi-Caixa para Reconciliação ({unresolvedConflicts.length})
          </div>
          <div className="flex flex-col gap-2">
            {unresolvedConflicts.map((c) => (
              <div
                key={c.id}
                className="flex flex-col md:flex-row md:items-center justify-between gap-2 p-3 rounded-lg bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900 text-xs"
              >
                <div>
                  <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                    {c.entity_name} ({c.entity_id})
                  </span>
                  <p className="text-rose-600 dark:text-rose-400 mt-0.5">{c.conflict_reason}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleResolveConflict(c.id)}
                  className="shrink-0"
                >
                  Marcar como Reconciliado
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Configuração de Conexão com Gateway/Core */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 shadow-xs p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Settings2 className="w-4 h-4 text-[var(--primary)]" />
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
              Credenciais da API de Sincronização (Sem acesso direto ao banco)
            </h2>
          </div>
          <Badge variant={hasToken ? "success" : "warning"}>
            {hasToken ? "Token Configurado" : "Token Pendente"}
          </Badge>
        </div>

        <form onSubmit={handleSaveSettings} className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="flex flex-col gap-1">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              URL Base da API (Gateway Vercel)
            </label>
            <input
              type="url"
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              placeholder="https://pdv-white-label.vercel.app"
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 text-xs"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Installation ID (Painel Admin)
            </label>
            <input
              type="text"
              value={installationId}
              onChange={(e) => setInstallationId(e.target.value)}
              placeholder="UUID da instalação"
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 text-xs font-mono"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Bearer Token {hasToken ? "(deixe em branco para manter)" : "*"}
            </label>
            <input
              type="password"
              value={syncToken}
              onChange={(e) => setSyncToken(e.target.value)}
              placeholder="knx_sync_..."
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 text-xs font-mono"
            />
          </div>

          <div className="md:col-span-3 flex flex-col gap-2 pt-2">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={syncEnabled}
                onChange={(e) => setSyncEnabled(e.target.checked)}
                className="rounded"
              />
              Habilitar verificação de conectividade e sincronização remota para este terminal
            </label>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={multiTerminalEnabled}
                  onChange={(e) => setMultiTerminalEnabled(e.target.checked)}
                  className="rounded"
                />
                Ativar Modo Multi-Caixa (baixar alterações de catálogo e deltas de estoque de outros terminais da empresa)
              </label>

              <Button type="submit" size="sm" disabled={isSavingConfig}>
                {isSavingConfig ? "Salvando..." : "Salvar Configuração"}
              </Button>
            </div>
          </div>
        </form>
      </div>

      {/* Tabela da Fila de Sincronização */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900 shadow-xs">
        <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider flex items-center gap-2">
            <Layers className="w-4 h-4 text-[var(--primary)]" />
            Registros Recentes na Fila (sync_queue)
          </span>
          <span className="text-xs text-slate-400">SQLite WAL Persistente</span>
        </div>

        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800/40 text-xs font-semibold text-slate-500 uppercase border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="py-2.5 px-4">Entidade</th>
              <th className="py-2.5 px-4">Identificador (ID)</th>
              <th className="py-2.5 px-4 text-center">Operação</th>
              <th className="py-2.5 px-4 text-center">Tentativas</th>
              <th className="py-2.5 px-4 text-center">Status</th>
              <th className="py-2.5 px-4 text-right">Criado em</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {!syncStatus || syncStatus.recent_items.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400 text-xs">
                  A fila de sincronização está vazia. Não há registros recentes na fila.
                </td>
              </tr>
            ) : (
              syncStatus.recent_items.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 text-xs">
                  <td className="py-3 px-4 font-mono font-bold text-slate-700 dark:text-slate-200">
                    {item.entity_name}
                    {item.last_error && (
                      <div className="text-[10px] font-normal text-rose-500 truncate max-w-xs" title={item.last_error}>
                        {item.last_error}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-500">{item.entity_id}</td>
                  <td className="py-3 px-4 text-center">
                    <span
                      className={`inline-block px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                        item.operation === "INSERT"
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                          : item.operation === "UPDATE"
                          ? "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300"
                          : "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
                      }`}
                    >
                      {item.operation}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-center font-mono">{item.attempts}</td>
                  <td className="py-3 px-4 text-center">
                    <Badge
                      variant={
                        item.status === "completed"
                          ? "success"
                          : item.status === "pending"
                          ? "warning"
                          : "danger"
                      }
                      className="text-[10px]"
                    >
                      {item.status === "completed"
                        ? "Sincronizado"
                        : item.status === "pending"
                        ? "Pendente"
                        : "Falha"}
                    </Badge>
                  </td>
                  <td className="py-3 px-4 text-right text-slate-400 text-[11px]">
                    {new Date(item.created_at).toLocaleTimeString("pt-BR")}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
