import React, { useState, useEffect } from "react";
import { 
  Users, 
  Search, 
  Plus, 
  Award, 
  Trash2, 
  Phone, 
  Mail, 
  MapPin, 
  AlertCircle, 
  Check, 
  X,
  CreditCard
} from "lucide-react";
import { Button } from "../../design-system/components/Button";
import { Input } from "../../design-system/components/Input";
import { formatCurrency } from "../../core/money";
import { 
  Customer, 
  listCustomersIpc, 
  createCustomerIpc, 
  deleteCustomerIpc, 
  adjustLoyaltyPointsIpc,
  CreateCustomerPayload 
} from "../../services/customers";

export const CustomersModule: React.FC = () => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Modal Novo Cliente
  const [showModal, setShowModal] = useState(false);
  const [newCust, setNewCust] = useState<CreateCustomerPayload>({
    name: "",
    cpf_cnpj: "",
    email: "",
    phone: "",
    address: "",
    notes: "",
  });

  // Modal Pontos Fidelidade
  const [pointsModalCustomer, setPointsModalCustomer] = useState<Customer | null>(null);
  const [pointsDelta, setPointsDelta] = useState<string>("10");

  const loadCustomers = async () => {
    setIsLoading(true);
    try {
      const data = await listCustomersIpc(searchTerm);
      setCustomers(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar clientes");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      loadCustomers();
    }, 250);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await createCustomerIpc(newCust);
      setShowModal(false);
      setNewCust({ name: "", cpf_cnpj: "", email: "", phone: "", address: "", notes: "" });
      setFeedback("Cliente cadastrado com sucesso!");
      setTimeout(() => setFeedback(null), 3000);
      loadCustomers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao cadastrar cliente");
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Deseja realmente remover o cliente "${name}"?`)) return;
    try {
      await deleteCustomerIpc(id);
      setFeedback("Cliente removido com sucesso!");
      setTimeout(() => setFeedback(null), 3000);
      loadCustomers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao excluir cliente");
    }
  };

  const handleAdjustPoints = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pointsModalCustomer) return;
    const delta = parseInt(pointsDelta, 10);
    if (isNaN(delta)) return;

    try {
      await adjustLoyaltyPointsIpc(pointsModalCustomer.id.toString(), delta);
      setPointsModalCustomer(null);
      setFeedback("Pontos de fidelidade atualizados!");
      setTimeout(() => setFeedback(null), 3000);
      loadCustomers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao ajustar pontos");
    }
  };

  return (
    <div className="p-8 flex flex-col gap-6 max-w-7xl mx-auto select-none">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-2.5">
            <Users className="w-7 h-7 text-[var(--primary)]" />
            CRM & Fidelização de Clientes
          </h1>
          <p className="text-sm text-slate-500">
            Gerencie o cadastro de clientes, histórico de compras, crédito em loja e pontuação de fidelidade.
          </p>
        </div>

        <Button onClick={() => setShowModal(true)} className="gap-2 font-bold shrink-0">
          <Plus className="w-4 h-4" /> Novo Cliente
        </Button>
      </div>

      {/* Feedback e Alertas */}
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

      {/* Barra de Pesquisa */}
      <div className="flex items-center gap-3 bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar por nome, CPF/CNPJ ou telefone..."
            className="pl-9"
          />
        </div>
        <span className="text-xs text-slate-400 font-medium whitespace-nowrap">
          {customers.length} cliente(s)
        </span>
      </div>

      {/* Tabela de Clientes */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900 shadow-xs">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-500 uppercase border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="py-3 px-4">Nome do Cliente</th>
              <th className="py-3 px-4">Documento / CPF</th>
              <th className="py-3 px-4">Contatos</th>
              <th className="py-3 px-4 text-center">Fidelidade</th>
              <th className="py-3 px-4 text-right">Crédito em Loja</th>
              <th className="py-3 px-4 text-center w-28">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {isLoading ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400">
                  Carregando carteira de clientes...
                </td>
              </tr>
            ) : customers.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400">
                  Nenhum cliente encontrado. Clique em "Novo Cliente" para cadastrar.
                </td>
              </tr>
            ) : (
              customers.map((c) => (
                <tr key={c.id.toString()} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                  <td className="py-3.5 px-4 font-semibold text-slate-800 dark:text-slate-100">
                    <div>{c.name}</div>
                    {c.address && (
                      <div className="text-[11px] text-slate-400 flex items-center gap-1 font-normal mt-0.5">
                        <MapPin className="w-3 h-3 text-slate-300" /> {c.address}
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 font-mono text-xs">
                    {c.cpf_cnpj || <span className="text-slate-400 italic">Não informado</span>}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-400">
                    <div className="flex flex-col gap-0.5">
                      {c.phone && (
                        <span className="flex items-center gap-1">
                          <Phone className="w-3 h-3 text-slate-400" /> {c.phone}
                        </span>
                      )}
                      {c.email && (
                        <span className="flex items-center gap-1">
                          <Mail className="w-3 h-3 text-slate-400" /> {c.email}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-center">
                    <button
                      onClick={() => setPointsModalCustomer(c)}
                      className="cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400 text-xs font-bold hover:bg-amber-100 transition-colors"
                      title="Clique para ajustar pontos de fidelidade"
                    >
                      <Award className="w-3.5 h-3.5 text-amber-500" />
                      <span>{c.loyalty_points} pts</span>
                    </button>
                  </td>
                  <td className="py-3.5 px-4 text-right font-bold text-slate-700 dark:text-slate-200">
                    <span className="flex items-center justify-end gap-1">
                      <CreditCard className="w-3.5 h-3.5 text-slate-400" />
                      {formatCurrency(c.credit_balance_cents)}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-center">
                    <button
                      onClick={() => handleDelete(c.id.toString(), c.name)}
                      className="text-red-500 hover:text-red-700 p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                      title="Remover cliente"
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

      {/* MODAL 1: NOVO CLIENTE */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-lg w-full p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-4">
              <h3 className="font-bold text-lg text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <Users className="w-5 h-5 text-[var(--primary)]" />
                Cadastrar Novo Cliente
              </h3>
              <button onClick={() => setShowModal(false)} className="cursor-pointer text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCustomer} className="flex flex-col gap-3 text-sm">
              <Input
                label="Nome Completo *"
                value={newCust.name}
                onChange={(e) => setNewCust({ ...newCust, name: e.target.value })}
                placeholder="Ex: João da Silva"
                required
                autoFocus
              />

              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="CPF ou CNPJ"
                  value={newCust.cpf_cnpj || ""}
                  onChange={(e) => setNewCust({ ...newCust, cpf_cnpj: e.target.value })}
                  placeholder="000.000.000-00"
                />
                <Input
                  label="Telefone / WhatsApp"
                  value={newCust.phone || ""}
                  onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })}
                  placeholder="(11) 99999-9999"
                />
              </div>

              <Input
                label="E-mail"
                type="email"
                value={newCust.email || ""}
                onChange={(e) => setNewCust({ ...newCust, email: e.target.value })}
                placeholder="cliente@email.com"
              />

              <Input
                label="Endereço Completo"
                value={newCust.address || ""}
                onChange={(e) => setNewCust({ ...newCust, address: e.target.value })}
                placeholder="Rua, Número, Bairro, Cidade - UF"
              />

              <Input
                label="Observações / Anotações"
                value={newCust.notes || ""}
                onChange={(e) => setNewCust({ ...newCust, notes: e.target.value })}
                placeholder="Preferências, limite de crédito, etc."
              />

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-100 dark:border-slate-800 mt-2">
                <Button type="button" variant="outline" onClick={() => setShowModal(false)}>
                  Cancelar
                </Button>
                <Button type="submit" className="font-bold">
                  Salvar Cliente
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: AJUSTE DE PONTOS DE FIDELIDADE */}
      {pointsModalCustomer && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-sm w-full p-6">
            <h3 className="font-bold text-base text-slate-800 dark:text-slate-100 flex items-center gap-2 mb-2">
              <Award className="w-5 h-5 text-amber-500" />
              Ajustar Pontos de Fidelidade
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Cliente: <strong>{pointsModalCustomer.name}</strong> (Saldo Atual: {pointsModalCustomer.loyalty_points} pts)
            </p>

            <form onSubmit={handleAdjustPoints} className="flex flex-col gap-3">
              <Input
                label="Variação de Pontos (positivo ou negativo) *"
                type="number"
                value={pointsDelta}
                onChange={(e) => setPointsDelta(e.target.value)}
                placeholder="+10 ou -5"
                required
                autoFocus
              />

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <Button type="button" variant="outline" onClick={() => setPointsModalCustomer(null)}>
                  Cancelar
                </Button>
                <Button type="submit" className="font-bold">
                  Confirmar Pontuação
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
