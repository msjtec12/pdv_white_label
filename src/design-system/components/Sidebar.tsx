import React from "react";
import { 
  LayoutDashboard, 
  ShoppingCart, 
  Package, 
  Settings, 
  ShieldAlert,
  Boxes,
  Users,
  BadgeDollarSign,
  Truck,
  ShoppingBag,
  BarChart3,
  HardDrive,
  Cloud,
  Key
} from "lucide-react";
import { useWhiteLabel } from "../../white-label/WhiteLabelContext";
import { useAuth } from "../../auth/AuthContext";

export type NavItemKey = 
  | "dashboard" 
  | "pos" 
  | "products" 
  | "inventory" 
  | "purchases"
  | "suppliers"
  | "customers" 
  | "financial" 
  | "reports" 
  | "backup"
  | "sync"
  | "license"
  | "users" 
  | "audit" 
  | "settings";

interface SidebarProps {
  currentTab: NavItemKey;
  onSelectTab: (tab: NavItemKey) => void;
}

interface NavItemDef {
  key: NavItemKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  enabled: boolean;
  badge?: string;
}

export const Sidebar: React.FC<SidebarProps> = ({ currentTab, onSelectTab }) => {
  const { config } = useWhiteLabel();
  const { currentUser, hasPermission } = useAuth();
  const modules = config?.modules;

  const navItems: NavItemDef[] = [
    { key: "dashboard" as NavItemKey, label: "Dashboard", icon: LayoutDashboard, enabled: modules?.dashboard ?? true },
    { key: "pos" as NavItemKey, label: "Frente de Caixa (PDV)", icon: ShoppingCart, enabled: modules?.pos ?? true },
    { key: "products" as NavItemKey, label: "Produtos & Variantes", icon: Package, enabled: modules?.products ?? true },
    { key: "inventory" as NavItemKey, label: "Estoque & Inventário", icon: Boxes, enabled: modules?.inventory ?? true },
    { key: "purchases" as NavItemKey, label: "Compras & Entrada NF", icon: ShoppingBag, enabled: true },
    { key: "suppliers" as NavItemKey, label: "Fornecedores", icon: Truck, enabled: true },
    { key: "customers" as NavItemKey, label: "Clientes & CRM", icon: Users, enabled: modules?.customers ?? true },
    { key: "financial" as NavItemKey, label: "Financeiro & Contas", icon: BadgeDollarSign, enabled: modules?.financial ?? true },
    { key: "reports" as NavItemKey, label: "Relatórios & Curva ABC", icon: BarChart3, enabled: true },
    { key: "backup" as NavItemKey, label: "Backup & Restauração", icon: HardDrive, enabled: true },
    { key: "sync" as NavItemKey, label: "Sincronização & Fila", icon: Cloud, enabled: true },
    { key: "license" as NavItemKey, label: "Licença & Terminal", icon: Key, enabled: true },
    { 
      key: "users" as NavItemKey, 
      label: "Operadores & RBAC", 
      icon: Users, 
      enabled: currentUser?.role === "admin" || hasPermission("users.manage") 
    },
    { key: "audit" as NavItemKey, label: "Auditoria", icon: ShieldAlert, enabled: modules?.audit ?? true },
    { key: "settings" as NavItemKey, label: "White Label & Ajustes", icon: Settings, enabled: modules?.settings ?? true },
  ];

  return (
    <aside className="w-64 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-between p-3 select-none">
      <nav className="flex flex-col gap-1">
        <div className="px-3 py-2 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
          Módulos Comerciais
        </div>
        {navItems.map((item) => {
          if (!item.enabled) return null;
          const Icon = item.icon;
          const isActive = currentTab === item.key;

          return (
            <button
              key={item.key}
              onClick={() => onSelectTab(item.key)}
              className={`flex items-center justify-between w-full px-3 py-2.5 rounded-[var(--radius)] text-sm font-medium transition-all cursor-pointer ${
                isActive
                  ? "bg-[var(--primary)] text-white shadow-xs font-semibold"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              <div className="flex items-center gap-3">
                <Icon className={`w-4 h-4 ${isActive ? "text-white" : "text-slate-400"}`} />
                <span>{item.label}</span>
              </div>
              {item.badge && !isActive && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-100 dark:border-slate-800">
        <div className="text-[11px] text-slate-400 text-center">
          Persistência: <span className="font-semibold text-slate-600 dark:text-slate-300">SQLite Local WAL</span>
        </div>
      </div>
    </aside>
  );
};
