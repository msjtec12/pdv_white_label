import React, { useState, useEffect, useRef } from "react";
import { 
  Barcode, 
  Search, 
  Trash2, 
  Printer, 
  Plus, 
  Minus,
  DollarSign, 
  Clock, 
  Percent, 
  RotateCcw, 
  AlertCircle, 
  Check, 
  CreditCard,
  History,
  ShieldAlert,
  ArrowUpRight,
  Lock
} from "lucide-react";
import { Button } from "../../design-system/components/Button";
import { Input } from "../../design-system/components/Input";
import { Badge } from "../../design-system/components/Badge";
import { formatCurrency } from "../../core/money";
import { useAuth } from "../../auth/AuthContext";
import { 
  PosSessionDetail, 
  getCurrentPosSessionIpc 
} from "../../services/pos_session";
import { 
  CreateSaleItemData, 
  CreateSalePaymentData, 
  SaleDetail, 
  createSaleIpc, 
  cancelSaleIpc, 
  suspendSaleIpc, 
  listRecentSalesIpc,
  SuspendedSaleRecord
} from "../../services/sales";
import { 
  ProductDetail, 
  listProductsIpc 
} from "../../services/products";
import { 
  loadHardwareConfig, 
  printSaleReceiptIpc, 
  triggerDrawerIpc 
} from "../../services/hardware";
import { verifyPinIpc } from "../../services/auth";
import { PosSessionModal } from "./PosSessionModal";
import { PosPaymentModal } from "./PosPaymentModal";
import { PosDiscountModal } from "./PosDiscountModal";
import { PosSuspendedModal } from "./PosSuspendedModal";
import { HardwareDiagnosticModal } from "../hardware/HardwareDiagnosticModal";

export const PosModule: React.FC = () => {
  const { currentUser } = useAuth();

  // Sessão de Caixa
  const [session, setSession] = useState<PosSessionDetail | null>(null);
  const [sessionModalMode, setSessionModalMode] = useState<"open" | "movement" | "close" | null>(null);

  // Produtos & Busca
  const [catalog, setCatalog] = useState<ProductDetail[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Carrinho e Venda Ativa
  const [cart, setCart] = useState<CreateSaleItemData[]>([]);
  const [discountCents, setDiscountCents] = useState(0);
  const [selectedItemIndex, setSelectedItemIndex] = useState<number | null>(null);

  // Modais de Operação
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showDiscountModal, setShowDiscountModal] = useState(false);
  const [showSuspendedModal, setShowSuspendedModal] = useState(false);
  const [showHardwareModal, setShowHardwareModal] = useState(false);
  const [showCancelPrompt, setShowCancelPrompt] = useState<{ type: "cart" | "sale"; saleId?: string } | null>(null);
  const [managerPin, setManagerPin] = useState("");
  const [cancelReason, setCancelReason] = useState("");

  // Histórico de Vendas Recentes & Concluída
  const [recentSales, setRecentSales] = useState<SaleDetail[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSessionAndData = async () => {
    try {
      const [currSession, prods, recents] = await Promise.all([
        getCurrentPosSessionIpc("Terminal 01"),
        listProductsIpc(),
        listRecentSalesIpc(10),
      ]);
      setSession(currSession);
      setCatalog(prods);
      setRecentSales(recents);
    } catch (err) {
      console.error("Erro ao carregar dados do PDV:", err);
    }
  };

  useEffect(() => {
    loadSessionAndData();
  }, []);

  // Atalhos de teclado globais (F2, F3, F4, F7, F8, F9, F10)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Evitar interceptação se modal estiver aberto
      if (e.key === "F2") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "F3") {
        e.preventDefault();
        setShowSuspendedModal(true);
      } else if (e.key === "F4") {
        e.preventDefault();
        if (cart.length > 0 && session) {
          setShowPaymentModal(true);
        }
      } else if (e.key === "F7") {
        e.preventDefault();
        if (cart.length > 0) {
          setShowDiscountModal(true);
        }
      } else if (e.key === "F8") {
        e.preventDefault();
        if (cart.length > 0) {
          handleRequestCancelCart();
        }
      } else if (e.key === "F9") {
        e.preventDefault();
        handleTriggerDrawer();
      } else if (e.key === "F10") {
        e.preventDefault();
        if (session) {
          setSessionModalMode("movement");
        }
      } else if (e.key === "Escape") {
        setSearchTerm("");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [cart, session]);

  // Cálculos de Totais em Centavos Inteiros
  const subtotalCents = cart.reduce((acc, item) => acc + item.total_cents, 0);
  const totalCents = Math.max(0, subtotalCents - discountCents);

  // Inserção rápida por código de barras ou busca
  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchTerm.trim()) return;

    const term = searchTerm.trim().toLowerCase();
    const product = catalog.find(
      (p) =>
        (p.barcode && p.barcode.toLowerCase() === term) ||
        (p.sku && p.sku.toLowerCase() === term) ||
        p.name.toLowerCase().includes(term)
    );

    if (product) {
      handleAddItem(product);
      setSearchTerm("");
    } else {
      setError(`Produto não encontrado para: "${searchTerm}"`);
      setTimeout(() => setError(null), 3000);
    }
  };

  const handleAddItem = (product: ProductDetail) => {
    setCart((prev) => {
      const existingIdx = prev.findIndex((i) => i.product_id === product.id && !i.variant_id);
      if (existingIdx !== -1) {
        return prev.map((item, idx) =>
          idx === existingIdx
            ? {
                ...item,
                quantity: item.quantity + 1,
                total_cents: (item.quantity + 1) * item.unit_price_cents - item.discount_cents,
              }
            : item
        );
      }

      return [
        ...prev,
        {
          product_id: product.id,
          product_name: product.name,
          unit_price_cents: product.sale_price_cents,
          cost_price_cents: product.cost_price_cents,
          quantity: 1,
          discount_cents: 0,
          total_cents: product.sale_price_cents,
        },
      ];
    });

    setSelectedItemIndex(cart.length);
    searchInputRef.current?.focus();
  };

  const handleUpdateQuantity = (index: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((item, idx) => {
          if (idx !== index) return item;
          const newQty = item.quantity + delta;
          if (newQty <= 0) return null;
          return {
            ...item,
            quantity: newQty,
            total_cents: newQty * item.unit_price_cents - item.discount_cents,
          };
        })
        .filter(Boolean) as CreateSaleItemData[]
    );
  };

  const handleRemoveItem = (index: number) => {
    setCart((prev) => prev.filter((_, idx) => idx !== index));
    setSelectedItemIndex(null);
  };

  const handleRequestCancelCart = () => {
    setShowCancelPrompt({ type: "cart" });
    setManagerPin("");
    setCancelReason("Cancelamento de venda pelo operador");
  };

  const handleRequestCancelSale = (saleId: string) => {
    setShowCancelPrompt({ type: "sale", saleId });
    setManagerPin("");
    setCancelReason("Cancelamento de venda autorizado");
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;

    // Se o usuário não for admin, verificar PIN gerencial
    if (currentUser.role !== "admin") {
      try {
        await verifyPinIpc({
          pin_code: managerPin,
          required_permission: "pos.cancel_sale",
        });
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "PIN de autorização inválido");
        return;
      }
    }

    if (showCancelPrompt?.type === "cart") {
      setCart([]);
      setDiscountCents(0);
      setFeedback("Venda cancelada e carrinho limpo com sucesso!");
    } else if (showCancelPrompt?.type === "sale" && showCancelPrompt.saleId) {
      try {
        await cancelSaleIpc({
          sale_id: showCancelPrompt.saleId,
          canceled_by_user_id: currentUser.id,
          cancel_reason: cancelReason || "Cancelamento autorizado",
        });
        setFeedback("Venda cancelada no SQLite e estoque estornado!");
        await loadSessionAndData();
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Erro ao cancelar venda");
      }
    }

    setShowCancelPrompt(null);
    setTimeout(() => setFeedback(null), 3500);
  };

  const handleSuspendCurrentSale = async () => {
    if (cart.length === 0 || !session || !currentUser) return;
    try {
      await suspendSaleIpc({
        session_id: session.id,
        cashier_id: currentUser.id,
        customer_name: "Cliente em Espera",
        items: cart,
        discount_cents: discountCents,
      });

      setCart([]);
      setDiscountCents(0);
      setFeedback("Venda colocada em espera (suspensa). Terminal liberado!");
      setTimeout(() => setFeedback(null), 3000);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao suspender venda");
    }
  };

  const handleResumeSuspendedSale = (resumed: SuspendedSaleRecord) => {
    setCart(resumed.items);
    setDiscountCents(resumed.discount_cents);
    setFeedback(`Venda #${resumed.sale_number} retomada para conclusão.`);
    setTimeout(() => setFeedback(null), 3000);
  };

  const handleFinalizeSale = async (
    payments: CreateSalePaymentData[],
    _changeCents: number
  ) => {
    if (!session || !currentUser) return;
    setIsProcessing(true);
    setError(null);

    try {
      const sale = await createSaleIpc({
        session_id: session.id,
        cashier_id: currentUser.id,
        discount_cents: discountCents,
        items: cart,
        payments,
      });

      // Disparar impressão ESC/POS direta via Rust (sem abrir navegador)
      const hwConfig = loadHardwareConfig();
      await printSaleReceiptIpc({
        sale_id: sale.id,
        printer_name: hwConfig.selectedPrinter,
        width_mm: hwConfig.paperWidthMm,
        open_drawer: hwConfig.autoOpenDrawerOnCash && payments.some((p) => p.method === "cash"),
      });

      setCart([]);
      setDiscountCents(0);
      setShowPaymentModal(false);
      setFeedback(`Venda #${sale.sale_number} concluída com sucesso! Recibo gerado.`);
      await loadSessionAndData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Falha na transação atômica da venda");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleTriggerDrawer = async () => {
    const hwConfig = loadHardwareConfig();
    try {
      await triggerDrawerIpc(hwConfig.selectedPrinter);
      setFeedback("Pulso elétrico de gaveta acionado (F9)!");
      setTimeout(() => setFeedback(null), 2500);
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="h-[calc(100vh-3.5rem)] flex flex-col select-none overflow-hidden">
      {/* Barra de Status do Caixa & Ações de Turno */}
      <div className="h-12 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 flex items-center justify-between text-xs">
        <div className="flex items-center gap-3">
          {session ? (
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
              <span className="font-bold text-slate-800 dark:text-slate-100">
                Caixa Aberto ({session.terminal_id})
              </span>
              <span className="text-slate-400">•</span>
              <span className="text-slate-500">
                Saldo Calculado: <strong className="text-emerald-600">{formatCurrency(session.current_cash_calculated_cents)}</strong>
              </span>
              <span className="text-slate-400">•</span>
              <span className="text-slate-500">
                Vendas: <strong>{session.sales_count}</strong> ({formatCurrency(session.total_sales_cents)})
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-rose-500 font-bold">
              <Lock className="w-4 h-4" />
              <span>Caixa Fechado — É necessário abrir o turno para registrar vendas</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {session ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSessionModalMode("movement")}
                className="gap-1 text-[11px]"
              >
                <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600" /> Suprimento / Sangria (F10)
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSessionModalMode("close")}
                className="gap-1 text-[11px] text-rose-600 border-rose-200 dark:border-rose-900"
              >
                <Lock className="w-3.5 h-3.5" /> Fechar Caixa
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              onClick={() => setSessionModalMode("open")}
              className="gap-1.5 font-bold"
            >
              <DollarSign className="w-4 h-4" /> Abrir Caixa para Vender
            </Button>
          )}

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowHardwareModal(true)}
            className="gap-1 text-[11px] text-slate-600 dark:text-slate-400"
          >
            <Printer className="w-3.5 h-3.5" /> Hardware & ESC/POS
          </Button>
        </div>
      </div>

      {feedback && (
        <div className="bg-emerald-500 text-white text-xs px-6 py-2 flex items-center justify-between font-medium">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4" />
            <span>{feedback}</span>
          </div>
          <button onClick={() => setFeedback(null)} className="cursor-pointer">✕</button>
        </div>
      )}

      {error && (
        <div className="bg-rose-500 text-white text-xs px-6 py-2 flex items-center justify-between font-medium">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4" />
            <span>{error}</span>
          </div>
          <button onClick={() => setError(null)} className="cursor-pointer">✕</button>
        </div>
      )}

      {/* Grid Principal do PDV */}
      <div className="flex-1 grid grid-cols-12 gap-0 overflow-hidden">
        {/* Coluna Esquerda: Itens da Venda e Leitura de Código de Barras */}
        <div className="col-span-8 p-6 flex flex-col justify-between border-r border-slate-200 dark:border-slate-800 overflow-y-auto">
          <div className="flex flex-col gap-4">
            {/* Campo de Leitor de Código de Barras e Pesquisa Rápida */}
            <form onSubmit={handleBarcodeSubmit} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
                <Input
                  ref={searchInputRef}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Escaneie o código de barras ou digite o nome/SKU (F2)..."
                  className="pl-9 h-11 text-base font-medium"
                  disabled={!session}
                  autoFocus
                />
              </div>
              <Button
                type="submit"
                variant="secondary"
                disabled={!session}
                className="gap-1.5 shrink-0 px-4"
              >
                <Barcode className="w-4 h-4" /> Lançar Item
              </Button>
            </form>

            {/* Barra de Teclas de Atalho Rápido */}
            <div className="flex items-center gap-2 text-[11px] text-slate-500 flex-wrap">
              <span className="font-semibold text-slate-400">Atalhos:</span>
              <kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700">F2: Buscar</kbd>
              <kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700">F3: Vendas Suspensas</kbd>
              <kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700">F4: Pagamento</kbd>
              <kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700">F7: Desconto</kbd>
              <kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700">F8: Cancelar</kbd>
              <kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700">F9: Gaveta</kbd>
            </div>

            {/* Tabela de Itens Lançados */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-[var(--radius)] overflow-hidden">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-500 uppercase border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4 w-12 text-center">#</th>
                    <th className="py-2.5 px-4">Item / Descrição</th>
                    <th className="py-2.5 px-3 text-center w-28">Quantidade</th>
                    <th className="py-2.5 px-4">Preço Unit.</th>
                    <th className="py-2.5 px-4 text-right">Total</th>
                    <th className="py-2.5 px-3 text-center w-12"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {cart.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-14 text-center text-slate-400 text-sm">
                        {session ? (
                          <div className="flex flex-col items-center gap-2">
                            <Barcode className="w-8 h-8 text-slate-300" />
                            <span>Aguardando leitura de itens. Escaneie um código de barras ou use F2.</span>
                          </div>
                        ) : (
                          <span>Abra o caixa acima para iniciar a venda.</span>
                        )}
                      </td>
                    </tr>
                  ) : (
                    cart.map((item, idx) => (
                      <tr
                        key={idx}
                        onClick={() => setSelectedItemIndex(idx)}
                        className={`hover:bg-slate-50/50 dark:hover:bg-slate-800/30 cursor-pointer ${
                          selectedItemIndex === idx ? "bg-[var(--primary)]/5" : ""
                        }`}
                      >
                        <td className="py-3 px-4 text-center font-mono text-xs text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-800 dark:text-slate-100">
                            {item.product_name}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleUpdateQuantity(idx, -1);
                              }}
                              className="p-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-600 cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="font-bold w-7 text-center">{item.quantity}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleUpdateQuantity(idx, 1);
                              }}
                              className="p-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-600 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                          {formatCurrency(item.unit_price_cents)}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-slate-800 dark:text-slate-100">
                          {formatCurrency(item.total_cents)}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveItem(idx);
                            }}
                            className="p-1 rounded text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Rodapé da Coluna com Ações de Apoio */}
          <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500">
            <div className="flex items-center gap-3">
              <span>Operador: <strong className="text-slate-700 dark:text-slate-200">{currentUser?.name}</strong></span>
              <span>•</span>
              <button
                onClick={handleTriggerDrawer}
                className="hover:text-[var(--primary)] cursor-pointer flex items-center gap-1"
              >
                Abrir Gaveta (F9)
              </button>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={cart.length === 0}
                onClick={handleSuspendCurrentSale}
                className="gap-1 text-[11px]"
              >
                <Clock className="w-3.5 h-3.5 text-amber-500" /> Suspender Venda (F3)
              </Button>

              <Button
                variant="ghost"
                size="sm"
                disabled={cart.length === 0}
                onClick={handleRequestCancelCart}
                className="text-red-500 gap-1 text-[11px]"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Limpar / Cancelar (F8)
              </Button>
            </div>
          </div>
        </div>

        {/* Coluna Direita: Totais, Desconto, Pagamento e Comprovante */}
        <div className="col-span-4 p-6 bg-slate-50/50 dark:bg-slate-900/40 flex flex-col justify-between overflow-y-auto">
          <div className="flex flex-col gap-4">
            <div>
              <h3 className="font-bold text-base text-slate-800 dark:text-slate-100">
                Resumo da Venda
              </h3>
              <p className="text-xs text-slate-400">Transação atômica gerenciada no SQLite local</p>
            </div>

            {/* Display de Total Principal */}
            <div className="p-5 bg-[var(--primary)] text-white rounded-[var(--radius)] shadow-md flex flex-col justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-white/80">
                Total a Pagar
              </span>
              <span className="text-3xl font-extrabold tracking-tight mt-1">
                {formatCurrency(totalCents)}
              </span>
              {discountCents > 0 && (
                <div className="text-xs text-white/90 mt-1 flex justify-between pt-1 border-t border-white/20">
                  <span>Subtotal: {formatCurrency(subtotalCents)}</span>
                  <span>Desconto: - {formatCurrency(discountCents)}</span>
                </div>
              )}
            </div>

            {/* Ações Rápidas de Desconto */}
            <div className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-850">
              <div className="flex items-center gap-2">
                <Percent className="w-4 h-4 text-amber-500" />
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Desconto Aplicado:
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-xs text-amber-600">
                  {discountCents > 0 ? `- ${formatCurrency(discountCents)}` : "R$ 0,00"}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={cart.length === 0}
                  onClick={() => setShowDiscountModal(true)}
                  className="text-[11px] h-7 px-2"
                >
                  Alterar (F7)
                </Button>
              </div>
            </div>

            {/* Histórico Recente de Vendas do Terminal */}
            <div className="pt-2">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5" /> Últimas Vendas
                </span>
                <span className="text-[11px] text-slate-400">Terminal 01</span>
              </div>

              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {recentSales.slice(0, 4).map((s) => (
                  <div
                    key={s.id}
                    className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-850 text-xs flex items-center justify-between"
                  >
                    <div>
                      <div className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                        <span>Venda #{s.sale_number}</span>
                        <Badge variant={s.status === "completed" ? "success" : "danger"} className="text-[9px] py-0 px-1">
                          {s.status === "completed" ? "Finalizada" : "Cancelada"}
                        </Badge>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {new Date(s.created_at).toLocaleTimeString("pt-BR")} • {s.items.length} itens
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="font-bold">{formatCurrency(s.total_cents)}</span>
                      {s.status === "completed" && (
                        <button
                          type="button"
                          onClick={() => handleRequestCancelSale(s.id)}
                          title="Cancelar Venda (Requer Autorização)"
                          className="text-red-500 hover:text-red-700 cursor-pointer p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Botão de Finalização Principal */}
          <div className="pt-4 flex flex-col gap-2">
            <Button
              size="lg"
              disabled={cart.length === 0 || !session}
              onClick={() => setShowPaymentModal(true)}
              className="w-full text-base font-extrabold shadow-lg py-6 gap-2"
            >
              <CreditCard className="w-5 h-5" />
              Finalizar Venda (F4)
            </Button>
          </div>
        </div>
      </div>

      {/* MODAL 1: SESSÃO DE CAIXA (ABERTURA / MOVIMENTAÇÃO / FECHAMENTO) */}
      {sessionModalMode && (
        <PosSessionModal
          mode={sessionModalMode}
          currentSession={session}
          onClose={() => setSessionModalMode(null)}
          onSuccess={loadSessionAndData}
        />
      )}

      {/* MODAL 2: PAGAMENTOS MISTOS */}
      {showPaymentModal && (
        <PosPaymentModal
          totalCents={totalCents}
          onClose={() => setShowPaymentModal(false)}
          onConfirm={handleFinalizeSale}
          isLoading={isProcessing}
        />
      )}

      {/* MODAL 3: DESCONTO COM AUTORIZAÇÃO */}
      {showDiscountModal && (
        <PosDiscountModal
          subtotalCents={subtotalCents}
          currentDiscountCents={discountCents}
          onClose={() => setShowDiscountModal(false)}
          onApply={(val) => setDiscountCents(val)}
        />
      )}

      {/* MODAL 4: VENDAS SUSPENSAS */}
      {showSuspendedModal && session && (
        <PosSuspendedModal
          sessionId={session.id}
          onClose={() => setShowSuspendedModal(false)}
          onResume={handleResumeSuspendedSale}
        />
      )}

      {/* MODAL 5: DIAGNÓSTICO E HARDWARE */}
      {showHardwareModal && (
        <HardwareDiagnosticModal onClose={() => setShowHardwareModal(false)} />
      )}

      {/* MODAL 6: CANCELAMENTO AUTORIZADO POR PIN */}
      {showCancelPrompt && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 select-none">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-sm w-full p-6">
            <h3 className="font-bold text-lg text-slate-800 dark:text-slate-100 flex items-center gap-2 mb-2 text-rose-600">
              <ShieldAlert className="w-5 h-5" />
              {showCancelPrompt.type === "cart" ? "Cancelar Venda Atual" : "Estornar Venda Concluída"}
            </h3>
            <p className="text-xs text-slate-400 mb-4">
              Esta ação reverterá os lançamentos e estornará as baixas de estoque efetuadas.
            </p>

            <form onSubmit={handleConfirmCancel} className="flex flex-col gap-3">
              <Input
                label="Motivo do Cancelamento *"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Ex: Desistência do cliente / Erro de digitação"
                required
                autoFocus
              />

              {currentUser?.role !== "admin" && (
                <Input
                  label="PIN de Gerente / Administrador *"
                  type="password"
                  maxLength={6}
                  value={managerPin}
                  onChange={(e) => setManagerPin(e.target.value)}
                  placeholder="PIN..."
                  required
                />
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <Button type="button" variant="outline" onClick={() => setShowCancelPrompt(null)}>
                  Voltar
                </Button>
                <Button type="submit" variant="danger" className="font-bold">
                  Confirmar Cancelamento
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
