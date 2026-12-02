import { useState, lazy, Suspense } from "react";
import { WhiteLabelProvider } from "./white-label/WhiteLabelContext";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import { Navbar } from "./design-system/components/Navbar";
import { Sidebar, NavItemKey } from "./design-system/components/Sidebar";
import { DashboardModule } from "./modules/dashboard/DashboardModule";
import { PosModule } from "./modules/pos/PosModule";
import { LoginView } from "./modules/auth/LoginView";
import { LockScreen } from "./modules/auth/LockScreen";
import { FirstAccessWizard } from "./modules/onboarding/FirstAccessWizard";

// Lazy loading dos módulos secundários (P2 Performance — code splitting automático)
const ProductsModule = lazy(() =>
  import("./modules/products/ProductsModule").then((m) => ({ default: m.ProductsModule }))
);
const InventoryModule = lazy(() =>
  import("./modules/inventory/InventoryModule").then((m) => ({ default: m.InventoryModule }))
);
const PurchasesModule = lazy(() =>
  import("./modules/purchases/PurchasesModule").then((m) => ({ default: m.PurchasesModule }))
);
const SuppliersModule = lazy(() =>
  import("./modules/suppliers/SuppliersModule").then((m) => ({ default: m.SuppliersModule }))
);
const CustomersModule = lazy(() =>
  import("./modules/customers/CustomersModule").then((m) => ({ default: m.CustomersModule }))
);
const FinancialModule = lazy(() =>
  import("./modules/financial/FinancialModule").then((m) => ({ default: m.FinancialModule }))
);
const ReportsModule = lazy(() =>
  import("./modules/reports/ReportsModule").then((m) => ({ default: m.ReportsModule }))
);
const BackupModule = lazy(() =>
  import("./modules/backup/BackupModule").then((m) => ({ default: m.BackupModule }))
);
const SyncModule = lazy(() =>
  import("./modules/sync/SyncModule").then((m) => ({ default: m.SyncModule }))
);
const LicenseModule = lazy(() =>
  import("./modules/license/LicenseModule").then((m) => ({ default: m.LicenseModule }))
);
const UsersModule = lazy(() =>
  import("./modules/users/UsersModule").then((m) => ({ default: m.UsersModule }))
);
const SettingsModule = lazy(() =>
  import("./modules/settings/SettingsModule").then((m) => ({ default: m.SettingsModule }))
);
const AuditModule = lazy(() =>
  import("./modules/audit/AuditModule").then((m) => ({ default: m.AuditModule }))
);

const ModuleFallback = () => (
  <div className="p-8 flex items-center justify-center text-sm text-slate-400">
    Carregando módulo...
  </div>
);

export function AppContent() {
  const { isAuthenticated, isLocked, isLoadingAuth, setupStatus } = useAuth();
  const [currentTab, setCurrentTab] = useState<NavItemKey>("dashboard");

  if (isLoadingAuth) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-300 text-sm">
        Inicializando ambiente seguro do Konnexy PDV...
      </div>
    );
  }

  // Instalações comerciais novas exigem o Assistente de Primeiro Acesso antes do login
  if (setupStatus?.requires_initial_setup) {
    return <FirstAccessWizard />;
  }

  // Se o usuário não estiver autenticado, exibe a tela de login
  if (!isAuthenticated) {
    return <LoginView />;
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col font-sans transition-colors relative">
      {/* Se o terminal estiver bloqueado, exibe tela de desbloqueio por PIN */}
      {isLocked && <LockScreen />}

      <Navbar />
      <div className="flex-1 flex overflow-hidden">
        <Sidebar currentTab={currentTab} onSelectTab={setCurrentTab} />
        <main className="flex-1 overflow-y-auto bg-slate-100/60 dark:bg-slate-950">
          {currentTab === "dashboard" && <DashboardModule />}
          {currentTab === "pos" && <PosModule />}
          <Suspense fallback={<ModuleFallback />}>
            {currentTab === "products" && <ProductsModule />}
            {currentTab === "inventory" && <InventoryModule />}
            {currentTab === "purchases" && <PurchasesModule />}
            {currentTab === "suppliers" && <SuppliersModule />}
            {currentTab === "customers" && <CustomersModule />}
            {currentTab === "financial" && <FinancialModule />}
            {currentTab === "reports" && <ReportsModule />}
            {currentTab === "backup" && <BackupModule />}
            {currentTab === "sync" && <SyncModule />}
            {currentTab === "license" && <LicenseModule />}
            {currentTab === "users" && <UsersModule />}
            {currentTab === "settings" && <SettingsModule />}
            {currentTab === "audit" && <AuditModule />}
          </Suspense>
        </main>
      </div>
    </div>
  );
}

export function App() {
  return (
    <WhiteLabelProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </WhiteLabelProvider>
  );
}

export default App;
