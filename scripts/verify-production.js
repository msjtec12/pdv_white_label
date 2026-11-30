/**
 * Script de Homologação e Verificação de Prontidão para Produção
 * Valida os itens obrigatórios do AGENTS.md:
 * - Typecheck estrito
 * - Vitest suites
 * - Build de produção
 */

import { execSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function runStep(name, cmd) {
  console.log(`\n▶ [VALIDAÇÃO] ${name}...`);
  try {
    execSync(cmd, { cwd: rootDir, stdio: 'inherit' });
    console.log(`✔ APROVADO: ${name}`);
  } catch (err) {
    console.error(`✖ FALHA: ${name}`);
    process.exit(1);
  }
}

function main() {
  console.log("==================================================");
  console.log("   KONNEXY PDV CORE — AUDITORIA DE HOMOLOGAÇÃO    ");
  console.log("==================================================");

  runStep("TypeScript Strict Typecheck", "npm run typecheck");
  runStep("Vitest Automated Unit & Integration Tests", "npm run test");
  runStep("Vite Production Bundle Build", "npm run build");

  runStep("Rust check", "cargo check --manifest-path src-tauri/Cargo.toml");
  runStep("Rust tests", "cargo test --manifest-path src-tauri/Cargo.toml");
  console.log("\n==================================================");
  console.log("✔ TODAS AS ETAPAS DE HOMOLOGAÇÃO PASSARAM COM SUCESSO!");
  console.log("  Verificações automatizadas aprovadas; homologação física ainda necessária.");
  console.log("==================================================\n");
}

main();
