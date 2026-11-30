import React, { useState, useEffect } from "react";
import { 
  Boxes, 
  ArrowDownRight, 
  ArrowUpRight, 
  AlertTriangle, 
  Plus, 
  Check, 
  Clock,
  History
} from "lucide-react";
import { Card } from "../../design-system/components/Card";
import { Button } from "../../design-system/components/Button";
import { Input } from "../../design-system/components/Input";
import { Badge } from "../../design-system/components/Badge";
import { 
  ProductDetail, 
  StockMovementRecord, 
  listProductsIpc, 
  listStockMovementsIpc, 
  recordStockMovementIpc 
} from "../../services/products";
import { useAuth } from "../../auth/AuthContext";

export const InventoryModule: React.FC = () => {
  const { currentUser } = useAuth();
  const [products, setProducts] = useState<ProductDetail[]>([]);
  const [movements, setMovements] = useState<StockMovementRecord[]>([]);
  const [activeTab, setActiveTab] = useState<"overview" | "movements" | "count">("overview");

  // Modal de movimentação
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [moveType, setMoveType] = useState<"purchase" | "adjustment_positive" | "adjustment_negative" | "loss">("purchase");
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Inventário físico
  const [inventoryCounts, setInventoryCounts] = useState<Record<string, string>>({});

  const loadData = async () => {
    try {
      const [prods, moves] = await Promise.all([
        listProductsIpc(),
        listStockMovementsIpc(),
      ]);
      setProducts(prods);
      setMovements(moves);
      if (prods.length > 0 && !selectedProductId) {
        setSelectedProductId(prods[0].id);
      }
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const lowStockProducts = products.filter((p) => p.current_stock <= p.min_stock);

  const handleSaveMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProductId || !quantity) return;

    setIsSaving(true);
    setFeedback(null);

    try {
      await recordStockMovementIpc({
        product_id: selectedProductId,
        movement_type: moveType,
        quantity: parseFloat(quantity) || 0,
        reason: reason || "Ajuste manual de estoque",
        user_id: currentUser?.id || "admin",
      });

      setFeedback("Movimentação registrada com sucesso no SQLite!");
      setShowMoveModal(false);
      setQuantity("1");
      setReason("");
      await loadData();
      setTimeout(() => setFeedback(null), 3500);
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : "Erro ao registrar movimentação");
    } finally {
      setIsSaving(false);
    }
  };

  const handleApplyInventoryCount = async (product: ProductDetail) => {
    const countedStr = inventoryCounts[product.id];
    if (countedStr === undefined || countedStr === "") return;

    const counted = parseFloat(countedStr);
    if (isNaN(counted)) return;

    const diff = counted - product.current_stock;
    if (diff === 0) {
      setFeedback(`Produto ${product.name} já está com o saldo correto.`);
      return;
    }

    try {
      await recordStockMovementIpc({
        product_id: product.id,
        movement_type: diff > 0 ? "adjustment_positive" : "adjustment_negative",
        quantity: Math.abs(diff),
        reason: `Ajuste por inventário físico (Contado: ${counted}, Anterior: ${product.current_stock})`,
        user_id: currentUser?.id || "admin",
      });

      setFeedback(`Inventário de '${product.name}' ajustado com sucesso!`);
      await loadData();
      setInventoryCounts((prev) => ({ ...prev, [product.id]: "" }));
      setTimeout(() => setFeedback(null), 3500);
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : "Erro ao ajustar inventário");
    }
  };

  return (
    <div className="p-8 max-w-7xl mx-auto flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2.5">
            <Boxes className="w-6 h-6 text-[var(--primary)]" />
            Controle de Estoque & Movimentações Auditadas
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Gestão física de estoques, alertas de reposição, entradas de compras e histórico rastreável.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button onClick={() => setShowMoveModal(true)} className="gap-2">
            <Plus className="w-4 h-4" /> Nova Movimentação
          </Button>
        </div>
      </div>

      {feedback && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs rounded-lg flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Cards de Métricas de Estoque */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs text-slate-400 font-medium uppercase tracking-wider">Itens Cadastrados</span>
              <h4 className="text-2xl font-bold text-slate-800 dark:text-slate-100 mt-1">{products.length}</h4>
            </div>
            <div className="w-10 h-10 rounded-full bg-[var(--primary)]/10 text-[var(--primary)] flex items-center justify-center">
              <Boxes className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3 text-xs text-slate-500">
            Total de {products.reduce((acc, p) => acc + p.current_stock, 0)} unidades em estoque
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs text-slate-400 font-medium uppercase tracking-wider">Estoque Baixo / Crítico</span>
              <h4 className="text-2xl font-bold text-amber-600 mt-1">{lowStockProducts.length}</h4>
            </div>
            <div className="w-10 h-10 rounded-full bg-amber-500/10 text-amber-600 flex items-center justify-center">
              <AlertTriangle className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3 text-xs text-slate-500">
            Produtos abaixo da cota mínima configurada
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs text-slate-400 font-medium uppercase tracking-wider">Movimentações Registradas</span>
              <h4 className="text-2xl font-bold text-indigo-600 mt-1">{movements.length}</h4>
            </div>
            <div className="w-10 h-10 rounded-full bg-indigo-500/10 text-indigo-600 flex items-center justify-center">
              <History className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3 text-xs text-slate-500">
            Rastreabilidade 100% gravada no SQLite
          </div>
        </Card>
      </div>

      {/* Navegação entre Abas do Módulo */}
      <div className="flex border-b border-slate-200 dark:border-slate-800 gap-4">
        <button
          onClick={() => setActiveTab("overview")}
          className={`pb-3 text-sm font-semibold transition-colors cursor-pointer border-b-2 ${
            activeTab === "overview"
              ? "border-[var(--primary)] text-[var(--primary)]"
              : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
          }`}
        >
          Visão Geral & Saldo Atual
        </button>
        <button
          onClick={() => setActiveTab("movements")}
          className={`pb-3 text-sm font-semibold transition-colors cursor-pointer border-b-2 ${
            activeTab === "movements"
              ? "border-[var(--primary)] text-[var(--primary)]"
              : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
          }`}
        >
          Histórico de Movimentações
        </button>
        <button
          onClick={() => setActiveTab("count")}
          className={`pb-3 text-sm font-semibold transition-colors cursor-pointer border-b-2 ${
            activeTab === "count"
              ? "border-[var(--primary)] text-[var(--primary)]"
              : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
          }`}
        >
          Inventário Físico & Contagem
        </button>
      </div>

      {/* Conteúdo da Aba 1: Visão Geral */}
      {activeTab === "overview" && (
        <Card title="Posição Atual de Estoque" subtitle="Saldo físico e situação de reposição">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-400 uppercase border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-3 px-4">Produto</th>
                  <th className="py-3 px-4">Unidade</th>
                  <th className="py-3 px-4">Estoque Atual</th>
                  <th className="py-3 px-4">Mínimo</th>
                  <th className="py-3 px-4">Variantes</th>
                  <th className="py-3 px-4">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {products.map((p) => {
                  const isLow = p.current_stock <= p.min_stock;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800 dark:text-slate-100">{p.name}</div>
                        <div className="text-xs text-slate-400">SKU: {p.sku || "N/A"}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs">{p.unit_type}</td>
                      <td className="py-3 px-4 font-bold text-base text-slate-800 dark:text-slate-100">
                        {p.current_stock} {p.unit_type.toLowerCase()}
                      </td>
                      <td className="py-3 px-4 text-slate-500">{p.min_stock} {p.unit_type.toLowerCase()}</td>
                      <td className="py-3 px-4 text-xs text-slate-500">
                        {p.variants.length > 0 ? (
                          <span className="text-[var(--primary)] font-medium">
                            {p.variants.length} variantes
                          </span>
                        ) : (
                          "Produto simples"
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <Badge variant={isLow ? "warning" : "success"}>
                          {isLow ? "Reposição Necessária" : "Estoque Normal"}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Conteúdo da Aba 2: Histórico de Movimentações */}
      {activeTab === "movements" && (
        <Card title="Trilha de Movimentações de Estoque" subtitle="Auditoria permanente de entradas, saídas e ajustes">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-400 uppercase border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-3 px-4">Tipo</th>
                  <th className="py-3 px-4">Produto</th>
                  <th className="py-3 px-4">Qtd</th>
                  <th className="py-3 px-4">Anterior</th>
                  <th className="py-3 px-4">Novo Saldo</th>
                  <th className="py-3 px-4">Motivo / Documento</th>
                  <th className="py-3 px-4">Operador</th>
                  <th className="py-3 px-4">Data/Hora</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {movements.map((m) => {
                  const isPositive =
                    m.movement_type === "purchase" ||
                    m.movement_type === "adjustment_positive" ||
                    m.movement_type === "return";

                  return (
                    <tr key={m.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded ${
                            isPositive
                              ? "bg-emerald-500/10 text-emerald-600"
                              : "bg-rose-500/10 text-rose-600"
                          }`}
                        >
                          {isPositive ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                          {m.movement_type}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-800 dark:text-slate-200">{m.product_name}</td>
                      <td className="py-3 px-4 font-bold">{isPositive ? `+${m.quantity}` : `-${m.quantity}`}</td>
                      <td className="py-3 px-4 text-slate-500">{m.previous_stock}</td>
                      <td className="py-3 px-4 font-semibold text-slate-800 dark:text-slate-100">{m.new_stock}</td>
                      <td className="py-3 px-4 text-xs text-slate-500 max-w-xs truncate">{m.reason || "—"}</td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">{m.user_name}</td>
                      <td className="py-3 px-4 text-xs text-slate-400 flex items-center gap-1 pt-4">
                        <Clock className="w-3 h-3" />
                        {new Date(m.created_at).toLocaleDateString("pt-BR")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Conteúdo da Aba 3: Inventário Físico & Contagem */}
      {activeTab === "count" && (
        <Card title="Conferência de Inventário Físico" subtitle="Digite a contagem real apurada nas prateleiras para conciliação">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-400 uppercase border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-3 px-4">Produto</th>
                  <th className="py-3 px-4">Saldo Sistema</th>
                  <th className="py-3 px-4 w-40">Contagem Física</th>
                  <th className="py-3 px-4">Divergência</th>
                  <th className="py-3 px-4 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {products.map((p) => {
                  const countedVal = inventoryCounts[p.id];
                  const hasCount = countedVal !== undefined && countedVal !== "";
                  const countedNum = hasCount ? parseFloat(countedVal) : NaN;
                  const diff = hasCount && !isNaN(countedNum) ? countedNum - p.current_stock : null;

                  return (
                    <tr key={p.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800 dark:text-slate-100">{p.name}</div>
                        <div className="text-xs text-slate-400">SKU: {p.sku || "N/A"}</div>
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-700 dark:text-slate-300">
                        {p.current_stock} {p.unit_type}
                      </td>
                      <td className="py-3 px-4">
                        <Input
                          type="number"
                          step="any"
                          value={inventoryCounts[p.id] || ""}
                          onChange={(e) =>
                            setInventoryCounts((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                          placeholder="Apurado..."
                          className="h-9"
                        />
                      </td>
                      <td className="py-3 px-4 font-mono text-sm">
                        {diff !== null ? (
                          <span
                            className={
                              diff === 0
                                ? "text-slate-400"
                                : diff > 0
                                ? "text-emerald-600 font-bold"
                                : "text-rose-600 font-bold"
                            }
                          >
                            {diff > 0 ? `+${diff}` : diff} {p.unit_type}
                          </span>
                        ) : (
                          <span className="text-slate-400 text-xs">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={!hasCount || isNaN(countedNum)}
                          onClick={() => handleApplyInventoryCount(p)}
                        >
                          Conciliar
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Modal de Nova Movimentação */}
      {showMoveModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-lg w-full p-6">
            <h3 className="font-bold text-lg text-slate-800 dark:text-slate-100 mb-4 pb-2 border-b border-slate-100 dark:border-slate-800">
              Registrar Movimentação de Estoque
            </h3>

            <form onSubmit={handleSaveMovement} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Selecionar Produto *
                </label>
                <select
                  value={selectedProductId}
                  onChange={(e) => setSelectedProductId(e.target.value)}
                  className="h-10 px-3 rounded-[var(--radius)] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  required
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (Atual: {p.current_stock} {p.unit_type})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Tipo de Movimentação *
                </label>
                <select
                  value={moveType}
                  onChange={(e) => setMoveType(e.target.value as any)}
                  className="h-10 px-3 rounded-[var(--radius)] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                >
                  <option value="purchase">Entrada de Mercadoria / Compra (+)</option>
                  <option value="adjustment_positive">Ajuste Manual Positivo / Sobra (+)</option>
                  <option value="adjustment_negative">Ajuste Manual Negativo / Saída (-)</option>
                  <option value="loss">Perda, Quebra ou Avaria (-)</option>
                </select>
              </div>

              <Input
                label="Quantidade *"
                type="number"
                step="any"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="Ex: 10"
                required
              />

              <Input
                label="Motivo / Justificativa / Nota Fiscal *"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ex: NF-e #4588 ou Reposição de estoque"
                required
              />

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <Button type="button" variant="outline" onClick={() => setShowMoveModal(false)}>
                  Cancelar
                </Button>
                <Button type="submit" isLoading={isSaving}>
                  Confirmar Movimentação
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
