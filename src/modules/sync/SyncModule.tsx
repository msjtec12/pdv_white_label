import React, { useState, useEffect } from "react";
import { 
  Cloud, 
  RefreshCw, 
  CheckCircle, 
  AlertCircle, 
  Clock, 
  Trash2, 
  Wifi, 
  ArrowUpRight,
  Layers
} from "lucide-react";
import { Button } from "../../design-system/components/Button";
import { Badge } from "../../design-system/components/Badge";
import { 
  SyncStatusOverview, 
  getSyncStatusIpc, 
  processSyncQueueIpc, 
  clearCompletedSyncIpc 
} from "../../services/sync";

export const SyncModule: React.FC = () => {
  const [syncStatus, setSyncStatus] = useState<SyncStatusOverview | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = async () => {
    try {
      const data = await getSyncStatusIpc();
      setSyncStatus(data);
    } catch (err) {
      console.error("Erro ao obter status de sincronização", err);
    }
  };

  useEffect(() => {
    loadStatus();
    const interval = setInterval(loadStatus, 5000);
    return () => clearInterval(interval);
  }, []);

  const handleProcessQueue = async () => {
    setIsProcessing(true);
    setError(null);
    try {
      const processedCount = await processSyncQueueIpc();
      setFeedback(`Fila sincronizada com sucesso! ${processedCount} registro(s) processados.`);
      setTimeout(() => setFeedback(null), 3500);
      loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao processar fila de sincronização");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleClearCompleted = async () => {
    try {
      const cleared = await clearCompletedSyncIpc();
      setFeedback(`${cleared} registro(s) concluído(s) removidos do log local.`);
      setTimeout(() => setFeedback(null), 3000);
      loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao limpar registros");
    }
  };

  return (
    <div className="p-8 flex flex-col gap-6 max-w-6xl mx-auto select-none">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-2.5">
            <Cloud className="w-7 h-7 text-[var(--primary)]" />
            Sincronização Remota & Fila Offline-First
          </h1>
          <p className="text-sm text-slate-500">
            Operação 100% autônoma no SQLite local com fila persistente e envio assíncrono para a nuvem.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={handleClearCompleted}
            disabled={true}
            className="gap-2 text-xs"
          >
            <Trash2 className="w-3.5 h-3.5" /> Limpar Concluídos
          </Button>

          <Button
            onClick={handleProcessQueue}
            disabled={isProcessing || !syncStatus?.is_online}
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
              <Wifi className="w-4 h-4 text-emerald-500" />
            </div>
            <div className="text-xl font-extrabold text-emerald-600 mt-2 flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
              Não configurada
            </div>
            <span className="text-[11px] text-slate-400 mt-1">
              Integração remota pendente; dados locais preservados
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
              Aguardando envio assíncrono
            </span>
          </div>

          <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                Sincronizados
              </span>
              <CheckCircle className="w-4 h-4 text-emerald-500" />
            </div>
            <div className="text-2xl font-extrabold text-slate-800 dark:text-slate-100 mt-2">
              {syncStatus.completed_count} registros
            </div>
            <span className="text-[11px] text-slate-400 mt-1">
              Registros marcados como concluídos localmente; envio não comprovado
            </span>
          </div>

          <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                Último Envio
              </span>
              <ArrowUpRight className="w-4 h-4 text-slate-400" />
            </div>
            <div className="text-xs font-bold text-slate-700 dark:text-slate-200 mt-2">
              {syncStatus.last_sync_at
                ? new Date(syncStatus.last_sync_at).toLocaleString("pt-BR")
                : "Sem envio recente"}
            </div>
            <span className="text-[11px] text-slate-400 mt-1">
              Atualização automática a cada 5s
            </span>
          </div>
        </div>
      )}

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
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-500">
                    {item.entity_id}
                  </td>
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
                  <td className="py-3 px-4 text-center font-mono">
                    {item.attempts}
                  </td>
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
