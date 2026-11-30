/**
 * Script de Automação de Compilação White Label — Konnexy PDV Core
 * 
 * Permite compilar instaladores personalizados por cliente SEM CRIAR FORKS,
 * injetando as configurações de marca em runtime de compilação.
 * 
 * Uso:
 *   node scripts/build-white-label.js --brand=templates/cliente_exemplo.json
 */

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const rootDir = path.resolve(__dirname, '..');
const tauriConfPath = path.join(rootDir, 'src-tauri', 'tauri.conf.json');
const brandConfigPath = path.join(rootDir, 'brand.config.json');

function main() {
  console.log("=================================================");
  console.log("   KONNEXY PDV CORE — WHITE LABEL BUILD ENGINE   ");
  console.log("=================================================");

  const args = process.argv.slice(2);
  const brandArg = args.find(a => a.startsWith('--brand='));
  const targetConfig = brandArg ? brandArg.split('=')[1] : null;

  let brandData;
  if (targetConfig && fs.existsSync(targetConfig)) {
    console.log(`[1/4] Carregando perfil personalizado: ${targetConfig}`);
    brandData = JSON.parse(fs.readFileSync(targetConfig, 'utf-8'));
    // Atualizar brand.config.json ativo
    fs.writeFileSync(brandConfigPath, JSON.stringify(brandData, null, 2), 'utf-8');
  } else {
    console.log(`[1/4] Utilizando perfil padrão em brand.config.json`);
    brandData = JSON.parse(fs.readFileSync(brandConfigPath, 'utf-8'));
  }

  console.log(`[2/4] Configurando metadados do executável: "${brandData.appName}"`);
  const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf-8'));
  tauriConf.productName = brandData.appName;
  tauriConf.app.windows[0].title = `${brandData.appName} - Ponto de Venda`;
  fs.writeFileSync(tauriConfPath, JSON.stringify(tauriConf, null, 2), 'utf-8');

  console.log(`[3/4] Gerando bundle frontend com Vite...`);
  execSync('npm run build', { cwd: rootDir, stdio: 'inherit' });

  console.log(`[4/4] Executável e bundle prontos para empacotamento com Tauri 2!`);
  console.log(`✔ Perfil White Label [${brandData.appName}] compilado com sucesso.`);
}

main();
