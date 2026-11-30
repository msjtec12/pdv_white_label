import React from "react";
import { Clock, CheckCircle2 } from "lucide-react";
import { Card } from "../../design-system/components/Card";
import { Badge } from "../../design-system/components/Badge";

interface PlaceholderModuleProps {
  moduleName: string;
  plannedPhase: string;
  description: string;
  features: string[];
}

export const PlaceholderModule: React.FC<PlaceholderModuleProps> = ({
  moduleName,
  plannedPhase,
  description,
  features,
}) => {
  return (
    <div className="p-8 max-w-4xl mx-auto flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100">{moduleName}</h2>
          <p className="text-sm text-slate-500 mt-1">{description}</p>
        </div>
        <Badge variant="warning">{plannedPhase}</Badge>
      </div>

      <Card title="Status do Módulo" subtitle="Em conformidade com as diretrizes do Konnexy PDV Core (Sem simulação)">
        <div className="p-4 bg-amber-50 dark:bg-amber-950/20 rounded-lg border border-amber-200 dark:border-amber-800/40 text-amber-800 dark:text-amber-300 text-sm flex items-start gap-3">
          <Clock className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Módulo Planejado para Implementação Progressiva</p>
            <p className="text-xs mt-1 text-amber-700 dark:text-amber-400">
              A arquitetura base, modelagem de banco de dados e contratos de API para este módulo já foram definidos nas migrations SQL locais. O desenvolvimento da interface de usuário e regras de negócio está reservado para a fase correspondente no ROADMAP.md.
            </p>
          </div>
        </div>

        <div className="mt-6">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">
            Recursos Previstos nas Próximas Fases
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {features.map((feature, idx) => (
              <div key={idx} className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                <CheckCircle2 className="w-4 h-4 text-slate-400 shrink-0" />
                <span>{feature}</span>
              </div>
            ))}
          </div>
        </div>
      </Card>
    </div>
  );
};
