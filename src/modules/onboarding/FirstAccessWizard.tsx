import React, { useEffect, useState } from "react";
import { useAuth } from "../../auth/AuthContext";
import { useWhiteLabel } from "../../white-label/WhiteLabelContext";
import { getMachineIdIpc, installLicenseIpc } from "../../services/license";
import { Card } from "../../design-system/components/Card";
import { Input } from "../../design-system/components/Input";
import { Button } from "../../design-system/components/Button";
import {
  ShieldCheck,
  Building2,
  KeyRound,
  FileKey2,
  Copy,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
} from "lucide-react";

export const FirstAccessWizard: React.FC = () => {
  const { completeInitialSetup } = useAuth();
  const { config, refreshConfig } = useWhiteLabel();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [machineId, setMachineId] = useState<string>("");
  const [copiedMachineId, setCopiedMachineId] = useState(false);

  // Passo 1: Empresa & White Label
  const [appName, setAppName] = useState(config?.appName || "Konnexy PDV Core");
  const [companyName, setCompanyName] = useState("");
  const [tradeName, setTradeName] = useState("");
  const [cnpj, setCnpj] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");

  // Passo 2: Administrador Exclusivo (Argon2id)
  const [adminName, setAdminName] = useState("");
  const [adminUsername, setAdminUsername] = useState("admin");
  const [adminPassword, setAdminPassword] = useState("");
  const [adminPasswordConfirm, setAdminPasswordConfirm] = useState("");
  const [adminPin, setAdminPin] = useState("");

  // Passo 3: Licença (.klic) opcional no primeiro acesso
  const [licenseContent, setLicenseContent] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getMachineIdIpc()
      .then(setMachineId)
      .catch(() => setMachineId(""));
  }, []);

  const handleCopyMachineId = async () => {
    if (!machineId) return;
    try {
      await navigator.clipboard.writeText(machineId);
      setCopiedMachineId(true);
      setTimeout(() => setCopiedMachineId(false), 2000);
    } catch {
      // ignore clipboard error
    }
  };

  const validateStep1 = (): boolean => {
    setError(null);
    if (companyName.trim().length < 2) {
      setError("Informe a Razão Social ou Nome da Empresa (mínimo 2 caracteres).");
      return false;
    }
    return true;
  };

  const validateStep2 = (): boolean => {
    setError(null);
    if (adminName.trim().length < 2) {
      setError("Informe o nome completo do administrador.");
      return false;
    }
    if (adminUsername.trim().length < 3) {
      setError("O usuário administrativo deve ter no mínimo 3 caracteres.");
      return false;
    }
    if (adminPassword.length < 8) {
      setError("A senha administrativa deve conter no mínimo 8 caracteres.");
      return false;
    }
    if (!/[a-zA-Z]/.test(adminPassword) || !/[0-9]/.test(adminPassword)) {
      setError("A senha deve combinar letras e números.");
      return false;
    }
    if (adminPassword !== adminPasswordConfirm) {
      setError("A confirmação de senha não confere.");
      return false;
    }
    if (!/^\d{4,8}$/.test(adminPin.trim())) {
      setError("O PIN exclusivo deve conter entre 4 e 8 dígitos numéricos.");
      return false;
    }
    if (["0000", "1111", "1234", "4321", "9999"].includes(adminPin.trim())) {
      setError("Escolha um PIN exclusivo (sequências triviais como 1234 ou 0000 são bloqueadas).");
      return false;
    }
    return true;
  };

  const handleFinish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateStep1() || !validateStep2()) return;

    setError(null);
    setIsSubmitting(true);

    try {
      // Se o cliente já colou o conteúdo do arquivo .klic, valida e instala antes/junto do setup
      if (licenseContent.trim().length > 0) {
        await installLicenseIpc(licenseContent.trim());
      }

      await completeInitialSetup({
        admin_name: adminName.trim(),
        admin_username: adminUsername.trim().toLowerCase(),
        admin_password: adminPassword,
        admin_pin: adminPin.trim(),
        app_name: appName.trim() || "Konnexy PDV Core",
        company_name: companyName.trim(),
        trade_name: tradeName.trim() || undefined,
        cnpj: cnpj.trim() || undefined,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
      });

      await refreshConfig();
    } catch (err: unknown) {
      if (err instanceof Error) {
        setError(err.message);
      } else if (typeof err === "string") {
        setError(err);
      } else {
        setError("Não foi possível concluir a configuração inicial.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="w-full max-w-2xl flex flex-col gap-6">
        {/* Cabeçalho */}
        <div className="text-center flex flex-col items-center gap-2">
          <div className="w-14 h-14 rounded-2xl bg-[var(--primary)] flex items-center justify-center text-white shadow-lg">
            <ShieldCheck className="w-8 h-8" />
          </div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight">
            Assistente de Primeiro Acesso & Implantação
          </h1>
          <p className="text-xs text-slate-400 max-w-lg">
            Para proteger esta instalação comercial, credenciais administrativas padrão estão bloqueadas.
            Defina os dados da empresa e uma senha administrativa exclusiva (Argon2id) antes de iniciar.
          </p>
        </div>

        {/* Indicador de Etapas */}
        <div className="grid grid-cols-3 gap-2">
          {[
            { num: 1, label: "1. Empresa", icon: Building2 },
            { num: 2, label: "2. Admin & Segurança", icon: KeyRound },
            { num: 3, label: "3. Licença (.klic)", icon: FileKey2 },
          ].map(({ num, label, icon: Icon }) => (
            <div
              key={num}
              className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                step === num
                  ? "bg-[var(--primary)]/15 border-[var(--primary)] text-white"
                  : step > num
                  ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                  : "bg-slate-900 border-slate-800 text-slate-500"
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </div>
          ))}
        </div>

        <Card className="border-slate-800 bg-slate-900 p-6 shadow-2xl">
          {error && (
            <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleFinish} className="flex flex-col gap-4">
            {step === 1 && (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Input
                    label="Razão Social / Empresa *"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="Ex: Mercado Central Ltda"
                    required
                    autoFocus
                  />
                  <Input
                    label="Nome Fantasia"
                    value={tradeName}
                    onChange={(e) => setTradeName(e.target.value)}
                    placeholder="Ex: Mercado Central"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Input
                    label="Nome do Sistema (White Label)"
                    value={appName}
                    onChange={(e) => setAppName(e.target.value)}
                    placeholder="Ex: Central PDV"
                  />
                  <Input
                    label="CNPJ"
                    value={cnpj}
                    onChange={(e) => setCnpj(e.target.value)}
                    placeholder="00.000.000/0001-00"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Input
                    label="Telefone Comercial"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="(11) 99999-0000"
                  />
                  <Input
                    label="E-mail da Empresa"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="contato@empresa.com.br"
                  />
                </div>

                <div className="flex justify-end pt-2">
                  <Button
                    type="button"
                    onClick={() => {
                      if (validateStep1()) setStep(2);
                    }}
                  >
                    Próximo: Conta Administrativa
                    <ArrowRight className="w-4 h-4 ml-1" />
                  </Button>
                </div>
              </>
            )}

            {step === 2 && (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Input
                    label="Nome do Administrador *"
                    value={adminName}
                    onChange={(e) => setAdminName(e.target.value)}
                    placeholder="Ex: Maria Oliveira"
                    required
                    autoFocus
                  />
                  <Input
                    label="Usuário de Login *"
                    value={adminUsername}
                    onChange={(e) => setAdminUsername(e.target.value)}
                    placeholder="Ex: admin"
                    required
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Input
                    label="Nova Senha Exclusiva *"
                    type="password"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Mín. 8 chars (letras + números)"
                    required
                  />
                  <Input
                    label="Confirmar Senha *"
                    type="password"
                    value={adminPasswordConfirm}
                    onChange={(e) => setAdminPasswordConfirm(e.target.value)}
                    placeholder="Repita a senha..."
                    required
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Input
                    label="PIN Exclusivo de Gerente (4-8 dígitos) *"
                    type="password"
                    value={adminPin}
                    onChange={(e) => setAdminPin(e.target.value.replace(/\D/g, ""))}
                    placeholder="Ex: 8472"
                    maxLength={8}
                    required
                  />
                  <div className="p-3 rounded-lg bg-slate-800/70 border border-slate-700/60 text-[11px] text-slate-300 flex items-center">
                    Armazenamento seguro com Argon2id + salt aleatório individual. Senhas padrão como
                    &quot;admin123&quot; e PIN &quot;1234&quot; são rejeitados automaticamente.
                  </div>
                </div>

                <div className="flex justify-between pt-2">
                  <Button type="button" variant="secondary" onClick={() => setStep(1)}>
                    <ArrowLeft className="w-4 h-4 mr-1" />
                    Voltar
                  </Button>
                  <Button
                    type="button"
                    onClick={() => {
                      if (validateStep2()) setStep(3);
                    }}
                  >
                    Próximo: Licença Comercial
                    <ArrowRight className="w-4 h-4 ml-1" />
                  </Button>
                </div>
              </>
            )}

            {step === 3 && (
              <>
                <div className="p-3 rounded-lg bg-slate-800/80 border border-slate-700 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                      Machine ID deste Terminal
                    </div>
                    <div className="font-mono text-sm font-bold text-white mt-0.5">
                      {machineId || "Gerando identificador..."}
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={handleCopyMachineId}
                  >
                    {copiedMachineId ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 mr-1 text-emerald-400" />
                        Copiado
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 mr-1" />
                        Copiar ID
                      </>
                    )}
                  </Button>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-slate-300">
                    Conteúdo da Licença Assinada (.klic) — Opcional agora
                  </label>
                  <textarea
                    rows={5}
                    value={licenseContent}
                    onChange={(e) => setLicenseContent(e.target.value)}
                    placeholder='Cole aqui o JSON do arquivo .klic (ou deixe em branco para importar depois no menu "Licença & Terminal")...'
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-xs font-mono p-3 focus:outline-none focus:border-[var(--primary)]"
                  />
                </div>

                <div className="flex justify-between pt-2">
                  <Button type="button" variant="secondary" onClick={() => setStep(2)}>
                    <ArrowLeft className="w-4 h-4 mr-1" />
                    Voltar
                  </Button>
                  <Button type="submit" isLoading={isSubmitting}>
                    <ShieldCheck className="w-4 h-4 mr-1.5" />
                    Concluir Implantação e Acessar PDV
                  </Button>
                </div>
              </>
            )}
          </form>
        </Card>
      </div>
    </div>
  );
};
