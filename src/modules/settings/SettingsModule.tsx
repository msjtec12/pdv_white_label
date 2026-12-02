import React, { useState, useEffect } from "react";
import { useWhiteLabel } from "../../white-label/WhiteLabelContext";
import { Card } from "../../design-system/components/Card";
import { Input } from "../../design-system/components/Input";
import { Button } from "../../design-system/components/Button";
import { Badge } from "../../design-system/components/Badge";
import { fiscalService } from "../../core/fiscal/fiscalService";
import { tefService } from "../../core/tef/tefService";
import { detectDeviceContext, DeviceContext } from "../../core/mobile/touch";
import {
  listPrintersIpc,
  loadHardwareConfig,
  saveHardwareConfig,
  testPrinterIpc,
  triggerDrawerIpc,
  PrinterInfo,
} from "../../services/hardware";
import { fetchSystemStatus } from "../../services/ipc";
import { getSyncStatusIpc } from "../../services/sync";
import { getLicenseStatusIpc } from "../../services/license";
import {
  Check,
  Save,
  Palette,
  Printer,
  Receipt,
  CreditCard,
  Smartphone,
  ShieldCheck,
  Zap,
  Activity,
} from "lucide-react";

type SettingsTab = "whitelabel" | "hardware" | "fiscal" | "tef" | "mobile";

export const SettingsModule: React.FC = () => {
  const { config, updateSettings } = useWhiteLabel();
  const [activeTab, setActiveTab] = useState<SettingsTab>("whitelabel");

  // White label states
  const [appName, setAppName] = useState(config?.appName || "");
  const [companyName, setCompanyName] = useState(config?.companyName || "");
  const [tradeName, setTradeName] = useState(config?.tradeName || "");
  const [cnpj, setCnpj] = useState(config?.cnpj || "");
  const [phone, setPhone] = useState(config?.phone || "");
  const [email, setEmail] = useState(config?.email || "");
  const [primaryColor, setPrimaryColor] = useState(config?.theme.primaryColor || "#0284c7");
  const [accentColor, setAccentColor] = useState(config?.theme.accentColor || "#0ea5e9");
  const [receiptFooter, setReceiptFooter] = useState(config?.receipt.footer || "");

  // Hardware states (persistidos em localStorage e integrados ao Windows Spooler)
  const initialHw = loadHardwareConfig();
  const [printers, setPrinters] = useState<PrinterInfo[]>([]);
  const [selectedPrinter, setSelectedPrinter] = useState(initialHw.selectedPrinter);
  const [printerPaperWidth, setPrinterPaperWidth] = useState<58 | 80>(initialHw.paperWidthMm);
  const [autoOpenDrawer, setAutoOpenDrawer] = useState(initialHw.autoOpenDrawerOnCash);
  const [autoCut, setAutoCut] = useState(initialHw.autoCut);
  const [hwMessage, setHwMessage] = useState<string | null>(null);
  const [hwError, setHwError] = useState<string | null>(null);
  const [isTestingHw, setIsTestingHw] = useState(false);

  // Diagnóstico de conexão e equipamentos (P1)
  const [diagReport, setDiagReport] = useState<{
    sqliteVersion: string;
    os: string;
    syncLabel: string;
    licenseLabel: string;
    printersCount: number;
    checkedAt: string;
  } | null>(null);
  const [isRunningDiag, setIsRunningDiag] = useState(false);

  // Fiscal states
  const [fiscalEnabled, setFiscalEnabled] = useState(fiscalService.getConfig().enabled);
  const [fiscalEnv, setFiscalEnv] = useState(fiscalService.getConfig().environment);
  const [fiscalCscId, setFiscalCscId] = useState(fiscalService.getConfig().cscId);
  const [fiscalCscToken, setFiscalCscToken] = useState(fiscalService.getConfig().cscToken);
  const [fiscalSeries, setFiscalSeries] = useState(fiscalService.getConfig().series);

  // TEF states
  const [tefEnabled, setTefEnabled] = useState(tefService.getConfig().enabled);
  const [tefProvider, setTefProvider] = useState(tefService.getConfig().provider);
  const [tefServerIp, setTefServerIp] = useState(tefService.getConfig().serverIp);
  const [tefServerPort, setTefServerPort] = useState(tefService.getConfig().serverPort);
  const [tefMerchantId, setTefMerchantId] = useState(tefService.getConfig().merchantId);

  // Mobile / Touch Context
  const [deviceContext, setDeviceContext] = useState<DeviceContext>(detectDeviceContext());

  const [isSaving, setIsSaving] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    setDeviceContext(detectDeviceContext());
    listPrintersIpc()
      .then((list) => {
        setPrinters(list);
        if (list.length > 0 && !list.some((p) => p.name === selectedPrinter)) {
          const def = list.find((p) => p.is_default) || list[0];
          setSelectedPrinter(def.name);
        }
      })
      .catch(() => setPrinters([]));
  }, []);

  const handleTestPrinter = async () => {
    if (!selectedPrinter) return;
    setIsTestingHw(true);
    setHwError(null);
    setHwMessage(null);
    try {
      await testPrinterIpc(selectedPrinter, printerPaperWidth);
      setHwMessage(`Teste ESC/POS (${printerPaperWidth}mm) enviado para "${selectedPrinter}"!`);
    } catch (err) {
      setHwError(typeof err === "string" ? err : err instanceof Error ? err.message : "Erro ao enviar teste de impressão");
    } finally {
      setIsTestingHw(false);
    }
  };

  const handleTestDrawer = async () => {
    if (!selectedPrinter) return;
    setIsTestingHw(true);
    setHwError(null);
    setHwMessage(null);
    try {
      await triggerDrawerIpc(selectedPrinter);
      setHwMessage(`Pulso de abertura de gaveta enviado via "${selectedPrinter}"!`);
    } catch (err) {
      setHwError(typeof err === "string" ? err : err instanceof Error ? err.message : "Erro ao acionar gaveta");
    } finally {
      setIsTestingHw(false);
    }
  };

  const handleRunDiagnostics = async () => {
    setIsRunningDiag(true);
    try {
      const [sys, sync, lic, prns] = await Promise.all([
        fetchSystemStatus().catch(() => null),
        getSyncStatusIpc().catch(() => null),
        getLicenseStatusIpc().catch(() => null),
        listPrintersIpc().catch(() => [] as PrinterInfo[]),
      ]);
      setPrinters(prns);
      setDiagReport({
        sqliteVersion: sys ? `SQLite ${sys.sqlite_version} (OK)` : "Indisponível",
        os: sys?.os || "desktop",
        syncLabel: sync
          ? sync.is_configured
            ? sync.is_online
              ? `Online (${sync.pending_count} pendente(s))`
              : `Offline (${sync.pending_count} na fila local)`
            : "Modo 100% Local (Nuvem opcional não configurada)"
          : "Indisponível",
        licenseLabel: lic ? `${lic.status} (${lic.policy_mode})` : "Sem verificação",
        printersCount: prns.length,
        checkedAt: new Date().toLocaleTimeString("pt-BR"),
      });
    } finally {
      setIsRunningDiag(false);
    }
  };

  const presetPalettes = [
    { name: "Konnexy Blue", primary: "#0284c7", accent: "#0ea5e9" },
    { name: "Emerald Pro", primary: "#059669", accent: "#10b981" },
    { name: "Royal Purple", primary: "#7c3aed", accent: "#a855f7" },
    { name: "Sunset Orange", primary: "#ea580c", accent: "#f97316" },
    { name: "Midnight Navy", primary: "#1e3a8a", accent: "#3b82f6" },
    { name: "Crimson Red", primary: "#dc2626", accent: "#ef4444" },
  ];

  const handleApplyPreset = (p: { primary: string; accent: string }) => {
    setPrimaryColor(p.primary);
    setAccentColor(p.accent);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setSuccessMessage(null);

    try {
      await updateSettings({
        appName,
        companyName,
        tradeName,
        cnpj,
        phone,
        email,
        primaryColor,
        accentColor,
        receiptFooter,
      });

      saveHardwareConfig({
        selectedPrinter,
        paperWidthMm: printerPaperWidth,
        autoCut,
        autoOpenDrawerOnCash: autoOpenDrawer,
      });

      // Salva configurações fiscais e TEF em memória gerenciada
      await fiscalService.configure({
        ...fiscalService.getConfig(),
        enabled: fiscalEnabled,
        environment: fiscalEnv,
        cscId: fiscalCscId,
        cscToken: fiscalCscToken,
        series: fiscalSeries,
      });

      await tefService.configure({
        ...tefService.getConfig(),
        enabled: tefEnabled,
        provider: tefProvider,
        serverIp: tefServerIp,
        serverPort: tefServerPort,
        merchantId: tefMerchantId,
      });

      setSuccessMessage("Configurações atualizadas e salvas com sucesso!");
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (err) {
      console.error(err);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="p-8 max-w-5xl mx-auto flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100">
            Painel de Configurações
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Personalize a marca White Label, hardware, periféricos, emissão fiscal e TEF.
          </p>
        </div>
        <Badge variant="default">Persistência SQLite Local</Badge>
      </div>

      {/* Tabs Header */}
      <div className="flex border-b border-slate-200 dark:border-slate-800 gap-2">
        <button
          type="button"
          onClick={() => setActiveTab("whitelabel")}
          className={`flex items-center gap-2 pb-3 px-3 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === "whitelabel"
              ? "border-primary text-primary"
              : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
          }`}
        >
          <Palette className="w-4 h-4" />
          Marca & Empresa
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("hardware")}
          className={`flex items-center gap-2 pb-3 px-3 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === "hardware"
              ? "border-primary text-primary"
              : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
          }`}
        >
          <Printer className="w-4 h-4" />
          Hardware & Impressão
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("fiscal")}
          className={`flex items-center gap-2 pb-3 px-3 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === "fiscal"
              ? "border-primary text-primary"
              : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
          }`}
        >
          <Receipt className="w-4 h-4" />
          Fiscal (NFC-e / SAT)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("tef")}
          className={`flex items-center gap-2 pb-3 px-3 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === "tef"
              ? "border-primary text-primary"
              : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
          }`}
        >
          <CreditCard className="w-4 h-4" />
          TEF & Pinpad
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("mobile")}
          className={`flex items-center gap-2 pb-3 px-3 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === "mobile"
              ? "border-primary text-primary"
              : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
          }`}
        >
          <Smartphone className="w-4 h-4" />
          Mobile & Touch
        </button>
      </div>

      {successMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm rounded-lg flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-600" />
          <span>{successMessage}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="flex flex-col gap-6">
        {/* ABA 1: WHITE LABEL */}
        {activeTab === "whitelabel" && (
          <>
            <Card title="Identidade Visual & Cores do Sistema" subtitle="Aplica instantaneamente variáveis CSS no DOM">
              <div className="flex flex-col gap-4">
                <div>
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2 block">
                    Paletas Rápidas Pré-configuradas:
                  </span>
                  <div className="flex flex-wrap gap-2.5">
                    {presetPalettes.map((preset) => (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => handleApplyPreset(preset)}
                        className="flex items-center gap-2 px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer text-xs font-medium"
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-black/10 inline-block"
                          style={{ backgroundColor: preset.primary }}
                        />
                        <span>{preset.name}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-2">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Cor Primária:
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={primaryColor}
                        onChange={(e) => setPrimaryColor(e.target.value)}
                        className="w-10 h-10 rounded border border-slate-300 dark:border-slate-700 cursor-pointer p-0.5 bg-transparent"
                      />
                      <Input
                        value={primaryColor}
                        onChange={(e) => setPrimaryColor(e.target.value)}
                        placeholder="#0284c7"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Cor de Destaque (Accent):
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={accentColor}
                        onChange={(e) => setAccentColor(e.target.value)}
                        className="w-10 h-10 rounded border border-slate-300 dark:border-slate-700 cursor-pointer p-0.5 bg-transparent"
                      />
                      <Input
                        value={accentColor}
                        onChange={(e) => setAccentColor(e.target.value)}
                        placeholder="#0ea5e9"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </Card>

            <Card title="Dados Comerciais da Empresa" subtitle="Exibidos em comprovantes e relatórios do PDV">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Input
                  label="Nome do Aplicativo (White Label)"
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  required
                />
                <Input
                  label="Razão Social"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  required
                />
                <Input
                  label="Nome Fantasia"
                  value={tradeName}
                  onChange={(e) => setTradeName(e.target.value)}
                />
                <Input
                  label="CNPJ"
                  value={cnpj}
                  onChange={(e) => setCnpj(e.target.value)}
                  placeholder="00.000.000/0001-00"
                />
                <Input
                  label="Telefone Comercial"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="(11) 4002-8922"
                />
                <Input
                  label="E-mail de Suporte"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="suporte@empresa.com.br"
                />
                <div className="md:col-span-2">
                  <Input
                    label="Rodapé do Comprovante Não Fiscal"
                    value={receiptFooter}
                    onChange={(e) => setReceiptFooter(e.target.value)}
                    placeholder="Ex: Obrigado pela preferência! Volte sempre."
                  />
                </div>
              </div>
            </Card>
          </>
        )}

        {/* ABA 2: HARDWARE & IMPRESSÃO + DIAGNÓSTICO */}
        {activeTab === "hardware" && (
          <div className="flex flex-col gap-6">
            <Card title="Periféricos & Impressoras ESC/POS" subtitle="Integração nativa Windows Spooler + comandos ESC/POS (58 mm e 80 mm)">
              <div className="flex flex-col gap-5">
                {hwMessage && (
                  <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs">
                    {hwMessage}
                  </div>
                )}
                {hwError && (
                  <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs">
                    {hwError}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="flex flex-col gap-3">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                      Impressora Térmica Selecionada (Windows Spooler):
                    </label>
                    <select
                      value={selectedPrinter}
                      onChange={(e) => setSelectedPrinter(e.target.value)}
                      className="border border-slate-300 dark:border-slate-700 rounded-md px-3 py-2 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    >
                      {printers.length === 0 ? (
                        <option value={selectedPrinter}>{selectedPrinter || "Nenhuma impressora detectada"}</option>
                      ) : (
                        printers.map((p) => (
                          <option key={p.name} value={p.name}>
                            {p.name} {p.is_default ? "(Padrão Windows)" : ""}
                          </option>
                        ))
                      )}
                    </select>

                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mt-1">
                      Largura da Bobina Térmica:
                    </label>
                    <div className="flex gap-4">
                      <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="radio"
                          name="paperWidth"
                          value={80}
                          checked={printerPaperWidth === 80}
                          onChange={() => setPrinterPaperWidth(80)}
                        />
                        80 mm (48 colunas)
                      </label>
                      <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="radio"
                          name="paperWidth"
                          value={58}
                          checked={printerPaperWidth === 58}
                          onChange={() => setPrinterPaperWidth(58)}
                        />
                        58 mm (32 colunas)
                      </label>
                    </div>
                  </div>

                  <div className="flex flex-col gap-3 justify-between">
                    <div className="flex flex-col gap-3">
                      <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={autoCut}
                          onChange={(e) => setAutoCut(e.target.checked)}
                          className="rounded text-primary focus:ring-primary"
                        />
                        <span>Acionamento de Guilhotina Automática (Corte Parcial)</span>
                      </label>

                      <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={autoOpenDrawer}
                          onChange={(e) => setAutoOpenDrawer(e.target.checked)}
                          className="rounded text-primary focus:ring-primary"
                        />
                        <span>Abrir Gaveta de Dinheiro após Finalização de Venda</span>
                      </label>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-2">
                      <Button
                        type="button"
                        variant="outline"
                        isLoading={isTestingHw}
                        onClick={handleTestPrinter}
                        className="text-xs gap-1.5"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Testar Impressão ESC/POS
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        isLoading={isTestingHw}
                        onClick={handleTestDrawer}
                        className="text-xs gap-1.5"
                      >
                        Abrir Gaveta (Teste)
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            </Card>

            <Card
              title="Diagnóstico de Conexão & Equipamentos"
              subtitle="Verifica saúde do banco SQLite WAL, licença Ed25519, sincronização remota e impressoras instaladas"
            >
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-500">
                    {diagReport
                      ? `Última verificação executada às ${diagReport.checkedAt}`
                      : "Execute o diagnóstico para inspecionar o terminal em tempo real."}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    isLoading={isRunningDiag}
                    onClick={handleRunDiagnostics}
                    className="text-xs gap-1.5"
                  >
                    <Activity className="w-3.5 h-3.5" />
                    Executar Diagnóstico Agora
                  </Button>
                </div>

                {diagReport && (
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                      <div className="text-slate-400 font-semibold uppercase text-[10px]">Banco Local</div>
                      <div className="font-bold text-slate-800 dark:text-slate-100 mt-1">{diagReport.sqliteVersion}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                      <div className="text-slate-400 font-semibold uppercase text-[10px]">Licença</div>
                      <div className="font-bold text-slate-800 dark:text-slate-100 mt-1">{diagReport.licenseLabel}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                      <div className="text-slate-400 font-semibold uppercase text-[10px]">Sincronização</div>
                      <div className="font-bold text-slate-800 dark:text-slate-100 mt-1">{diagReport.syncLabel}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                      <div className="text-slate-400 font-semibold uppercase text-[10px]">Impressoras Detectadas</div>
                      <div className="font-bold text-slate-800 dark:text-slate-100 mt-1">
                        {diagReport.printersCount} dispositivo(s) ({diagReport.os})
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </Card>
          </div>
        )}

        {/* ABA 3: FISCAL (NFC-e / SAT) */}
        {activeTab === "fiscal" && (
          <Card
            title="Módulo de Emissão Fiscal (NFC-e / SAT / NF-e)"
            subtitle="Regras tributárias em centavos inteiros e integração SEFAZ modular"
          >
            <div className="flex flex-col gap-4">
              <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="text-sm text-amber-800 dark:text-amber-300">
                  <p className="font-semibold">Reserva Técnica de Integração Fiscal</p>
                  <p className="mt-1 text-xs leading-relaxed">
                    A emissão fiscal definitiva (NFC-e Modelo 65) opera através de interface desacoplada
                    (provedores PlugNotas, Focus NFe, ACBr). Em conformidade com o AGENTS.md, a emissão fiscal
                    em produção é habilitada após cadastramento do CSC e certificado digital A1/A3 válido do cliente.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <input
                  type="checkbox"
                  id="fiscalEnabled"
                  checked={fiscalEnabled}
                  onChange={(e) => setFiscalEnabled(e.target.checked)}
                  className="rounded text-primary focus:ring-primary w-4 h-4"
                />
                <label htmlFor="fiscalEnabled" className="text-sm font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                  Habilitar Comunicação Fiscal (NFC-e)
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Ambiente SEFAZ:
                  </label>
                  <select
                    value={fiscalEnv}
                    onChange={(e) => setFiscalEnv(e.target.value as "homologacao" | "producao")}
                    className="border border-slate-300 dark:border-slate-700 rounded-md px-3 py-2 text-sm bg-white dark:bg-slate-900"
                  >
                    <option value="homologacao">Homologação (Testes SEFAZ)</option>
                    <option value="producao">Produção (Valor Fiscal Real)</option>
                  </select>
                </div>

                <Input
                  label="Série de Emissão"
                  type="number"
                  value={String(fiscalSeries)}
                  onChange={(e) => setFiscalSeries(parseInt(e.target.value, 10) || 1)}
                />

                <Input
                  label="Identificador do CSC (Código de Segurança do Contribuinte)"
                  value={fiscalCscId}
                  onChange={(e) => setFiscalCscId(e.target.value)}
                  placeholder="Ex: 000001"
                />

                <Input
                  label="Token CSC (Chave Alfanumérica)"
                  type="password"
                  value={fiscalCscToken}
                  onChange={(e) => setFiscalCscToken(e.target.value)}
                  placeholder="Token fornecido pela SEFAZ"
                />
              </div>
            </div>
          </Card>
        )}

        {/* ABA 4: TEF & PINPAD */}
        {activeTab === "tef" && (
          <Card
            title="TEF Integrado (Transferência Eletrônica de Fundos)"
            subtitle="Comunicação com Pinpad via Sitef, PayGo ou Stone TEF"
          >
            <div className="flex flex-col gap-4">
              <div className="p-4 bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 rounded-lg flex items-start gap-3">
                <Zap className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                <div className="text-sm text-sky-800 dark:text-sky-300">
                  <p className="font-semibold">TEF Centralizado e Auditável</p>
                  <p className="mt-1 text-xs leading-relaxed">
                    O módulo TEF sincroniza pagamentos de cartão direto no Pinpad com captura de NSU,
                    código de autorização e comprovante vinculado à venda. Pagamentos avulsos em POS
                    independente continuam suportados como registro gerencial.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <input
                  type="checkbox"
                  id="tefEnabled"
                  checked={tefEnabled}
                  onChange={(e) => setTefEnabled(e.target.checked)}
                  className="rounded text-primary focus:ring-primary w-4 h-4"
                />
                <label htmlFor="tefEnabled" className="text-sm font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                  Habilitar TEF Integrado no Ponto de Venda
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Provedor TEF / Gerenciador Padrão:
                  </label>
                  <select
                    value={tefProvider}
                    onChange={(e) => setTefProvider(e.target.value as "sitef" | "paygo" | "stone" | "auttar" | "manual_stub")}
                    className="border border-slate-300 dark:border-slate-700 rounded-md px-3 py-2 text-sm bg-white dark:bg-slate-900"
                  >
                    <option value="sitef">Software Express / SiTef</option>
                    <option value="paygo">PayGo / NTK</option>
                    <option value="stone">Stone TEF</option>
                    <option value="auttar">Auttar</option>
                    <option value="manual_stub">Simulador Local (Desenvolvimento)</option>
                  </select>
                </div>

                <Input
                  label="IP do Servidor TEF / Concentrador"
                  value={tefServerIp}
                  onChange={(e) => setTefServerIp(e.target.value)}
                  placeholder="127.0.0.1"
                />

                <Input
                  label="Porta TCP"
                  type="number"
                  value={String(tefServerPort)}
                  onChange={(e) => setTefServerPort(parseInt(e.target.value, 10) || 4096)}
                />

                <Input
                  label="Código do Estabelecimento (Merchant ID)"
                  value={tefMerchantId}
                  onChange={(e) => setTefMerchantId(e.target.value)}
                />
              </div>
            </div>
          </Card>
        )}

        {/* ABA 5: MOBILE & TOUCH */}
        {activeTab === "mobile" && (
          <Card
            title="Prontidão Mobile & Dispositivos Touchscreen"
            subtitle="Diagnóstico de tela, orientação e compatibilidade Android / Tablet"
          >
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
                  <span className="text-xs text-slate-500 block">Tipo de Dispositivo</span>
                  <span className="text-sm font-bold text-slate-800 dark:text-slate-100 mt-1 block">
                    {deviceContext.isAndroid
                      ? "Dispositivo Android Nativo"
                      : deviceContext.isTabletOrMobile
                      ? "Tablet / Tela Reduzida"
                      : "Desktop / Workstation"}
                  </span>
                </div>

                <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
                  <span className="text-xs text-slate-500 block">Entrada Touchscreen</span>
                  <span className="text-sm font-bold text-slate-800 dark:text-slate-100 mt-1 block">
                    {deviceContext.isTouchDevice ? "Detectada (Otimizada)" : "Mouse / Teclado Físico"}
                  </span>
                </div>

                <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
                  <span className="text-xs text-slate-500 block">Resolução de Visualização</span>
                  <span className="text-sm font-bold text-slate-800 dark:text-slate-100 mt-1 block">
                    {deviceContext.screenWidth} x {deviceContext.screenHeight} ({deviceContext.screenOrientation})
                  </span>
                </div>
              </div>

              <div className="p-4 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed">
                <strong>Arquitetura Híbrida Tauri 2 + React 19:</strong> O frontend utiliza layout responsivo
                com Tailwind CSS 4, alvos de toque mínimos de 44x44px em botões de ação e prevenção de zoom acidental.
                A compilação para Android ocorre compartilhando 100% da lógica e componentes do PDV desktop.
              </div>
            </div>
          </Card>
        )}

        <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
          <Button type="submit" size="lg" isLoading={isSaving} className="gap-2">
            <Save className="w-4 h-4" />
            Salvar Configurações
          </Button>
        </div>
      </form>
    </div>
  );
};
