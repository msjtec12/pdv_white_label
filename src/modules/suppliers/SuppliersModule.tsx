import React, { useState, useEffect } from "react";
import { 
  Truck, 
  Search, 
  Plus, 
  Trash2, 
  Phone, 
  Mail, 
  MapPin, 
  AlertCircle, 
  Check, 
  X
} from "lucide-react";
import { Button } from "../../design-system/components/Button";
import { Input } from "../../design-system/components/Input";
import { Badge } from "../../design-system/components/Badge";
import { 
  Supplier, 
  listSuppliersIpc, 
  createSupplierIpc, 
  deleteSupplierIpc, 
  CreateSupplierPayload 
} from "../../services/suppliers";

export const SuppliersModule: React.FC = () => {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [showModal, setShowModal] = useState(false);
  const [newSup, setNewSup] = useState<CreateSupplierPayload>({
    name: "",
    company_name: "",
    cnpj: "",
    contact_name: "",
    email: "",
    phone: "",
    address: "",
    notes: "",
  });

  const loadSuppliers = async () => {
    setIsLoading(true);
    try {
      const data = await listSuppliersIpc(searchTerm);
      setSuppliers(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar fornecedores");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      loadSuppliers();
    }, 250);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await createSupplierIpc(newSup);
      setShowModal(false);
      setNewSup({ name: "", company_name: "", cnpj: "", contact_name: "", email: "", phone: "", address: "", notes: "" });
      setFeedback("Fornecedor cadastrado com sucesso!");
      setTimeout(() => setFeedback(null), 3000);
      loadSuppliers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao cadastrar fornecedor");
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Deseja realmente desativar o fornecedor "${name}"?`)) return;
    try {
      await deleteSupplierIpc(id);
      setFeedback("Fornecedor removido com sucesso!");
      setTimeout(() => setFeedback(null), 3000);
      loadSuppliers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao excluir fornecedor");
    }
  };

  return (
    <div className="p-8 flex flex-col gap-6 max-w-7xl mx-auto select-none">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-2.5">
            <Truck className="w-7 h-7 text-[var(--primary)]" />
            Fornecedores & Parceiros Comerciais
          </h1>
          <p className="text-sm text-slate-500">
            Cadastre distribuidores, fabricantes e parceiros para entrada de notas fiscais e compras.
          </p>
        </div>

        <Button onClick={() => setShowModal(true)} className="gap-2 font-bold shrink-0">
          <Plus className="w-4 h-4" /> Novo Fornecedor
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

      <div className="flex items-center gap-3 bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar por razão social, nome fantasia ou CNPJ..."
            className="pl-9"
          />
        </div>
        <span className="text-xs text-slate-400 font-medium whitespace-nowrap">
          {suppliers.length} fornecedor(es)
        </span>
      </div>

      <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900 shadow-xs">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-500 uppercase border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="py-3 px-4">Razão Social / Nome Fantasia</th>
              <th className="py-3 px-4">CNPJ</th>
              <th className="py-3 px-4">Representante / Contato</th>
              <th className="py-3 px-4">Contatos</th>
              <th className="py-3 px-4 text-center">Status</th>
              <th className="py-3 px-4 text-center w-24">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {isLoading ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400">
                  Carregando lista de fornecedores...
                </td>
              </tr>
            ) : suppliers.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400">
                  Nenhum fornecedor cadastrado. Clique em "Novo Fornecedor" para iniciar.
                </td>
              </tr>
            ) : (
              suppliers.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                  <td className="py-3.5 px-4 font-semibold text-slate-800 dark:text-slate-100">
                    <div>{s.name}</div>
                    {s.company_name && (
                      <div className="text-[11px] text-slate-400 font-normal">
                        {s.company_name}
                      </div>
                    )}
                    {s.address && (
                      <div className="text-[10px] text-slate-400 flex items-center gap-1 font-normal mt-0.5">
                        <MapPin className="w-3 h-3 text-slate-300" /> {s.address}
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 font-mono text-xs">
                    {s.cnpj || <span className="text-slate-400 italic">Não informado</span>}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-700 dark:text-slate-300">
                    {s.contact_name || <span className="text-slate-400 italic">Geral</span>}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-400">
                    <div className="flex flex-col gap-0.5">
                      {s.phone && (
                        <span className="flex items-center gap-1">
                          <Phone className="w-3 h-3 text-slate-400" /> {s.phone}
                        </span>
                      )}
                      {s.email && (
                        <span className="flex items-center gap-1">
                          <Mail className="w-3 h-3 text-slate-400" /> {s.email}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-center">
                    <Badge variant={s.active ? "success" : "neutral"} className="text-[10px]">
                      {s.active ? "Ativo" : "Inativo"}
                    </Badge>
                  </td>
                  <td className="py-3.5 px-4 text-center">
                    <button
                      onClick={() => handleDelete(s.id, s.name)}
                      className="text-red-500 hover:text-red-700 p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                      title="Desativar fornecedor"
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

      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-lg w-full p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-4">
              <h3 className="font-bold text-lg text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <Truck className="w-5 h-5 text-[var(--primary)]" />
                Cadastrar Fornecedor
              </h3>
              <button onClick={() => setShowModal(false)} className="cursor-pointer text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSupplier} className="flex flex-col gap-3 text-sm">
              <Input
                label="Razão Social ou Nome Fantasia *"
                value={newSup.name}
                onChange={(e) => setNewSup({ ...newSup, name: e.target.value })}
                placeholder="Ex: Distribuidora Alvorada de Alimentos"
                required
                autoFocus
              />

              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="CNPJ"
                  value={newSup.cnpj || ""}
                  onChange={(e) => setNewSup({ ...newSup, cnpj: e.target.value })}
                  placeholder="00.000.000/0001-00"
                />
                <Input
                  label="Nome do Vendedor / Representante"
                  value={newSup.contact_name || ""}
                  onChange={(e) => setNewSup({ ...newSup, contact_name: e.target.value })}
                  placeholder="Ex: Carlos Oliveira"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Telefone / Pedidos"
                  value={newSup.phone || ""}
                  onChange={(e) => setNewSup({ ...newSup, phone: e.target.value })}
                  placeholder="(11) 3333-3333"
                />
                <Input
                  label="E-mail Comercial"
                  type="email"
                  value={newSup.email || ""}
                  onChange={(e) => setNewSup({ ...newSup, email: e.target.value })}
                  placeholder="pedidos@fornecedor.com"
                />
              </div>

              <Input
                label="Endereço / Centro de Distribuição"
                value={newSup.address || ""}
                onChange={(e) => setNewSup({ ...newSup, address: e.target.value })}
                placeholder="Logradouro, Bairro, Cidade - UF"
              />

              <Input
                label="Condições Comerciais / Observações"
                value={newSup.notes || ""}
                onChange={(e) => setNewSup({ ...newSup, notes: e.target.value })}
                placeholder="Prazo padrão (ex: 28 dias), pedido mínimo, etc."
              />

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-100 dark:border-slate-800 mt-2">
                <Button type="button" variant="outline" onClick={() => setShowModal(false)}>
                  Cancelar
                </Button>
                <Button type="submit" className="font-bold">
                  Salvar Fornecedor
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
