import React, { useState, useEffect } from "react";
import { Clock, Play, X, AlertCircle } from "lucide-react";
import { Button } from "../../design-system/components/Button";
import { formatCurrency } from "../../core/money";
import { 
  SuspendedSaleRecord, 
  listSuspendedSalesIpc, 
  resumeSuspendedSaleIpc 
} from "../../services/sales";

interface PosSuspendedModalProps {
  sessionId: string;
  onClose: () => void;
  onResume: (sale: SuspendedSaleRecord) => void;
}

export const PosSuspendedModal: React.FC<PosSuspendedModalProps> = ({
  sessionId,
  onClose,
  onResume,
}) => {
  const [sales, setSales] = useState<SuspendedSaleRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSuspended = async () => {
    setIsLoading(true);
    try {
      const data = await listSuspendedSalesIpc(sessionId);
      setSales(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao carregar vendas suspensas");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadSuspended();
  }, [sessionId]);

  const handleResume = async (saleId: string) => {
    try {
      const sale = await resumeSuspendedSaleIpc(saleId);
      onResume(sale);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao retomar venda suspensa");
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 select-none">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-lg w-full p-6">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-4">
          <h3 className="font-bold text-lg text-slate-800 dark:text-slate-100 flex items-center gap-2">
            <Clock className="w-5 h-5 text-amber-500" />
            Vendas Suspensas / Em Espera (F3)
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

        {isLoading ? (
          <div className="py-8 text-center text-xs text-slate-400">Carregando vendas suspensas...</div>
        ) : sales.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            Nenhuma venda suspensa no momento. Você pode suspender o atendimento atual a qualquer momento pressionando F3.
          </div>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto mb-4">
            {sales.map((s) => (
              <div
                key={s.id}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 flex items-center justify-between"
              >
                <div>
                  <div className="font-bold text-sm text-slate-800 dark:text-slate-100">
                    Venda #{s.sale_number} — {s.customer_name || "Cliente sem identificação"}
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {s.items_count} itens • {new Date(s.created_at).toLocaleTimeString("pt-BR")}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <span className="font-extrabold text-slate-800 dark:text-slate-100 text-sm">
                    {formatCurrency(s.total_cents)}
                  </span>
                  <Button size="sm" onClick={() => handleResume(s.id)} className="gap-1 font-bold">
                    <Play className="w-3.5 h-3.5" /> Retomar
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="flex justify-end pt-3 border-t border-slate-100 dark:border-slate-800">
          <Button variant="outline" onClick={onClose}>
            Fechar
          </Button>
        </div>
      </div>
    </div>
  );
};
