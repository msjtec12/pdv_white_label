/**
 * Script de Homologação e Verificação Comercial — Konnexy PDV Core
 * Valida:
 * - TypeScript strict typecheck
 * - Vitest desktop unit/service tests
 * - Vite production bundle (desktop + painel admin)
 * - Testes de integração Cloud (Gateway -> Core -> Ed25519 -> Sync)
 * - Validação do gerador de instaladores White Label (--dry-run)
 * - Rust cargo check e cargo test (SQLite, Vendas, Ed25519, Windows Spooler, Backup, Sync HTTP)
 */

import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function runStep(name, cmd) {
  console.log(`\n▶ [VALIDAÇÃO] ${name}...`);
  try {
    execSync(cmd, { cwd: rootDir, stdio: 'inherit' });
    console.log(`✔ APROVADO: ${name}`);
  } catch {
    console.error(`✖ FALHA: ${name}`);
    process.exit(1);
  }
}

function main() {
  console.log('===========================================================');
  console.log('   KONNEXY PDV CORE — AUDITORIA DE HOMOLOGAÇÃO COMERCIAL   ');
  console.log('===========================================================');

  runStep('TypeScript Strict Typecheck', 'npm run typecheck');
  runStep('Vitest Desktop Unit & Integration Tests', 'npm run test');
  runStep('Desktop Vite Production Bundle Build', 'npm run build');
  runStep('Admin Panel Vite Production Build', 'npm --prefix apps/admin run build');
  runStep('Cloud Gateway/Core/Ed25519/Sync Integration Tests', 'node --test apps/core/cloud.test.mjs');
  runStep('White Label Installer Pipeline Dry-Run', 'node scripts/build-branded.mjs --brand=brand.config.json --dry-run');
  runStep('Rust Check', 'cargo check --manifest-path src-tauri/Cargo.toml');
  runStep('Rust Full Test Suite', 'cargo test --manifest-path src-tauri/Cargo.toml');

  console.log('\n===========================================================');
  console.log('✔ TODAS AS VERIFICAÇÕES AUTOMATIZADAS PASSARAM COM SUCESSO!');
  console.log('  Consulte HOMOLOGATION_REPORT.md para testes físicos pendentes.');
  console.log('===========================================================\n');
}

main();
