import React, { useState } from "react";
import { 
  CreditCard, 
  Banknote, 
  QrCode, 
  Plus, 
  Trash2, 
  Check, 
  AlertCircle, 
  X,
  Coins
} from "lucide-react";
import { Button } from "../../design-system/components/Button";
import { Input } from "../../design-system/components/Input";
import { formatCurrency, parseCurrencyToCents, calculateChange } from "../../core/money";
import { CreateSalePaymentData } from "../../services/sales";

interface PosPaymentModalProps {
  totalCents: number;
  onClose: () => void;
  onConfirm: (payments: CreateSalePaymentData[], changeCents: number) => Promise<void>;
  isLoading: boolean;
}

export const PosPaymentModal: React.FC<PosPaymentModalProps> = ({
  totalCents,
  onClose,
  onConfirm,
  isLoading,
}) => {
  const [payments, setPayments] = useState<CreateSalePaymentData[]>([
    { method: "cash", amount_cents: totalCents },
  ]);
  const [currentMethod, setCurrentMethod] = useState<"cash" | "pix" | "debit_card" | "credit_card">("cash");
  const [currentAmountInput, setCurrentAmountInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  const totalPaidCents = payments.reduce((acc, p) => acc + p.amount_cents, 0);
  const remainingCents = Math.max(0, totalCents - totalPaidCents);
  const hasCash = payments.some((p) => p.method === "cash");
  const changeCents = hasCash ? calculateChange(totalCents, totalPaidCents) : 0;

  const handleAddPayment = () => {
    const amount = parseCurrencyToCents(currentAmountInput);
    if (amount <= 0) {
      setError("Informe um valor maior que zero.");
      return;
    }

    setPayments((prev) => [
      ...prev,
      { method: currentMethod, amount_cents: amount },
    ]);
    setCurrentAmountInput("");
    setError(null);
  };

  const handleRemovePayment = (index: number) => {
    setPayments((prev) => prev.filter((_, i) => i !== index));
  };

  const handleFastSinglePayment = (method: "cash" | "pix" | "debit_card" | "credit_card") => {
    setPayments([{ method, amount_cents: totalCents }]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (totalPaidCents < totalCents) {
      setError(`Valor pago insuficiente. Faltam ${formatCurrency(remainingCents)}.`);
      return;
    }

    if (!hasCash && totalPaidCents > totalCents) {
      setError("Pagamentos eletrônicos (Pix ou Cartão) não podem exceder o valor total da venda.");
      return;
    }

    setError(null);
    await onConfirm(payments, changeCents);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 select-none">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-lg w-full p-6">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-4">
          <div>
            <h3 className="font-bold text-lg text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <Coins className="w-5 h-5 text-[var(--primary)]" />
              Pagamento da Venda
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Suporta pagamentos compostos e múltiplos métodos
            </p>
          </div>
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

        {/* Display de Totais */}
        <div className="grid grid-cols-2 gap-3 mb-4">
          <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-lg border border-slate-200 dark:border-slate-700">
            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Total a Pagar</span>
            <div className="text-xl font-extrabold text-slate-800 dark:text-slate-100 mt-0.5">
              {formatCurrency(totalCents)}
            </div>
          </div>

          <div className={`p-3 rounded-lg border ${
            remainingCents > 0
              ? "bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400"
              : "bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400"
          }`}>
            <span className="text-[11px] font-semibold uppercase tracking-wider">
              {remainingCents > 0 ? "Faltando Receber" : "Troco a Devolver"}
            </span>
            <div className="text-xl font-extrabold mt-0.5">
              {remainingCents > 0 ? formatCurrency(remainingCents) : formatCurrency(changeCents)}
            </div>
          </div>
        </div>

        {/* Atalhos de Pagamento Rápido Integral */}
        <div className="mb-4">
          <span className="text-xs font-semibold text-slate-500 block mb-1.5">
            Pagamento Integral (1 Clique):
          </span>
          <div className="grid grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => handleFastSinglePayment("cash")}
              className="py-1.5 px-2 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium flex items-center justify-center gap-1 cursor-pointer"
            >
              <Banknote className="w-3.5 h-3.5" /> Dinheiro
            </button>
            <button
              type="button"
              onClick={() => handleFastSinglePayment("pix")}
              className="py-1.5 px-2 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium flex items-center justify-center gap-1 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" /> Pix
            </button>
            <button
              type="button"
              onClick={() => handleFastSinglePayment("debit_card")}
              className="py-1.5 px-2 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium flex items-center justify-center gap-1 cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5" /> Débito
            </button>
            <button
              type="button"
              onClick={() => handleFastSinglePayment("credit_card")}
              className="py-1.5 px-2 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium flex items-center justify-center gap-1 cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5" /> Crédito
            </button>
          </div>
        </div>

        {/* Adicionar Parcela de Pagamento */}
        {remainingCents > 0 && (
          <div className="p-3 bg-slate-50 dark:bg-slate-800/40 rounded-lg border border-slate-200 dark:border-slate-700 mb-4 flex flex-col gap-2">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
              Adicionar Outra Forma de Pagamento
            </span>
            <div className="flex gap-2">
              <select
                value={currentMethod}
                onChange={(e) => setCurrentMethod(e.target.value as any)}
                className="h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
              >
                <option value="cash">Dinheiro</option>
                <option value="pix">Pix</option>
                <option value="debit_card">Cartão Débito</option>
                <option value="credit_card">Cartão Crédito</option>
              </select>

              <Input
                value={currentAmountInput}
                onChange={(e) => setCurrentAmountInput(e.target.value)}
                placeholder={`Ex: ${formatCurrency(remainingCents)}`}
                className="h-9 text-xs"
              />

              <Button size="sm" type="button" onClick={handleAddPayment} className="gap-1 shrink-0">
                <Plus className="w-3.5 h-3.5" /> Adicionar
              </Button>
            </div>
          </div>
        )}

        {/* Lista de Pagamentos Lançados */}
        <div className="mb-4">
          <span className="text-xs font-semibold text-slate-500 block mb-2">
            Pagamentos Registrados nesta Venda:
          </span>
          <div className="space-y-1.5 max-h-36 overflow-y-auto">
            {payments.map((p, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between p-2 rounded border border-slate-200 dark:border-slate-800 text-xs bg-white dark:bg-slate-800/60"
              >
                <div className="flex items-center gap-2">
                  {p.method === "cash" && <Banknote className="w-4 h-4 text-emerald-600" />}
                  {p.method === "pix" && <QrCode className="w-4 h-4 text-emerald-600" />}
                  {(p.method === "debit_card" || p.method === "credit_card") && <CreditCard className="w-4 h-4 text-sky-600" />}
                  <span className="font-semibold uppercase text-slate-700 dark:text-slate-300">
                    {p.method.replace("_", " ")}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <span className="font-bold text-slate-800 dark:text-slate-100">
                    {formatCurrency(p.amount_cents)}
                  </span>
                  {payments.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemovePayment(idx)}
                      className="text-red-500 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            size="lg"
            onClick={handleSubmit}
            isLoading={isLoading}
            disabled={totalPaidCents < totalCents}
            className="gap-2 font-bold shadow-md"
          >
            <Check className="w-4 h-4" /> Finalizar e Imprimir (F4)
          </Button>
        </div>
      </div>
    </div>
  );
};
