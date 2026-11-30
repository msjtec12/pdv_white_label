import React, { useState, useEffect } from "react";
import { 
  Shield, 
  Search, 
  Filter, 
  User, 
  RefreshCw
} from "lucide-react";
import { Button } from "../../design-system/components/Button";
import { AuditLogEntry, listAuditLogsIpc } from "../../services/audit";

export const AuditModule: React.FC = () => {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [actionFilter, setActionFilter] = useState<string>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  const loadLogs = async () => {
    setIsLoading(true);
    try {
      const data = await listAuditLogsIpc(100, actionFilter);
      setLogs(data);
    } catch (err) {
      console.error("Erro ao carregar logs de auditoria", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, [actionFilter]);

  const filteredLogs = logs.filter((log) => {
    if (!searchTerm) return true;
    const term = searchTerm.toLowerCase();
    return (
      log.action.toLowerCase().includes(term) ||
      (log.user_name && log.user_name.toLowerCase().includes(term)) ||
      (log.entity_name && log.entity_name.toLowerCase().includes(term)) ||
      (log.details_json && log.details_json.toLowerCase().includes(term))
    );
  });

  return (
    <div className="p-8 max-w-6xl mx-auto flex flex-col gap-6 select-none">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-2.5">
            <Shield className="w-7 h-7 text-[var(--primary)]" />
            Trilha de Auditoria do Sistema
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Logs append-only de ações administrativas, vendas, cancelamentos, suprimentos e restaurações.
          </p>
        </div>

        <Button onClick={loadLogs} variant="outline" className="gap-2 text-xs">
          <RefreshCw className="w-3.5 h-3.5" /> Atualizar Logs
        </Button>
      </div>

      {/* Barra de Filtros */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2 flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filtrar por usuário, ação ou detalhes..."
            className="w-full text-xs bg-transparent border-0 outline-hidden text-slate-800 dark:text-slate-100"
          />
        </div>

        <div className="flex items-center gap-2 text-xs">
          <Filter className="w-3.5 h-3.5 text-slate-400" />
          <span className="font-semibold text-slate-500">Ação:</span>
          {["all", "LOGIN", "CREATE_SALE", "CANCEL_SALE", "RECEIVE_PURCHASE"].map((act) => (
            <button
              key={act}
              onClick={() => setActionFilter(act)}
              className={`px-2.5 py-1 rounded cursor-pointer font-medium ${
                actionFilter === act
                  ? "bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900"
                  : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              {act === "all" ? "Todas" : act}
            </button>
          ))}
        </div>
      </div>

      {/* Tabela de Auditoria */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900 shadow-xs">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-500 uppercase border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="py-3 px-4">Ação Registrada</th>
              <th className="py-3 px-4">Operador / Usuário</th>
              <th className="py-3 px-4">Entidade</th>
              <th className="py-3 px-4">Detalhes</th>
              <th className="py-3 px-4">Terminal</th>
              <th className="py-3 px-4 text-right">Data / Hora</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {isLoading ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400 text-xs">
                  Carregando trilha de auditoria do SQLite...
                </td>
              </tr>
            ) : filteredLogs.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400 text-xs">
                  Nenhum log encontrado para os critérios selecionados.
                </td>
              </tr>
            ) : (
              filteredLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 text-xs">
                  <td className="py-3 px-4 font-mono font-bold text-slate-800 dark:text-slate-100">
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px]">
                      {log.action}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                    <div className="flex items-center gap-1.5 font-medium">
                      <User className="w-3.5 h-3.5 text-slate-400" />
                      <span>{log.user_name || "Sistema / Automático"}</span>
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-500">
                    {log.entity_name ? `${log.entity_name} (${log.entity_id || ""})` : "-"}
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-slate-500 max-w-xs truncate" title={log.details_json || ""}>
                    {log.details_json || "-"}
                  </td>
                  <td className="py-3 px-4 text-slate-400 font-mono text-[11px]">
                    {log.ip_or_terminal || "Local"}
                  </td>
                  <td className="py-3 px-4 text-right text-slate-400 font-mono text-[11px]">
                    {new Date(log.created_at).toLocaleString("pt-BR")}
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
