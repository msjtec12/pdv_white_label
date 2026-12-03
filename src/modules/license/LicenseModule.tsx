import React, { useState, useEffect } from "react";
import { 
  ShieldCheck, 
  Key, 
  Copy, 
  Check, 
  AlertCircle, 
  Laptop, 
  FileCheck2
} from "lucide-react";
import { Button } from "../../design-system/components/Button";
import { Badge } from "../../design-system/components/Badge";
import { 
  LicenseStatusInfo, 
  getLicenseStatusIpc, 
  getMachineIdIpc, 
  installLicenseIpc 
} from "../../services/license";

export const LicenseModule: React.FC = () => {
  const [licenseInfo, setLicenseInfo] = useState<LicenseStatusInfo | null>(null);
  const [machineId, setMachineId] = useState<string>("");
  const [licenseText, setLicenseText] = useState("");
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = async () => {
    try {
      const [info, mId] = await Promise.all([
        getLicenseStatusIpc(),
        getMachineIdIpc(),
      ]);
      setLicenseInfo(info);
      setMachineId(mId);
    } catch (err) {
      setError(typeof err === "string" ? err : err instanceof Error ? err.message : "Erro ao carregar dados de licença");
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const handleCopyMachineId = () => {
    navigator.clipboard.writeText(machineId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleInstallLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!licenseText.trim()) return;

    setError(null);
    try {
      const res = await installLicenseIpc(licenseText.trim());
      setLicenseInfo(res);
      setLicenseText("");
      setFeedback("Licença criptográfica instalada e ativada com sucesso!");
      setTimeout(() => setFeedback(null), 4000);
    } catch (err) {
      setError(typeof err === "string" ? err : err instanceof Error ? err.message : "Falha na validação da assinatura da licença");
    }
  };

  return (
    <div className="p-8 flex flex-col gap-6 max-w-5xl mx-auto select-none">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-2.5">
          <Key className="w-7 h-7 text-[var(--primary)]" />
          Licenciamento Criptográfico & Terminal
        </h1>
        <p className="text-sm text-slate-500">
          Gerenciamento da chave de produto, identificação física do terminal e autorização de módulos comerciais.
        </p>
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

      {/* Card 1: Identificador de Instalação (Machine ID) */}
      <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
            <Laptop className="w-4 h-4" /> ID Único deste Terminal (Machine ID)
          </span>
          <div className="text-xl font-mono font-extrabold text-slate-800 dark:text-slate-100 mt-1">
            {machineId || "Carregando..."}
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Forneça este código ao time de suporte para emissão ou renovação da licença deste dispositivo.
          </p>
        </div>

        <Button
          variant="outline"
          onClick={handleCopyMachineId}
          className="gap-2 font-bold shrink-0 self-start sm:self-auto"
        >
          {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
          {copied ? "Copiado!" : "Copiar ID"}
        </Button>
      </div>

      {/* Card 2: Status Atual da Licença */}
      {licenseInfo && (
        <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col gap-5">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-emerald-50 dark:bg-emerald-950/40 flex items-center justify-center text-emerald-600">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-extrabold text-base text-slate-800 dark:text-slate-100">
                  {licenseInfo.client_name || "Licença Padrão Konnexy"}
                </h3>
                <span className="text-xs text-slate-400">
                  Plano: <strong>{licenseInfo.plan || "Profissional"}</strong> • Limite de Terminais: <strong>{licenseInfo.max_terminals || 1}</strong>
                </span>
              </div>
            </div>

            <Badge
              variant={
                licenseInfo.status === "active"
                  ? "success"
                  : licenseInfo.policy_mode === "grace_offline" || licenseInfo.status === "no_license"
                  ? "warning"
                  : "danger"
              }
              className="text-xs px-3 py-1 font-bold"
            >
              {licenseInfo.status === "active"
                ? "Licença Ed25519 Ativa"
                : licenseInfo.policy_mode === "grace_offline"
                ? `Tolerância Offline (${licenseInfo.grace_days_remaining ?? 0}d restantes)`
                : licenseInfo.status === "no_license"
                ? "Sem Licença Instalada"
                : licenseInfo.status === "revoked"
                ? "Licença Revogada (Histórico Liberado)"
                : licenseInfo.status === "expired"
                ? "Licença Expirada (Somente Leitura Histórica)"
                : licenseInfo.status === "invalid_machine"
                ? "Terminal Não Autorizado"
                : licenseInfo.status === "public_key_missing"
                ? "Build sem Chave Pública Ed25519"
                : "Assinatura Inválida / Adulterada"}
            </Badge>
          </div>

          {licenseInfo.policy_message && (
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
              <strong>Política Ativa:</strong> {licenseInfo.policy_message}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800 flex flex-col gap-1">
              <span className="text-slate-400 font-semibold uppercase">Validade Contratual</span>
              <span className="font-mono font-bold text-sm text-slate-700 dark:text-slate-200">
                {licenseInfo.expires_at || "Sem expiração"}
              </span>
              {licenseInfo.days_remaining !== null && licenseInfo.days_remaining !== undefined && (
                <span className="text-[11px] text-emerald-600 font-medium">
                  {licenseInfo.days_remaining} dias restantes
                </span>
              )}
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800 flex flex-col gap-1">
              <span className="text-slate-400 font-semibold uppercase">Garantia Offline-First</span>
              <span className="font-bold text-sm text-slate-700 dark:text-slate-200">
                Totalmente Operacional
              </span>
              <span className="text-[11px] text-slate-400">
                Não bloqueia leitura de dados históricos
              </span>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800 flex flex-col gap-1">
              <span className="text-slate-400 font-semibold uppercase">Assinatura Criptográfica</span>
              <span className="font-bold text-sm text-slate-700 dark:text-slate-200 flex items-center gap-1">
                <FileCheck2 className="w-4 h-4 text-emerald-500" />
                Validada Offline
              </span>
              <span className="text-[11px] text-slate-400">
                Chave pública anti-fraude embutida
              </span>
            </div>
          </div>

          <div>
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-2">
              Módulos Habilitados nesta Instalação:
            </span>
            <div className="flex flex-wrap gap-2">
              {licenseInfo.modules_enabled.map((m) => (
                <span
                  key={m}
                  className="px-2.5 py-1 rounded bg-[var(--primary)]/10 text-[var(--primary)] font-bold text-xs"
                >
                  ✓ {m.toUpperCase()}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Card 3: Instalar / Atualizar Arquivo de Licença */}
      <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col gap-4">
        <div>
          <h3 className="font-bold text-base text-slate-800 dark:text-slate-100 flex items-center gap-2">
            <Key className="w-4 h-4 text-[var(--primary)]" />
            Ativar Nova Licença
          </h3>
          <p className="text-xs text-slate-400">
            Cole o conteúdo do arquivo de licença criptografada (.klic) fornecido para o seu CNPJ.
          </p>
        </div>

        <form onSubmit={handleInstallLicense} className="flex flex-col gap-3">
          <textarea
            value={licenseText}
            onChange={(e) => setLicenseText(e.target.value)}
            placeholder='{"payload": {"client_id": "...", "installation_id": "..."}, "signature": "..."}'
            rows={4}
            className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 font-mono text-xs text-slate-700 dark:text-slate-300"
            required
          />

          <div className="flex justify-end">
            <Button type="submit" className="font-bold gap-2">
              <ShieldCheck className="w-4 h-4" />
              Validar e Instalar Licença
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
