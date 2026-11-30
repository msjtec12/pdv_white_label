import React, { useState } from "react";
import { 
  DollarSign, 
  ArrowUpRight, 
  ArrowDownRight, 
  Lock, 
  Check, 
  AlertCircle,
  X
} from "lucide-react";
import { Button } from "../../design-system/components/Button";
import { Input } from "../../design-system/components/Input";
import { formatCurrency, parseCurrencyToCents } from "../../core/money";
import { 
  PosSessionDetail, 
  openPosSessionIpc, 
  recordCashMovementIpc, 
  closePosSessionIpc,
  ClosedSessionReport
} from "../../services/pos_session";
import { useAuth } from "../../auth/AuthContext";

interface PosSessionModalProps {
  mode: "open" | "movement" | "close";
  currentSession: PosSessionDetail | null;
  onClose: () => void;
  onSuccess: () => void;
}

export const PosSessionModal: React.FC<PosSessionModalProps> = ({
  mode,
  currentSession,
  onClose,
  onSuccess,
}) => {
  const { currentUser } = useAuth();

  // Estados de abertura
  const [initialCashInput, setInitialCashInput] = useState("100,00");
  const [notes, setNotes] = useState("");

  // Estados de movimentação
  const [movementType, setMovementType] = useState<"supply" | "bleed">("supply");
  const [amountInput, setAmountInput] = useState("50,00");
  const [reason, setReason] = useState("");

  // Estados de fechamento
  const [countedCashInput, setCountedCashInput] = useState("");
  const [closeReport, setCloseReport] = useState<ClosedSessionReport | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    setIsLoading(true);
    setError(null);

    try {
      await openPosSessionIpc({
        terminal_id: "Terminal 01",
        user_id: currentUser.id,
        initial_cash_cents: parseCurrencyToCents(initialCashInput),
        notes: notes || undefined,
      });
      onSuccess();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao abrir caixa");
    } finally {
      setIsLoading(false);
    }
  };

  const handleRecordMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSession || !currentUser) return;
    setIsLoading(true);
    setError(null);

    try {
      await recordCashMovementIpc({
        session_id: currentSession.id,
        user_id: currentUser.id,
        movement_type: movementType,
        amount_cents: parseCurrencyToCents(amountInput),
        reason: reason || (movementType === "supply" ? "Suprimento de troco" : "Sangria de caixa"),
      });
      onSuccess();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao registrar movimentação");
    } finally {
      setIsLoading(false);
    }
  };

  const handleCloseSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSession || !currentUser) return;
    setIsLoading(true);
    setError(null);

    try {
      const report = await closePosSessionIpc({
        session_id: currentSession.id,
        user_id: currentUser.id,
        final_cash_counted_cents: parseCurrencyToCents(countedCashInput),
        notes: notes || undefined,
      });
      setCloseReport(report);
      onSuccess();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao fechar caixa");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 select-none">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-md w-full p-6">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-4">
          <h3 className="font-bold text-lg text-slate-800 dark:text-slate-100 flex items-center gap-2">
            {mode === "open" && <DollarSign className="w-5 h-5 text-emerald-600" />}
            {mode === "movement" && (movementType === "supply" ? <ArrowUpRight className="w-5 h-5 text-emerald-600" /> : <ArrowDownRight className="w-5 h-5 text-rose-600" />)}
            {mode === "close" && <Lock className="w-5 h-5 text-amber-500" />}

            {mode === "open" && "Abertura de Caixa (Turno)"}
            {mode === "movement" && "Movimentação de Caixa"}
            {mode === "close" && "Fechamento de Caixa"}
          </h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded bg-red-500/10 border border-red-500/20 text-red-500 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* MODO 1: ABERTURA DE CAIXA */}
        {mode === "open" && (
          <form onSubmit={handleOpenSession} className="flex flex-col gap-4">
            <div className="text-xs text-slate-500">
              Informe o valor de fundo de troco disponível na gaveta para iniciar as operações do terminal.
            </div>

            <Input
              label="Fundo de Troco Inicial (R$) *"
              value={initialCashInput}
              onChange={(e) => setInitialCashInput(e.target.value)}
              placeholder="0,00"
              required
              autoFocus
            />

            <Input
              label="Observações de Abertura"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex: Turno da manhã, troco conferido"
            />

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancelar
              </Button>
              <Button type="submit" isLoading={isLoading} className="gap-1.5 font-bold">
                <Check className="w-4 h-4" /> Abrir Caixa
              </Button>
            </div>
          </form>
        )}

        {/* MODO 2: SUPRIMENTO OU SANGRIA */}
        {mode === "movement" && (
          <form onSubmit={handleRecordMovement} className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMovementType("supply")}
                className={`py-2 px-3 rounded text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer ${
                  movementType === "supply"
                    ? "bg-emerald-500/10 text-emerald-600 border-emerald-500"
                    : "border-slate-200 dark:border-slate-700 text-slate-500"
                }`}
              >
                <ArrowUpRight className="w-4 h-4" /> Suprimento (Entrada)
              </button>
              <button
                type="button"
                onClick={() => setMovementType("bleed")}
                className={`py-2 px-3 rounded text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer ${
                  movementType === "bleed"
                    ? "bg-rose-500/10 text-rose-600 border-rose-500"
                    : "border-slate-200 dark:border-slate-700 text-slate-500"
                }`}
              >
                <ArrowDownRight className="w-4 h-4" /> Sangria (Retirada)
              </button>
            </div>

            <Input
              label="Valor da Movimentação (R$) *"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="0,00"
              required
              autoFocus
            />

            <Input
              label="Motivo / Justificativa *"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={movementType === "supply" ? "Ex: Adição de moedas para troco" : "Ex: Retirada para cofre / pagamento avulso"}
              required
            />

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancelar
              </Button>
              <Button type="submit" isLoading={isLoading} className="font-bold">
                Confirmar {movementType === "supply" ? "Suprimento" : "Sangria"}
              </Button>
            </div>
          </form>
        )}

        {/* MODO 3: FECHAMENTO DE CAIXA E RELATÓRIO CEGO */}
        {mode === "close" && !closeReport && (
          <form onSubmit={handleCloseSession} className="flex flex-col gap-4">
            <div className="text-xs text-slate-500">
              Conferência cega: conte todo o dinheiro físico presente na gaveta e digite o valor abaixo para encerramento do caixa.
            </div>

            <div className="p-3 rounded bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs flex justify-between items-center">
              <span>Sessão Aberta em:</span>
              <span className="font-semibold">{currentSession?.opened_at ? new Date(currentSession.opened_at).toLocaleTimeString("pt-BR") : "—"}</span>
            </div>

            <Input
              label="Dinheiro Físico Contado na Gaveta (R$) *"
              value={countedCashInput}
              onChange={(e) => setCountedCashInput(e.target.value)}
              placeholder="0,00"
              required
              autoFocus
            />

            <Input
              label="Observações de Fechamento"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex: Turno finalizado, gaveta conferida"
            />

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancelar
              </Button>
              <Button type="submit" variant="danger" isLoading={isLoading} className="font-bold">
                Fechar Caixa (Turno)
              </Button>
            </div>
          </form>
        )}

        {/* EXIBIÇÃO DO RELATÓRIO DE FECHAMENTO */}
        {mode === "close" && closeReport && (
          <div className="flex flex-col gap-4">
            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 rounded-lg text-xs font-semibold flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Caixa encerrado com sucesso no SQLite!</span>
            </div>

            <div className="space-y-2 text-xs border border-slate-200 dark:border-slate-800 rounded-lg p-3 bg-slate-50/50 dark:bg-slate-850">
              <div className="flex justify-between">
                <span className="text-slate-500">Fundo de Troco Inicial:</span>
                <span className="font-semibold">{formatCurrency(closeReport.initial_cash_cents)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Vendas em Dinheiro Líquido:</span>
                <span className="font-semibold">{formatCurrency(closeReport.total_cash_sales_cents)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Vendas em Pix:</span>
                <span className="font-semibold text-emerald-600">{formatCurrency(closeReport.total_pix_sales_cents)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Vendas em Cartão:</span>
                <span className="font-semibold text-sky-600">{formatCurrency(closeReport.total_card_sales_cents)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Total Suprimentos (+):</span>
                <span>{formatCurrency(closeReport.total_supplies_cents)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Total Sangrias (-):</span>
                <span>{formatCurrency(closeReport.total_bleeds_cents)}</span>
              </div>
              <div className="border-t pt-2 flex justify-between font-bold text-sm">
                <span>Saldo Esperado em Caixa:</span>
                <span>{formatCurrency(closeReport.calculated_cash_cents)}</span>
              </div>
              <div className="flex justify-between font-bold text-sm">
                <span>Valor Contado pelo Operador:</span>
                <span>{formatCurrency(closeReport.counted_cash_cents)}</span>
              </div>
              <div className="border-t pt-2 flex justify-between font-extrabold text-sm">
                <span>Diferença de Caixa:</span>
                <span className={closeReport.difference_cents === 0 ? "text-slate-500" : closeReport.difference_cents > 0 ? "text-emerald-600" : "text-rose-600"}>
                  {closeReport.difference_cents === 0 ? "R$ 0,00 (Exato)" : closeReport.difference_cents > 0 ? `+ ${formatCurrency(closeReport.difference_cents)} (Sobra)` : `- ${formatCurrency(Math.abs(closeReport.difference_cents))} (Falta)`}
                </span>
              </div>
            </div>

            <Button onClick={onClose} size="lg" className="w-full font-bold">
              Concluir e Voltar
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};
