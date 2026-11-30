/**
 * Konnexy PDV Core — Camada de Hardware, Impressão ESC/POS e Gaveta (Fase 3)
 */

export interface PrinterInfo {
  name: string;
  is_default: boolean;
  printer_type: "usb" | "spooler" | "serial" | "virtual";
}

export interface HardwareConfig {
  selectedPrinter: string;
  paperWidthMm: 58 | 80;
  autoCut: boolean;
  autoOpenDrawerOnCash: boolean;
}

export interface PrintSalePayload {
  sale_id: string;
  printer_name: string;
  width_mm: number;
  open_drawer: boolean;
}

const isTauriEnv = () => {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
};

const HARDWARE_CONFIG_KEY = "konnexy_hardware_config";

export function loadHardwareConfig(): HardwareConfig {
  try {
    const raw = localStorage.getItem(HARDWARE_CONFIG_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}

  return {
    selectedPrinter: "Impressora Térmica 80mm (ESC/POS)",
    paperWidthMm: 80,
    autoCut: true,
    autoOpenDrawerOnCash: true,
  };
}

export function saveHardwareConfig(config: HardwareConfig): void {
  localStorage.setItem(HARDWARE_CONFIG_KEY, JSON.stringify(config));
}

export async function listPrintersIpc(): Promise<PrinterInfo[]> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<PrinterInfo[]>("list_system_printers");
  }

  return [
    { name: "Impressora Térmica 80mm (ESC/POS)", is_default: true, printer_type: "usb" },
    { name: "Impressora Térmica 58mm (ESC/POS)", is_default: false, printer_type: "usb" },
    { name: "Microsoft Print to PDF", is_default: false, printer_type: "spooler" },
    { name: "Emulador Spooler Local (Web Mock)", is_default: false, printer_type: "virtual" },
  ];
}

export async function testPrinterIpc(printerName: string, widthMm: number): Promise<boolean> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<boolean>("test_printer", { printerName, widthMm });
  }
  return true;
}

export async function printSaleReceiptIpc(payload: PrintSalePayload): Promise<boolean> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<boolean>("print_sale_receipt", { payload });
  }
  return true;
}

export async function triggerDrawerIpc(printerName: string): Promise<boolean> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<boolean>("trigger_cash_drawer", { printerName });
  }
  return true;
}
