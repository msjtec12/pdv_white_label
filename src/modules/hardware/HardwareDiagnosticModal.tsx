import React, { useState, useEffect } from "react";
import { 
  Printer, 
  Settings2, 
  Sparkles, 
  Check, 
  AlertCircle, 
  X,
  CreditCard
} from "lucide-react";
import { Button } from "../../design-system/components/Button";
import { Badge } from "../../design-system/components/Badge";
import { 
  PrinterInfo, 
  HardwareConfig, 
  loadHardwareConfig, 
  saveHardwareConfig, 
  listPrintersIpc, 
  testPrinterIpc, 
  triggerDrawerIpc 
} from "../../services/hardware";

interface HardwareDiagnosticModalProps {
  onClose: () => void;
}

export const HardwareDiagnosticModal: React.FC<HardwareDiagnosticModalProps> = ({ onClose }) => {
  const [printers, setPrinters] = useState<PrinterInfo[]>([]);
  const [config, setConfig] = useState<HardwareConfig>(loadHardwareConfig());
  const [isLoading, setIsLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listPrintersIpc().then(setPrinters).catch(console.error);
  }, []);

  const handleSaveConfig = () => {
    saveHardwareConfig(config);
    setFeedback("Configurações de hardware salvas com sucesso!");
    setTimeout(() => setFeedback(null), 3000);
  };

  const handleTestPrint = async () => {
    setIsLoading(true);
    setError(null);
    try {
      await testPrinterIpc(config.selectedPrinter, config.paperWidthMm);
      setFeedback(`Comprovante de teste ESC/POS enviado para '${config.selectedPrinter}' (${config.paperWidthMm}mm) sem abrir navegador!`);
      setTimeout(() => setFeedback(null), 4000);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao enviar teste de impressão");
    } finally {
      setIsLoading(false);
    }
  };

  const handleTestDrawer = async () => {
    setIsLoading(true);
    setError(null);
    try {
      await triggerDrawerIpc(config.selectedPrinter);
      setFeedback("Pulso elétrico de abertura de gaveta (RJ11/ESC p) emitido com sucesso!");
      setTimeout(() => setFeedback(null), 4000);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao acionar gaveta");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 select-none">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-lg w-full p-6">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-4">
          <h3 className="font-bold text-lg text-slate-800 dark:text-slate-100 flex items-center gap-2">
            <Printer className="w-5 h-5 text-[var(--primary)]" />
            Diagnóstico de Hardware & Impressão ESC/POS
          </h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {feedback && (
          <div className="mb-4 p-3 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{feedback}</span>
          </div>
        )}

        {error && (
          <div className="mb-4 p-3 rounded bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-col gap-4 text-sm">
          {/* Seleção de Impressora */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Impressora Selecionada
            </label>
            <select
              value={config.selectedPrinter}
              onChange={(e) => setConfig({ ...config, selectedPrinter: e.target.value })}
              className="h-10 px-3 rounded-[var(--radius)] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            >
              {printers.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name} ({p.printer_type.toUpperCase()})
                </option>
              ))}
            </select>
          </div>

          {/* Largura da Bobina */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Largura da Bobina Térmica
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setConfig({ ...config, paperWidthMm: 80 })}
                className={`py-2 px-3 rounded text-xs font-semibold border flex items-center justify-between cursor-pointer ${
                  config.paperWidthMm === 80
                    ? "border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)] font-bold shadow-xs"
                    : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
                }`}
              >
                <span>80 mm (Padrão 48 colunas)</span>
                {config.paperWidthMm === 80 && <Check className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => setConfig({ ...config, paperWidthMm: 58 })}
                className={`py-2 px-3 rounded text-xs font-semibold border flex items-center justify-between cursor-pointer ${
                  config.paperWidthMm === 58
                    ? "border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)] font-bold shadow-xs"
                    : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
                }`}
              >
                <span>58 mm (Mini 32 colunas)</span>
                {config.paperWidthMm === 58 && <Check className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Opções de Automação */}
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={config.autoCut}
                onChange={(e) => setConfig({ ...config, autoCut: e.target.checked })}
                className="w-4 h-4 rounded text-[var(--primary)]"
              />
              <span>Emitir comando de corte de papel (Guilhotina GS V 0)</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={config.autoOpenDrawerOnCash}
                onChange={(e) => setConfig({ ...config, autoOpenDrawerOnCash: e.target.checked })}
                className="w-4 h-4 rounded text-[var(--primary)]"
              />
              <span>Acionar abertura de gaveta em vendas com pagamento em dinheiro</span>
            </label>
          </div>

          {/* Ações de Teste de Diagnóstico */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-2">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Diagnóstico Direto (Nativo Rust)
            </span>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={handleTestPrint}
                isLoading={isLoading}
                className="gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" /> Testar Impressão
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={handleTestDrawer}
                isLoading={isLoading}
                className="gap-1.5"
              >
                <CreditCard className="w-3.5 h-3.5" /> Testar Gaveta
              </Button>
            </div>
          </div>
        </div>

        <div className="flex justify-between items-center pt-4 mt-4 border-t border-slate-100 dark:border-slate-800">
          <Badge variant="neutral">Impressão Sem Pop-up</Badge>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>
              Fechar
            </Button>
            <Button onClick={handleSaveConfig} className="gap-1 font-bold">
              <Settings2 className="w-4 h-4" /> Salvar Preferências
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
