import React, { useState, useEffect } from "react";
import { 
  DollarSign, 
  ArrowUpRight, 
  ArrowDownRight, 
  AlertTriangle, 
  CheckCircle, 
  Plus, 
  X, 
  Check, 
  AlertCircle,
  Clock,
  Filter
} from "lucide-react";
import { Button } from "../../design-system/components/Button";
import { Input } from "../../design-system/components/Input";
import { Badge } from "../../design-system/components/Badge";
import { formatCurrency } from "../../core/money";
import { 
  FinancialSummary, 
  AccountPayableDetail, 
  AccountReceivableDetail, 
  FinancialCategory,
  getFinancialSummaryIpc, 
  listAccountsPayableIpc, 
  createAccountPayableIpc, 
  payAccountPayableIpc, 
  cancelAccountPayableIpc,
  listAccountsReceivableIpc, 
  createAccountReceivableIpc, 
  receiveAccountReceivableIpc, 
  cancelAccountReceivableIpc,
  listFinancialCategoriesIpc
} from "../../services/financial";
import { Supplier, listSuppliersIpc } from "../../services/suppliers";
import { Customer, listCustomersIpc } from "../../services/customers";

export const FinancialModule: React.FC = () => {
  const [activeTab, setActiveTab] = useState<"payable" | "receivable">("payable");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [summary, setSummary] = useState<FinancialSummary | null>(null);
  const [payables, setPayables] = useState<AccountPayableDetail[]>([]);
  const [receivables, setReceivables] = useState<AccountReceivableDetail[]>([]);
  const [categories, setCategories] = useState<FinancialCategory[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Modal Nova Conta
  const [showModal, setShowModal] = useState(false);
  const [desc, setDesc] = useState("");
  const [amountStr, setAmountStr] = useState("");
  const [dueDate, setDueDate] = useState(new Date().toISOString().split("T")[0]);
  const [partnerId, setPartnerId] = useState("");
  const [catId, setCatId] = useState("");
  const [notes, setNotes] = useState("");

  const loadData = async () => {
    setIsLoading(true);
    try {
      const [sum, cats, sups, custs] = await Promise.all([
        getFinancialSummaryIpc(),
        listFinancialCategoriesIpc(),
        listSuppliersIpc(),
        listCustomersIpc(),
      ]);
      setSummary(sum);
      setCategories(cats);
      setSuppliers(sups);
      setCustomers(custs);

      if (activeTab === "payable") {
        const pData = await listAccountsPayableIpc(statusFilter);
        setPayables(pData);
      } else {
        const rData = await listAccountsReceivableIpc(statusFilter);
        setReceivables(rData);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar dados financeiros");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [activeTab, statusFilter]);

  const handleCreateEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = Math.round((parseFloat(amountStr) || 0) * 100);
    if (amountCents <= 0) {
      setError("Informe um valor positivo");
      return;
    }

    try {
      if (activeTab === "payable") {
        await createAccountPayableIpc({
          description: desc,
          amount_cents: amountCents,
          due_date: dueDate,
          supplier_id: partnerId || null,
          category_id: catId || null,
          notes: notes || null,
        });
        setFeedback("Conta a pagar cadastrada com sucesso!");
      } else {
        await createAccountReceivableIpc({
          description: desc,
          amount_cents: amountCents,
          due_date: dueDate,
          customer_id: partnerId || null,
          notes: notes || null,
        });
        setFeedback("Conta a receber cadastrada com sucesso!");
      }

      setShowModal(false);
      setDesc("");
      setAmountStr("");
      setPartnerId("");
      setCatId("");
      setNotes("");
      setTimeout(() => setFeedback(null), 3000);
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao cadastrar lançamento");
    }
  };

  const handlePay = async (id: string, descText: string) => {
    if (!confirm(`Confirmar liquidação / pagamento de "${descText}"?`)) return;
    try {
      await payAccountPayableIpc(id);
      setFeedback("Conta a pagar liquidada!");
      setTimeout(() => setFeedback(null), 3000);
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao liquidar conta");
    }
  };

  const handleReceive = async (id: string, descText: string) => {
    if (!confirm(`Confirmar recebimento de "${descText}"?`)) return;
    try {
      await receiveAccountReceivableIpc(id);
      setFeedback("Conta a receber liquidada!");
      setTimeout(() => setFeedback(null), 3000);
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao registrar recebimento");
    }
  };

  const handleCancel = async (id: string) => {
    if (!confirm("Deseja realmente cancelar este lançamento financeiro?")) return;
    try {
      if (activeTab === "payable") {
        await cancelAccountPayableIpc(id);
      } else {
        await cancelAccountReceivableIpc(id);
      }
      setFeedback("Lançamento cancelado com sucesso!");
      setTimeout(() => setFeedback(null), 3000);
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao cancelar");
    }
  };

  return (
    <div className="p-8 flex flex-col gap-6 max-w-7xl mx-auto select-none">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-2.5">
            <DollarSign className="w-7 h-7 text-[var(--primary)]" />
            Gestão Financeira & Contas
          </h1>
          <p className="text-sm text-slate-500">
            Controle de fluxo de caixa, despesas, contas a pagar a fornecedores e contas a receber de clientes.
          </p>
        </div>

        <Button onClick={() => setShowModal(true)} className="gap-2 font-bold shrink-0">
          <Plus className="w-4 h-4" /> {activeTab === "payable" ? "Nova Conta a Pagar" : "Nova Conta a Receber"}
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

      {/* KPI Cards Financeiros */}
      {summary && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                {activeTab === "payable" ? "Contas a Pagar (Pendente)" : "Contas a Receber (Pendente)"}
              </span>
              <Clock className="w-4 h-4 text-amber-500" />
            </div>
            <div className="text-2xl font-extrabold text-slate-800 dark:text-slate-100 mt-2">
              {formatCurrency(
                activeTab === "payable"
                  ? summary.total_payable_pending_cents
                  : summary.total_receivable_pending_cents
              )}
            </div>
          </div>

          <div className="p-5 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50/40 dark:bg-rose-950/20 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider">
                Total Vencido (Atrasado)
              </span>
              <AlertTriangle className="w-4 h-4 text-rose-500" />
            </div>
            <div className="text-2xl font-extrabold text-rose-600 dark:text-rose-400 mt-2">
              {formatCurrency(
                activeTab === "payable"
                  ? summary.total_payable_overdue_cents
                  : summary.total_receivable_overdue_cents
              )}
            </div>
          </div>

          <div className="p-5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">
                {activeTab === "payable" ? "Total Já Liquidado" : "Total Já Recebido"}
              </span>
              <CheckCircle className="w-4 h-4 text-emerald-500" />
            </div>
            <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-2">
              {formatCurrency(
                activeTab === "payable"
                  ? summary.total_payable_paid_cents
                  : summary.total_receivable_received_cents
              )}
            </div>
          </div>
        </div>
      )}

      {/* Navegação entre Abas e Filtros */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              setActiveTab("payable");
              setStatusFilter("all");
            }}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === "payable"
                ? "bg-[var(--primary)] text-white shadow-xs"
                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200"
            }`}
          >
            <ArrowDownRight className="w-4 h-4 text-rose-400" />
            Contas a Pagar (Despesas)
          </button>

          <button
            onClick={() => {
              setActiveTab("receivable");
              setStatusFilter("all");
            }}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === "receivable"
                ? "bg-[var(--primary)] text-white shadow-xs"
                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200"
            }`}
          >
            <ArrowUpRight className="w-4 h-4 text-emerald-400" />
            Contas a Receber (Receitas)
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <Filter className="w-3.5 h-3.5 text-slate-400" />
          <span className="font-semibold text-slate-500">Filtrar:</span>
          {["all", "pending", "overdue", "paid"].map((f) => (
            <button
              key={f}
              onClick={() => setStatusFilter(f)}
              className={`px-2.5 py-1 rounded cursor-pointer font-medium ${
                statusFilter === f
                  ? "bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900"
                  : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              {f === "all"
                ? "Todos"
                : f === "pending"
                ? "Pendentes"
                : f === "overdue"
                ? "Vencidos"
                : "Liquidados"}
            </button>
          ))}
        </div>
      </div>

      {/* Tabela de Lançamentos */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900 shadow-xs">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-500 uppercase border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="py-3 px-4">Descrição / Título</th>
              <th className="py-3 px-4">{activeTab === "payable" ? "Fornecedor" : "Cliente"}</th>
              <th className="py-3 px-4">Vencimento</th>
              <th className="py-3 px-4 text-right">Valor Previsto</th>
              <th className="py-3 px-4 text-center">Status</th>
              <th className="py-3 px-4 text-center w-36">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {isLoading ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400">
                  Carregando lançamentos financeiros...
                </td>
              </tr>
            ) : (activeTab === "payable" ? payables : receivables).length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400">
                  Nenhum lançamento encontrado para os filtros selecionados.
                </td>
              </tr>
            ) : activeTab === "payable" ? (
              payables.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                  <td className="py-3.5 px-4 font-semibold text-slate-800 dark:text-slate-100">
                    <div>{p.description}</div>
                    {p.category_name && (
                      <span className="text-[10px] text-slate-400 font-normal">
                        Categoria: {p.category_name}
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 text-xs">
                    {p.supplier_name || <span className="text-slate-400 italic">Despesa Geral</span>}
                  </td>
                  <td className="py-3.5 px-4 text-xs font-mono">
                    <span className={p.status === "overdue" ? "text-rose-500 font-bold" : "text-slate-600 dark:text-slate-400"}>
                      {new Date(p.due_date).toLocaleDateString("pt-BR")}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-right font-extrabold text-slate-800 dark:text-slate-100">
                    {formatCurrency(p.amount_cents)}
                  </td>
                  <td className="py-3.5 px-4 text-center">
                    <Badge
                      variant={
                        p.status === "paid"
                          ? "success"
                          : p.status === "overdue"
                          ? "danger"
                          : "warning"
                      }
                      className="text-[10px]"
                    >
                      {p.status === "paid" ? "Pago" : p.status === "overdue" ? "Vencido" : "Pendente"}
                    </Badge>
                  </td>
                  <td className="py-3.5 px-4 text-center">
                    {p.status !== "paid" ? (
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => handlePay(p.id, p.description)}
                          className="px-2 py-1 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 text-xs font-bold hover:bg-emerald-100 cursor-pointer"
                        >
                          Liquidar
                        </button>
                        <button
                          onClick={() => handleCancel(p.id)}
                          className="text-red-500 hover:text-red-700 p-1 rounded hover:bg-red-50 cursor-pointer text-xs"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <span className="text-[10px] text-slate-400 font-medium">Liquidado</span>
                    )}
                  </td>
                </tr>
              ))
            ) : (
              receivables.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                  <td className="py-3.5 px-4 font-semibold text-slate-800 dark:text-slate-100">
                    {r.description}
                  </td>
                  <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 text-xs">
                    {r.customer_name || <span className="text-slate-400 italic">Cliente Diverso</span>}
                  </td>
                  <td className="py-3.5 px-4 text-xs font-mono">
                    <span className={r.status === "overdue" ? "text-rose-500 font-bold" : "text-slate-600 dark:text-slate-400"}>
                      {new Date(r.due_date).toLocaleDateString("pt-BR")}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-right font-extrabold text-slate-800 dark:text-slate-100">
                    {formatCurrency(r.amount_cents)}
                  </td>
                  <td className="py-3.5 px-4 text-center">
                    <Badge
                      variant={
                        r.status === "received"
                          ? "success"
                          : r.status === "overdue"
                          ? "danger"
                          : "warning"
                      }
                      className="text-[10px]"
                    >
                      {r.status === "received" ? "Recebido" : r.status === "overdue" ? "Vencido" : "Pendente"}
                    </Badge>
                  </td>
                  <td className="py-3.5 px-4 text-center">
                    {r.status !== "received" ? (
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => handleReceive(r.id, r.description)}
                          className="px-2 py-1 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 text-xs font-bold hover:bg-emerald-100 cursor-pointer"
                        >
                          Receber
                        </button>
                        <button
                          onClick={() => handleCancel(r.id)}
                          className="text-red-500 hover:text-red-700 p-1 rounded hover:bg-red-50 cursor-pointer text-xs"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <span className="text-[10px] text-slate-400 font-medium">Recebido</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* MODAL DE NOVO LANÇAMENTO */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-md w-full p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-4">
              <h3 className="font-bold text-lg text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <DollarSign className="w-5 h-5 text-[var(--primary)]" />
                {activeTab === "payable" ? "Cadastrar Conta a Pagar" : "Cadastrar Conta a Receber"}
              </h3>
              <button onClick={() => setShowModal(false)} className="cursor-pointer text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateEntry} className="flex flex-col gap-3 text-sm">
              <Input
                label="Descrição / Motivo *"
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                placeholder={activeTab === "payable" ? "Ex: Aluguel do Salão ou Conta de Luz" : "Ex: Venda de Mercadoria a Prazo"}
                required
                autoFocus
              />

              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Valor (R$) *"
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                  placeholder="0,00"
                  required
                />
                <Input
                  label="Data de Vencimento *"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  required
                />
              </div>

              {activeTab === "payable" ? (
                <>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Fornecedor (Opcional)
                    </label>
                    <select
                      value={partnerId}
                      onChange={(e) => setPartnerId(e.target.value)}
                      className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
                    >
                      <option value="">Nenhum / Despesa Geral</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Plano de Contas / Categoria
                    </label>
                    <select
                      value={catId}
                      onChange={(e) => setCatId(e.target.value)}
                      className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
                    >
                      <option value="">Selecione categoria...</option>
                      {categories.filter((c) => c.category_type === "expense").map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Cliente (Opcional)
                  </label>
                  <select
                    value={partnerId}
                    onChange={(e) => setPartnerId(e.target.value)}
                    className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
                  >
                    <option value="">Nenhum / Cliente Diverso</option>
                    {customers.map((c) => (
                      <option key={c.id.toString()} value={c.id.toString()}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <Input
                label="Observações Adicionais"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Detalhes sobre o lançamento..."
              />

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-100 dark:border-slate-800 mt-2">
                <Button type="button" variant="outline" onClick={() => setShowModal(false)}>
                  Cancelar
                </Button>
                <Button type="submit" className="font-bold">
                  Confirmar Lançamento
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
