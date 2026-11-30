import React, { useState } from "react";
import { Percent, ShieldAlert, Check, X } from "lucide-react";
import { Button } from "../../design-system/components/Button";
import { Input } from "../../design-system/components/Input";
import { formatCurrency, calculateDiscount } from "../../core/money";
import { useAuth } from "../../auth/AuthContext";
import { verifyPinIpc } from "../../services/auth";

interface PosDiscountModalProps {
  subtotalCents: number;
  currentDiscountCents: number;
  onClose: () => void;
  onApply: (discountCents: number) => void;
}

export const PosDiscountModal: React.FC<PosDiscountModalProps> = ({
  subtotalCents,
  currentDiscountCents,
  onClose,
  onApply,
}) => {
  const { hasPermission } = useAuth();
  const canApplyDirect = hasPermission("pos.apply_discount");

  const [isPercentage, setIsPercentage] = useState(true);
  const [discountValue, setDiscountValue] = useState(
    currentDiscountCents > 0 ? (currentDiscountCents / 100).toString() : "5"
  );
  const [managerPin, setManagerPin] = useState("");
  const needsPin = !canApplyDirect;
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const parsedVal = parseFloat(discountValue) || 0;
  const computedDiscountCents = calculateDiscount(
    subtotalCents,
    isPercentage ? parsedVal : parsedVal * 100,
    isPercentage
  );

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (computedDiscountCents <= 0) {
      onApply(0);
      onClose();
      return;
    }

    if (needsPin) {
      if (!managerPin) {
        setError("PIN de gerente é obrigatório para autorizar este desconto.");
        return;
      }

      setIsLoading(true);
      try {
        await verifyPinIpc({
          pin_code: managerPin,
          required_permission: "pos.apply_discount",
        });
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "PIN de autorização inválido");
        setIsLoading(false);
        return;
      }
      setIsLoading(false);
    }

    onApply(computedDiscountCents);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 select-none">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-sm w-full p-6">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-4">
          <h3 className="font-bold text-lg text-slate-800 dark:text-slate-100 flex items-center gap-2">
            <Percent className="w-5 h-5 text-amber-500" />
            Aplicar Desconto (F7)
          </h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded bg-red-500/10 border border-red-500/20 text-red-500 text-xs flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleApply} className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setIsPercentage(true)}
              className={`py-2 px-3 rounded text-xs font-bold border cursor-pointer ${
                isPercentage
                  ? "border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)]"
                  : "border-slate-200 dark:border-slate-700 text-slate-500"
              }`}
            >
              Percentual (%)
            </button>
            <button
              type="button"
              onClick={() => setIsPercentage(false)}
              className={`py-2 px-3 rounded text-xs font-bold border cursor-pointer ${
                !isPercentage
                  ? "border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)]"
                  : "border-slate-200 dark:border-slate-700 text-slate-500"
              }`}
            >
              Valor Fixo (R$)
            </button>
          </div>

          <Input
            label={isPercentage ? "Desconto Percentual (%)" : "Valor do Desconto (R$)"}
            type="number"
            step="any"
            value={discountValue}
            onChange={(e) => setDiscountValue(e.target.value)}
            placeholder={isPercentage ? "Ex: 10" : "Ex: 15,00"}
            required
            autoFocus
          />

          <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-lg border border-slate-200 dark:border-slate-700 text-xs flex justify-between items-center">
            <span className="text-slate-500">Desconto Calculado:</span>
            <span className="font-extrabold text-amber-600 text-sm">
              - {formatCurrency(computedDiscountCents)}
            </span>
          </div>

          {needsPin && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <span className="text-xs font-bold text-amber-600 block mb-1.5 flex items-center gap-1">
                <ShieldAlert className="w-3.5 h-3.5" /> Requer Liberação por PIN de Gerente:
              </span>
              <Input
                type="password"
                maxLength={6}
                value={managerPin}
                onChange={(e) => setManagerPin(e.target.value)}
                placeholder="PIN de autorização..."
                required
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" isLoading={isLoading} className="gap-1 font-bold">
              <Check className="w-4 h-4" /> Aplicar Desconto
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
