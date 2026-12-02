import { useState } from "react";
import { WhiteLabelProvider } from "./white-label/WhiteLabelContext";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import { Navbar } from "./design-system/components/Navbar";
import { Sidebar, NavItemKey } from "./design-system/components/Sidebar";
import { DashboardModule } from "./modules/dashboard/DashboardModule";
import { PosModule } from "./modules/pos/PosModule";
import { ProductsModule } from "./modules/products/ProductsModule";
import { InventoryModule } from "./modules/inventory/InventoryModule";
import { PurchasesModule } from "./modules/purchases/PurchasesModule";
import { SuppliersModule } from "./modules/suppliers/SuppliersModule";
import { CustomersModule } from "./modules/customers/CustomersModule";
import { FinancialModule } from "./modules/financial/FinancialModule";
import { ReportsModule } from "./modules/reports/ReportsModule";
import { BackupModule } from "./modules/backup/BackupModule";
import { SyncModule } from "./modules/sync/SyncModule";
import { LicenseModule } from "./modules/license/LicenseModule";
import { UsersModule } from "./modules/users/UsersModule";
import { SettingsModule } from "./modules/settings/SettingsModule";
import { AuditModule } from "./modules/audit/AuditModule";
import { LoginView } from "./modules/auth/LoginView";
import { LockScreen } from "./modules/auth/LockScreen";
import { FirstAccessWizard } from "./modules/onboarding/FirstAccessWizard";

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
