import React, { useEffect, useState } from "react";
import { 
  Database, 
  Palette, 
  ShieldCheck, 
  Coins 
} from "lucide-react";
import { Card } from "../../design-system/components/Card";
import { Badge } from "../../design-system/components/Badge";
import { useWhiteLabel } from "../../white-label/WhiteLabelContext";
import { fetchSystemStatus, SystemStatus } from "../../services/ipc";
import { formatCurrency } from "../../core/money";

export const DashboardModule: React.FC = () => {
  const { config } = useWhiteLabel();
  const [status, setStatus] = useState<SystemStatus | null>(null);

  useEffect(() => {
    fetchSystemStatus().then(setStatus).catch(console.error);
  }, []);

  return (
    <div className="p-8 max-w-7xl mx-auto flex flex-col gap-6">
      {/* Cabeçalho */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-800 dark:text-slate-100">
            Painel Geral do Sistema
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Visão consolidada de integridade técnica, persistência e configuração de marca.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="success">Fase 1 Concluída</Badge>
          <Badge variant="neutral">Ambiente Operacional</Badge>
        </div>
      </div>

      {/* Grid de Cards de Métricas / Status */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs text-slate-400 font-medium uppercase tracking-wider">Persistência</span>
              <h4 className="text-xl font-bold text-slate-800 dark:text-slate-100 mt-1">SQLite Local</h4>
            </div>
            <div className="w-10 h-10 rounded-full bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
              <Database className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
            <span>Versão: {status?.sqlite_version || "Carregando..."}</span>
            <span className="text-emerald-600 font-semibold">Modo WAL</span>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs text-slate-400 font-medium uppercase tracking-wider">Branding Ativo</span>
              <h4 className="text-xl font-bold text-slate-800 dark:text-slate-100 mt-1 truncate max-w-[140px]">
                {config?.appName || "Konnexy Core"}
              </h4>
            </div>
            <div className="w-10 h-10 rounded-full bg-[var(--primary)]/10 text-[var(--primary)] flex items-center justify-center">
              <Palette className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
            <span className="flex items-center gap-1.5">
              Cor Primária: 
              <span 
                className="w-3 h-3 rounded-full inline-block border border-slate-300" 
                style={{ backgroundColor: config?.theme.primaryColor }}
              />
            </span>
            <span className="font-semibold text-slate-700 dark:text-slate-300">{config?.brandId}</span>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs text-slate-400 font-medium uppercase tracking-wider">Segurança Financeira</span>
              <h4 className="text-xl font-bold text-slate-800 dark:text-slate-100 mt-1">Centavos Inteiros</h4>
            </div>
            <div className="w-10 h-10 rounded-full bg-sky-500/10 text-sky-600 flex items-center justify-center">
              <Coins className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
            <span>Precisão: Zero Float</span>
            <span className="text-sky-600 font-semibold">{formatCurrency(1990)} = 1990 cts</span>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs text-slate-400 font-medium uppercase tracking-wider">Arquitetura</span>
              <h4 className="text-xl font-bold text-slate-800 dark:text-slate-100 mt-1">Tauri 2 + Rust</h4>
            </div>
            <div className="w-10 h-10 rounded-full bg-indigo-500/10 text-indigo-600 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
            <span>SO: {status?.os || "Windows"}</span>
            <span className="text-indigo-600 font-semibold">Offline-First</span>
          </div>
        </Card>
      </div>

      {/* Seção Informativa de Arquitetura e Configuração da Instalação */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card 
          className="lg:col-span-2"
          title="Dados Cadastrais da Instalação (White Label)" 
          subtitle="Informações ativas no banco de dados local para comprovantes e relatórios"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-lg">
              <span className="text-xs text-slate-400">Razão Social:</span>
              <p className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5">{config?.companyName}</p>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-lg">
              <span className="text-xs text-slate-400">Nome Fantasia:</span>
              <p className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5">{config?.tradeName}</p>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-lg">
              <span className="text-xs text-slate-400">CNPJ:</span>
              <p className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5">{config?.cnpj}</p>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-lg">
              <span className="text-xs text-slate-400">Contato & E-mail:</span>
              <p className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5">{config?.phone} — {config?.email}</p>
            </div>
          </div>
        </Card>

        <Card 
          title="Módulos Habilitados" 
          subtitle="Flags ativas para este distribuidor/cliente"
        >
          <div className="flex flex-col gap-2">
            {config?.modules &&
              Object.entries(config.modules).map(([mod, enabled]) => (
                <div key={mod} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-none">
                  <span className="capitalize text-slate-700 dark:text-slate-300 font-medium">{mod}</span>
                  <Badge variant={enabled ? "success" : "neutral"}>
                    {enabled ? "Ativo" : "Desabilitado"}
                  </Badge>
                </div>
              ))}
          </div>
        </Card>
      </div>
    </div>
  );
};
