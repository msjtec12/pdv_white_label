import React, { useState, useEffect } from "react";
import { 
  Users, 
  UserPlus, 
  ShieldCheck, 
  Check, 
  X,
  Search
} from "lucide-react";
import { Card } from "../../design-system/components/Card";
import { Button } from "../../design-system/components/Button";
import { Input } from "../../design-system/components/Input";
import { Badge } from "../../design-system/components/Badge";
import { 
  UserProfile, 
  listUsersIpc, 
  createUserIpc, 
  updateUserIpc 
} from "../../services/auth";

export const ALL_PERMISSIONS = [
  { key: "pos.apply_discount", label: "Aplicar Descontos no Caixa" },
  { key: "pos.cancel_item", label: "Cancelar Item na Venda" },
  { key: "pos.cancel_sale", label: "Cancelar Venda Finalizada" },
  { key: "pos.bleed_cash", label: "Realizar Sangria de Caixa" },
  { key: "pos.supply_cash", label: "Realizar Suprimento de Caixa" },
  { key: "inventory.adjust", label: "Ajustar Saldo de Estoque" },
  { key: "inventory.view_cost", label: "Visualizar Preços de Custo" },
  { key: "financial.view_profit", label: "Visualizar Lucro e Margens" },
  { key: "users.manage", label: "Gerenciar Usuários e Permissões" },
  { key: "settings.manage", label: "Alterar Configurações White Label" },
];

export const UsersModule: React.FC = () => {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [search, setSearch] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);

  // Form states
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"admin" | "manager" | "cashier" | "operator">("cashier");
  const [pinCode, setPinCode] = useState("");
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([
    "pos.apply_discount",
    "pos.cancel_item",
  ]);
  const [isActive, setIsActive] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadUsers = async () => {
    try {
      const data = await listUsersIpc();
      setUsers(data);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const handleOpenCreate = () => {
    setEditingUser(null);
    setName("");
    setUsername("");
    setPassword("");
    setRole("cashier");
    setPinCode("");
    setSelectedPermissions(["pos.apply_discount", "pos.cancel_item"]);
    setIsActive(true);
    setShowModal(true);
  };

  const handleOpenEdit = (user: UserProfile) => {
    setEditingUser(user);
    setName(user.name);
    setUsername(user.username);
    setPassword("");
    setRole(user.role);
    setPinCode(user.pin_code || "");
    setSelectedPermissions(user.permissions);
    setIsActive(user.active);
    setShowModal(true);
  };

  const togglePermission = (key: string) => {
    setSelectedPermissions((prev) =>
      prev.includes(key) ? prev.filter((p) => p !== key) : [...prev, key]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setFeedback(null);

    try {
      if (editingUser) {
        await updateUserIpc({
          id: editingUser.id,
          name,
          role,
          pin_code: pinCode || undefined,
          password: password || undefined,
          active: isActive,
          permissions: selectedPermissions,
        });
        setFeedback("Usuário e permissões atualizados com sucesso!");
      } else {
        await createUserIpc({
          name,
          username,
          password: password || "123456",
          role,
          pin_code: pinCode || undefined,
          permissions: selectedPermissions,
        });
        setFeedback("Novo usuário cadastrado com sucesso!");
      }

      await loadUsers();
      setShowModal(false);
      setTimeout(() => setFeedback(null), 3000);
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : "Erro ao salvar usuário");
    } finally {
      setIsSaving(false);
    }
  };

  const filteredUsers = users.filter(
    (u) =>
      u.name.toLowerCase().includes(search.toLowerCase()) ||
      u.username.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="p-8 max-w-7xl mx-auto flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2.5">
            <Users className="w-6 h-6 text-[var(--primary)]" />
            Controle de Usuários & Permissões (RBAC)
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Gerenciamento local de operadores, gerentes, senhas criptografadas e PINs de liberação rápida.
          </p>
        </div>
        <Button onClick={handleOpenCreate} className="gap-2">
          <UserPlus className="w-4 h-4" /> Novo Operador
        </Button>
      </div>

      {feedback && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs rounded-lg flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-600" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Lista de Usuários */}
      <Card>
        <div className="mb-4 flex items-center justify-between">
          <div className="relative w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome ou usuário..."
              className="pl-9 h-10"
            />
          </div>
          <span className="text-xs text-slate-400">
            Total: <strong>{filteredUsers.length}</strong> usuários cadastrados
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-400 uppercase border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 px-4">Usuário</th>
                <th className="py-3 px-4">Papel (Role)</th>
                <th className="py-3 px-4">PIN Caixa</th>
                <th className="py-3 px-4">Permissões</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredUsers.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-800 dark:text-slate-100">{u.name}</div>
                    <div className="text-xs text-slate-400">@{u.username}</div>
                  </td>
                  <td className="py-3 px-4">
                    <Badge variant={u.role === "admin" ? "default" : u.role === "manager" ? "warning" : "neutral"}>
                      {u.role.toUpperCase()}
                    </Badge>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-400">
                    {u.pin_code ? "••••" : "Sem PIN"}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-500">
                    {u.role === "admin" ? (
                      <span className="text-emerald-600 font-semibold">Acesso Total (Admin)</span>
                    ) : (
                      <span>{u.permissions.length} permissões concedidas</span>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <Badge variant={u.active ? "success" : "danger"}>
                      {u.active ? "Ativo" : "Inativo"}
                    </Badge>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <Button variant="outline" size="sm" onClick={() => handleOpenEdit(u)}>
                      Editar
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Modal de Criação / Edição de Usuário */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-2xl w-full p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-4">
              <h3 className="font-bold text-lg text-slate-800 dark:text-slate-100">
                {editingUser ? "Editar Operador" : "Cadastrar Novo Operador"}
              </h3>
              <button
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex flex-col gap-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Input
                  label="Nome Completo *"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: João da Silva"
                  required
                />
                <Input
                  label="Nome de Usuário (Login) *"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Ex: joao.silva"
                  disabled={!!editingUser}
                  required
                />
                <Input
                  label={editingUser ? "Nova Senha (deixe em branco para manter)" : "Senha *"}
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={editingUser ? "••••••••" : "Mínimo 6 caracteres"}
                  required={!editingUser}
                />
                <Input
                  label="PIN de Liberação Rápida (4 a 6 dígitos)"
                  type="password"
                  maxLength={6}
                  value={pinCode}
                  onChange={(e) => setPinCode(e.target.value)}
                  placeholder="Ex: 1234"
                />

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Papel de Acesso (Role) *
                  </label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as any)}
                    className="h-10 px-3 rounded-[var(--radius)] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  >
                    <option value="cashier">Caixa (Operador Padrão)</option>
                    <option value="manager">Gerente (Autorizações e Estoque)</option>
                    <option value="operator">Operador (Apenas Consulta)</option>
                    <option value="admin">Administrador (Total)</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5 justify-end">
                  <label className="flex items-center gap-2 cursor-pointer text-sm font-medium text-slate-700 dark:text-slate-300 pt-5">
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => setIsActive(e.target.checked)}
                      className="w-4 h-4 rounded text-[var(--primary)]"
                    />
                    <span>Usuário Ativo para Login</span>
                  </label>
                </div>
              </div>

              {/* Matriz de Permissões Granulares */}
              <div className="mt-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2.5 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[var(--primary)]" />
                  Permissões Granulares do Usuário
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {ALL_PERMISSIONS.map((perm) => (
                    <label
                      key={perm.key}
                      className="flex items-center gap-2 p-2 rounded border border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={role === "admin" || selectedPermissions.includes(perm.key)}
                        disabled={role === "admin"}
                        onChange={() => togglePermission(perm.key)}
                        className="w-4 h-4 rounded text-[var(--primary)]"
                      />
                      <span className="text-slate-700 dark:text-slate-300">{perm.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-100 dark:border-slate-800">
                <Button type="button" variant="outline" onClick={() => setShowModal(false)}>
                  Cancelar
                </Button>
                <Button type="submit" isLoading={isSaving}>
                  {editingUser ? "Salvar Alterações" : "Criar Usuário"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
