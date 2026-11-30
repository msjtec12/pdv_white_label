/**
 * Script de Build White Label Automatizado
 * Substitui parâmetros de branding em tauri.conf.json e gera o instalador customizado
 */
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const brandConfigFile = path.resolve("./brand.config.json");
const tauriConfigFile = path.resolve("./src-tauri/tauri.conf.json");

if (!fs.existsSync(brandConfigFile)) {
  console.error("Arquivo brand.config.json não encontrado!");
  process.exit(1);
}

const brand = JSON.parse(fs.readFileSync(brandConfigFile, "utf-8"));
const originalTauriConfig = fs.readFileSync(tauriConfigFile, "utf-8");
const tauriConfig = JSON.parse(originalTauriConfig);

console.log(`[White Label Build] Configurando aplicativo para: ${brand.appName} (${brand.companyName})`);

tauriConfig.productName = brand.appName;
tauriConfig.identifier = `com.${brand.brandId.replace(/[^a-zA-Z0-9]/g, "")}.pdvcore`;

fs.writeFileSync(tauriConfigFile, JSON.stringify(tauriConfig, null, 2));

console.log("[White Label Build] tauri.conf.json atualizado.");
console.log("[White Label Build] Executando build de produção do frontend e desktop...");

try {
  execSync("npm run tauri -- build", { stdio: "inherit" });
} finally {
  fs.writeFileSync(tauriConfigFile, originalTauriConfig);
}
console.log("[White Label Build] Concluído com sucesso!");
