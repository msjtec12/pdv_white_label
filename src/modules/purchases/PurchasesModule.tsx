import React, { useState, useEffect } from "react";
import { 
  ShoppingBag, 
  Plus, 
  XCircle, 
  AlertCircle, 
  Check, 
  X,
  PackageCheck
} from "lucide-react";
import { Button } from "../../design-system/components/Button";
import { Input } from "../../design-system/components/Input";
import { Badge } from "../../design-system/components/Badge";
import { formatCurrency } from "../../core/money";
import { useAuth } from "../../auth/AuthContext";
import { 
  PurchaseDetail, 
  CreatePurchaseItemData,
  listPurchasesIpc, 
  createPurchaseIpc, 
  receivePurchaseIpc, 
  cancelPurchaseIpc 
} from "../../services/purchases";
import { Supplier, listSuppliersIpc } from "../../services/suppliers";
import { ProductDetail, listProductsIpc } from "../../services/products";

export const PurchasesModule: React.FC = () => {
  const { currentUser } = useAuth();
  const [purchases, setPurchases] = useState<PurchaseDetail[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<ProductDetail[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Modal Nova Compra
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedSupplierId, setSelectedSupplierId] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [cartItems, setCartItems] = useState<CreatePurchaseItemData[]>([]);

  // Item em edição no modal
  const [selectedProdId, setSelectedProdId] = useState("");
  const [itemQty, setItemQty] = useState("1");
  const [itemCost, setItemCost] = useState("");

  // Modal Recebimento de Mercadorias
  const [receiveTarget, setReceiveTarget] = useState<PurchaseDetail | null>(null);
  const [autoPayable, setAutoPayable] = useState(true);
  const [payableDueDate, setPayableDueDate] = useState(
    new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0]
  );

  const loadData = async () => {
    setIsLoading(true);
    try {
      const [purData, supData, prodData] = await Promise.all([
        listPurchasesIpc(50),
        listSuppliersIpc(),
        listProductsIpc(),
      ]);
      setPurchases(purData);
      setSuppliers(supData);
      setProducts(prodData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar compras");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleAddItemToCart = () => {
    if (!selectedProdId) return;
    const qty = parseFloat(itemQty) || 0;
    const cost = Math.round((parseFloat(itemCost) || 0) * 100);
    if (qty <= 0 || cost <= 0) {
      setError("Informe quantidade e custo unitário válidos");
      return;
    }

    setCartItems([
      ...cartItems,
      { product_id: selectedProdId, quantity: qty, unit_cost_cents: cost },
    ]);
    setSelectedProdId("");
    setItemQty("1");
    setItemCost("");
    setError(null);
  };

  const handleCreatePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cartItems.length === 0) {
      setError("Adicione ao menos um produto ao pedido de compra");
      return;
    }

    setError(null);
    try {
      await createPurchaseIpc({
        supplier_id: selectedSupplierId || null,
        invoice_number: invoiceNumber || null,
        notes: notes || null,
        items: cartItems,
      });

      setShowCreateModal(false);
      setCartItems([]);
      setInvoiceNumber("");
      setNotes("");
      setSelectedSupplierId("");
      setFeedback("Pedido de compra registrado com sucesso!");
      setTimeout(() => setFeedback(null), 3000);
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao registrar compra");
    }
  };

  const handleConfirmReceive = async () => {
    if (!receiveTarget || !currentUser) return;
    try {
      await receivePurchaseIpc({
        purchase_id: receiveTarget.id,
        user_id: currentUser.id,
        generate_account_payable: autoPayable,
        due_date: payableDueDate || null,
      });

      setReceiveTarget(null);
      setFeedback("Mercadorias recebidas! Estoque e custo atualizados no SQLite.");
      setTimeout(() => setFeedback(null), 3500);
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao receber mercadorias");
    }
  };

  const handleCancelPurchase = async (id: string, num: number) => {
    if (!confirm(`Deseja cancelar o pedido de compra #${num}?`)) return;
    try {
      await cancelPurchaseIpc(id);
      setFeedback(`Compra #${num} cancelada.`);
      setTimeout(() => setFeedback(null), 3000);
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao cancelar compra");
    }
  };

  return (
    <div className="p-8 flex flex-col gap-6 max-w-7xl mx-auto select-none">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-2.5">
            <ShoppingBag className="w-7 h-7 text-[var(--primary)]" />
            Compras & Entrada de Mercadorias
          </h1>
          <p className="text-sm text-slate-500">
            Lance pedidos de fornecedores, receba notas fiscais e atualize estoques e custos atomicamente.
          </p>
        </div>

        <Button onClick={() => setShowCreateModal(true)} className="gap-2 font-bold shrink-0">
          <Plus className="w-4 h-4" /> Nova Compra / Entrada NF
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

      {/* Tabela de Compras */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900 shadow-xs">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-500 uppercase border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="py-3 px-4 w-24">Pedido #</th>
              <th className="py-3 px-4">Fornecedor / Razão Social</th>
              <th className="py-3 px-4">Nota Fiscal</th>
              <th className="py-3 px-4 text-center">Itens</th>
              <th className="py-3 px-4 text-right">Valor Total</th>
              <th className="py-3 px-4 text-center">Status</th>
              <th className="py-3 px-4 text-center w-36">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {isLoading ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-slate-400">
                  Carregando pedidos de compra...
                </td>
              </tr>
            ) : purchases.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-slate-400">
                  Nenhuma compra cadastrada. Clique em "Nova Compra" para dar entrada.
                </td>
              </tr>
            ) : (
              purchases.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                  <td className="py-3.5 px-4 font-mono font-bold text-slate-700 dark:text-slate-200">
                    #{p.purchase_number}
                  </td>
                  <td className="py-3.5 px-4 font-semibold text-slate-800 dark:text-slate-100">
                    <div>{p.supplier_name || <span className="text-slate-400 italic">Fornecedor Diverso</span>}</div>
                    <div className="text-[11px] text-slate-400 font-normal">
                      Registrado em {new Date(p.created_at).toLocaleDateString("pt-BR")}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 font-mono text-xs">
                    {p.invoice_number ? `NF ${p.invoice_number}` : <span className="text-slate-400 italic">Sem NF</span>}
                  </td>
                  <td className="py-3.5 px-4 text-center text-xs text-slate-600 dark:text-slate-400">
                    {p.items.length} produto(s)
                  </td>
                  <td className="py-3.5 px-4 text-right font-extrabold text-slate-800 dark:text-slate-100">
                    {formatCurrency(p.total_cents)}
                  </td>
                  <td className="py-3.5 px-4 text-center">
                    <Badge
                      variant={
                        p.status === "received"
                          ? "success"
                          : p.status === "pending"
                          ? "warning"
                          : "danger"
                      }
                      className="text-[10px]"
                    >
                      {p.status === "received" ? "Recebido" : p.status === "pending" ? "Pendente" : "Cancelado"}
                    </Badge>
                  </td>
                  <td className="py-3.5 px-4 text-center">
                    {p.status === "pending" ? (
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => setReceiveTarget(p)}
                          className="px-2 py-1 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 text-xs font-bold hover:bg-emerald-100 transition-colors cursor-pointer flex items-center gap-1"
                          title="Receber mercadorias no estoque"
                        >
                          <PackageCheck className="w-3.5 h-3.5" /> Receber
                        </button>
                        <button
                          onClick={() => handleCancelPurchase(p.id, p.purchase_number)}
                          className="text-red-500 hover:text-red-700 p-1 rounded hover:bg-red-50 cursor-pointer"
                          title="Cancelar pedido"
                        >
                          <XCircle className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-slate-400">
                        {p.received_at ? `Recebido em ${new Date(p.received_at).toLocaleDateString("pt-BR")}` : "Finalizado"}
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* MODAL 1: REGISTRAR COMPRA */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-2xl w-full p-6 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-4 shrink-0">
              <h3 className="font-bold text-lg text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-[var(--primary)]" />
                Registrar Pedido de Compra
              </h3>
              <button onClick={() => setShowCreateModal(false)} className="cursor-pointer text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreatePurchase} className="flex flex-col gap-4 overflow-y-auto pr-1">
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Fornecedor
                  </label>
                  <select
                    value={selectedSupplierId}
                    onChange={(e) => setSelectedSupplierId(e.target.value)}
                    className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
                  >
                    <option value="">Selecione um fornecedor...</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <Input
                  label="Número da Nota Fiscal"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder="Ex: 001928"
                />
              </div>

              {/* Inclusão de Produtos */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850 flex flex-col gap-3">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider">
                  Adicionar Produtos à Compra
                </span>

                <div className="grid grid-cols-12 gap-2">
                  <div className="col-span-6">
                    <select
                      value={selectedProdId}
                      onChange={(e) => {
                        setSelectedProdId(e.target.value);
                        const prod = products.find((p) => p.id === e.target.value);
                        if (prod) {
                          setItemCost((prod.cost_price_cents / 100).toFixed(2));
                        }
                      }}
                      className="h-10 w-full px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
                    >
                      <option value="">Selecione o produto...</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.sku || p.barcode || "S/N"})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="col-span-2">
                    <Input
                      type="number"
                      step="any"
                      min="0.01"
                      placeholder="Qtd"
                      value={itemQty}
                      onChange={(e) => setItemQty(e.target.value)}
                    />
                  </div>

                  <div className="col-span-2">
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="Custo R$"
                      value={itemCost}
                      onChange={(e) => setItemCost(e.target.value)}
                    />
                  </div>

                  <div className="col-span-2">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={handleAddItemToCart}
                      className="w-full h-10 text-xs font-bold"
                    >
                      + Incluir
                    </Button>
                  </div>
                </div>

                {/* Lista de Itens do Pedido */}
                <div className="mt-2 border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden bg-white dark:bg-slate-900">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-500 uppercase font-semibold">
                      <tr>
                        <th className="py-2 px-3">Produto</th>
                        <th className="py-2 px-3 text-center">Quantidade</th>
                        <th className="py-2 px-3 text-right">Custo Unit.</th>
                        <th className="py-2 px-3 text-right">Subtotal</th>
                        <th className="py-2 px-2 text-center w-8"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {cartItems.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-4 text-center text-slate-400">
                            Nenhum item adicionado ainda.
                          </td>
                        </tr>
                      ) : (
                        cartItems.map((it, idx) => {
                          const prod = products.find((p) => p.id === it.product_id);
                          const total = Math.round(it.quantity * it.unit_cost_cents);
                          return (
                            <tr key={idx}>
                              <td className="py-2 px-3 font-semibold">{prod?.name || it.product_id}</td>
                              <td className="py-2 px-3 text-center">{it.quantity}</td>
                              <td className="py-2 px-3 text-right">{formatCurrency(it.unit_cost_cents)}</td>
                              <td className="py-2 px-3 text-right font-bold">{formatCurrency(total)}</td>
                              <td className="py-2 px-2 text-center">
                                <button
                                  type="button"
                                  onClick={() => setCartItems(cartItems.filter((_, i) => i !== idx))}
                                  className="text-red-500 hover:text-red-700 cursor-pointer"
                                >
                                  ✕
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <Input
                label="Observações do Pedido"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex: Entrega prevista para sexta-feira"
              />

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-100 dark:border-slate-800 shrink-0">
                <Button type="button" variant="outline" onClick={() => setShowCreateModal(false)}>
                  Cancelar
                </Button>
                <Button type="submit" className="font-bold">
                  Salvar Pedido de Compra
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: CONFIRMAÇÃO DE RECEBIMENTO */}
      {receiveTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-md w-full p-6">
            <h3 className="font-bold text-lg text-slate-800 dark:text-slate-100 flex items-center gap-2 mb-2 text-emerald-600">
              <PackageCheck className="w-5 h-5" />
              Receber Mercadorias — Pedido #{receiveTarget.purchase_number}
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Esta ação adicionará os itens ao estoque físico, atualizará o preço de custo dos produtos e registrará as movimentações auditadas.
            </p>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 mb-4 text-xs flex flex-col gap-1.5">
              <div className="flex justify-between font-bold">
                <span>Valor Total:</span>
                <span className="text-emerald-600">{formatCurrency(receiveTarget.total_cents)}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Total de Itens:</span>
                <span>{receiveTarget.items.length} produto(s)</span>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPayable}
                  onChange={(e) => setAutoPayable(e.target.checked)}
                  className="w-4 h-4 rounded text-[var(--primary)]"
                />
                Lançar automaticamente em Contas a Pagar
              </label>

              {autoPayable && (
                <Input
                  label="Data de Vencimento do Boleto / Pagamento *"
                  type="date"
                  value={payableDueDate}
                  onChange={(e) => setPayableDueDate(e.target.value)}
                  required
                />
              )}

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-100 dark:border-slate-800 mt-2">
                <Button type="button" variant="outline" onClick={() => setReceiveTarget(null)}>
                  Voltar
                </Button>
                <Button onClick={handleConfirmReceive} className="font-bold bg-emerald-600 hover:bg-emerald-700 text-white">
                  Confirmar Entrada de Estoque
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
