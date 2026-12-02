import React, { useState, useEffect } from "react";
import { 
  Database, 
  RotateCcw, 
  ShieldCheck, 
  Check, 
  AlertCircle, 
  HardDrive, 
  Clock, 
  FileCheck,
  AlertTriangle,
  FolderArchive
} from "lucide-react";
import { Button } from "../../design-system/components/Button";
import { 
  BackupMetadata, 
  createBackupIpc, 
  listBackupsIpc, 
  validateAndRestoreBackupIpc,
  getBackupSettingsIpc,
  saveBackupSettingsIpc,
} from "../../services/backup";

export const BackupModule: React.FC = () => {
  const [backups, setBackups] = useState<BackupMetadata[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Agendamento de backup automático (P1)
  const [autoEnabled, setAutoEnabled] = useState(true);
  const [intervalHours, setIntervalHours] = useState(24);
  const [retentionCount, setRetentionCount] = useState(14);
  const [customDir, setCustomDir] = useState("");
  const [lastAutoBackupAt, setLastAutoBackupAt] = useState<string | null>(null);
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);

  // Modal de Restauração
  const [targetRestore, setTargetRestore] = useState<BackupMetadata | null>(null);
  const [restoreConfirmText, setRestoreConfirmText] = useState("");

  const loadBackups = async () => {
    setIsLoading(true);
    try {
      const [list, schedule] = await Promise.all([
        listBackupsIpc(),
        getBackupSettingsIpc().catch(() => null),
      ]);
      setBackups(list);
      if (schedule) {
        setAutoEnabled(schedule.auto_enabled);
        setIntervalHours(schedule.interval_hours);
        setRetentionCount(schedule.retention_count);
        setCustomDir(schedule.custom_dir || "");
        setLastAutoBackupAt(schedule.last_auto_backup_at || null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar lista de backups");
    } finally {
      setIsLoading(false);
    }
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSchedule(true);
    setError(null);
    try {
      const saved = await saveBackupSettingsIpc(
        autoEnabled,
        Number(intervalHours) || 24,
        Number(retentionCount) || 14,
        customDir.trim() || undefined
      );
      setAutoEnabled(saved.auto_enabled);
      setIntervalHours(saved.interval_hours);
      setRetentionCount(saved.retention_count);
      setCustomDir(saved.custom_dir || "");
      setLastAutoBackupAt(saved.last_auto_backup_at || null);
      setFeedback("Política de backup automático salva com sucesso!");
      setTimeout(() => setFeedback(null), 4000);
    } catch (err) {
      setError(typeof err === "string" ? err : err instanceof Error ? err.message : "Erro ao salvar política de backup");
    } finally {
      setIsSavingSchedule(false);
    }
  };

  useEffect(() => {
    loadBackups();
  }, []);

  const handleCreateBackup = async () => {
    setIsProcessing(true);
    setError(null);
    try {
      const meta = await createBackupIpc();
      setFeedback(`Backup gerado com sucesso! Arquivo: ${meta.filename} (${(meta.size_bytes / 1024).toFixed(1)} KB)`);
      setTimeout(() => setFeedback(null), 4000);
      loadBackups();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao criar snapshot de backup");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!targetRestore) return;
    if (restoreConfirmText !== "RESTAURAR") {
      setError("Digite 'RESTAURAR' para confirmar a substituição da base de dados");
      return;
    }

    setIsProcessing(true);
    setError(null);
    try {
      await validateAndRestoreBackupIpc(targetRestore.filepath);
      setTargetRestore(null);
      setRestoreConfirmText("");
      setFeedback("Banco de dados restaurado e validado com sucesso! Recarregue a página se necessário.");
      setTimeout(() => setFeedback(null), 5000);
      loadBackups();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro na validação e restauração do backup");
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="p-8 flex flex-col gap-6 max-w-6xl mx-auto select-none">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-2.5">
            <Database className="w-7 h-7 text-[var(--primary)]" />
            Backup & Restauração Segura
          </h1>
          <p className="text-sm text-slate-500">
            Snapshots atômicos via SQLite VACUUM INTO, verificação de integridade e checksum SHA-256 anti-corrupção.
          </p>
        </div>

        <Button
          onClick={handleCreateBackup}
          disabled={isProcessing}
          className="gap-2 font-bold shadow-md shrink-0"
        >
          <HardDrive className="w-4 h-4" />
          {isProcessing ? "Gerando Snapshot..." : "Criar Backup Agora (Snapshot)"}
        </Button>
      </div>

      {feedback && (
        <div className="bg-emerald-500 text-white text-xs px-4 py-3 rounded-lg flex items-center justify-between font-medium">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4" />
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

      {/* Cards Informativos */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
            <FolderArchive className="w-4 h-4" /> Backups Disponíveis
          </span>
          <div className="text-2xl font-extrabold text-slate-800 dark:text-slate-100 mt-2">
            {backups.length} arquivo(s)
          </div>
          <span className="text-[11px] text-slate-400 mt-1">Armazenados no diretório local seguro</span>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
            <Clock className="w-4 h-4" /> Último Snapshot
          </span>
          <div className="text-base font-bold text-slate-700 dark:text-slate-200 mt-2">
            {backups.length > 0
              ? new Date(backups[0].created_at).toLocaleString("pt-BR")
              : "Nenhum backup criado ainda"}
          </div>
          <span className="text-[11px] text-emerald-600 font-medium mt-1">
            Garantia de integridade SQLite
          </span>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4" /> Proteção de Dados
          </span>
          <div className="text-base font-bold text-slate-700 dark:text-slate-200 mt-2">
            Snapshot Zero-Freeze
          </div>
          <span className="text-[11px] text-slate-400 mt-1">
            Não interrompe nem atrasa o PDV
          </span>
        </div>
      </div>

      {/* Configuração de Backup Automático (P1) */}
      <form
        onSubmit={handleSaveSchedule}
        className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col gap-4"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
              Agendamento de Backup Automático & Retenção
            </h3>
            <p className="text-xs text-slate-400">
              Executado automaticamente em segundo plano sem travar o caixa.
              {lastAutoBackupAt && ` Último automático: ${new Date(lastAutoBackupAt).toLocaleString("pt-BR")}`}
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={autoEnabled}
              onChange={(e) => setAutoEnabled(e.target.checked)}
              className="rounded text-[var(--primary)]"
            />
            Backup automático ativo
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold text-slate-500">Intervalo (horas)</label>
            <input
              type="number"
              min={1}
              max={720}
              value={intervalHours}
              onChange={(e) => setIntervalHours(Number(e.target.value))}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 text-xs"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold text-slate-500">Retenção (máx. cópias auto)</label>
            <input
              type="number"
              min={1}
              max={365}
              value={retentionCount}
              onChange={(e) => setRetentionCount(Number(e.target.value))}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 text-xs"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold text-slate-500">Pasta externa opcional (ex: D:\BackupsPDV)</label>
            <input
              type="text"
              value={customDir}
              onChange={(e) => setCustomDir(e.target.value)}
              placeholder="Padrão: %APPDATA%\...\backups"
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 text-xs"
            />
          </div>
          <Button type="submit" isLoading={isSavingSchedule} className="text-xs font-bold">
            Salvar Política Automática
          </Button>
        </div>
      </form>

      {/* Tabela de Backups Realizados */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900 shadow-xs">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-500 uppercase border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="py-3 px-4">Nome do Arquivo / Snapshot</th>
              <th className="py-3 px-4">Data e Hora</th>
              <th className="py-3 px-4 text-center">Tamanho</th>
              <th className="py-3 px-4">Checksum SHA-256</th>
              <th className="py-3 px-4 text-center w-36">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {isLoading ? (
              <tr>
                <td colSpan={5} className="py-12 text-center text-slate-400">
                  Carregando lista de snapshots...
                </td>
              </tr>
            ) : backups.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-12 text-center text-slate-400">
                  Nenhum arquivo de backup encontrado. Clique em "Criar Backup Agora" para gerar uma cópia segura.
                </td>
              </tr>
            ) : (
              backups.map((b) => (
                <tr key={b.filename} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                  <td className="py-3.5 px-4 font-semibold text-slate-800 dark:text-slate-100">
                    <div className="flex items-center gap-2">
                      <FileCheck className="w-4 h-4 text-emerald-500" />
                      <span>{b.filename}</span>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300">
                    {new Date(b.created_at).toLocaleString("pt-BR")}
                  </td>
                  <td className="py-3.5 px-4 text-center font-mono text-xs">
                    {(b.size_bytes / 1024).toFixed(1)} KB
                  </td>
                  <td className="py-3.5 px-4 font-mono text-[11px] text-slate-400">
                    {b.sha256_hash ? b.sha256_hash.substring(0, 16) + "..." : "Calculado"}
                  </td>
                  <td className="py-3.5 px-4 text-center">
                    <button
                      onClick={() => setTargetRestore(b)}
                      className="px-2.5 py-1 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 text-xs font-bold hover:bg-amber-100 transition-colors cursor-pointer flex items-center gap-1 mx-auto"
                      title="Restaurar este backup com integridade validada"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Restaurar
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* MODAL DE RESTAURAÇÃO SEGURA */}
      {targetRestore && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-md w-full p-6">
            <h3 className="font-bold text-lg text-slate-800 dark:text-slate-100 flex items-center gap-2 mb-2 text-rose-600">
              <AlertTriangle className="w-5 h-5" />
              Confirmar Restauração de Banco
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              O arquivo <strong>{targetRestore.filename}</strong> será validado via <code>PRAGMA integrity_check</code> antes da restauração.
              Um backup de emergência dos dados atuais será gerado automaticamente.
            </p>

            <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 rounded-lg text-xs text-rose-700 dark:text-rose-300 mb-4">
              Para prosseguir, digite <strong>RESTAURAR</strong> no campo abaixo:
            </div>

            <div className="flex flex-col gap-3">
              <input
                type="text"
                value={restoreConfirmText}
                onChange={(e) => setRestoreConfirmText(e.target.value)}
                placeholder="Digite RESTAURAR..."
                className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm font-bold"
                autoFocus
              />

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-100 dark:border-slate-800">
                <Button type="button" variant="outline" onClick={() => setTargetRestore(null)}>
                  Cancelar
                </Button>
                <Button
                  onClick={handleConfirmRestore}
                  disabled={restoreConfirmText !== "RESTAURAR" || isProcessing}
                  className="bg-rose-600 hover:bg-rose-700 text-white font-bold"
                >
                  {isProcessing ? "Validando e Restaurando..." : "Executar Restauração"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
