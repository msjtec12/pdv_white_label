/**
 * Pipeline Comercial de Build White Label (EXE NSIS + MSI WiX) — Konnexy PDV Core
 *
 * Gera instaladores personalizados por cliente sem criar forks, preservando o repositório
 * limpo via restauração garantida em `finally` e gerando manifesto SHA-256 dos binários.
 *
 * Uso:
 *   node scripts/build-branded.mjs --brand=clientes/mercado.json --public-key=<64-hex>
 *   node scripts/build-branded.mjs --brand=brand.config.json --dry-run
 */

import fs from "node:fs";
import path from "node:path";
import { createHash, createPrivateKey, sign as cryptoSign } from "node:crypto";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

const defaultBrandFile = path.join(rootDir, "brand.config.json");
const tauriConfigFile = path.join(rootDir, "src-tauri", "tauri.conf.json");
const bundleBaseDir = path.join(rootDir, "src-tauri", "target", "release", "bundle");

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const PUBKEY_HEX_RE = /^[0-9a-fA-F]{64}$/;

function getArg(prefix) {
  const found = process.argv.slice(2).find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
}

function hasFlag(flag) {
  return process.argv.slice(2).includes(flag);
}

function sha256File(filepath) {
  const hash = createHash("sha256");
  hash.update(fs.readFileSync(filepath));
  return hash.digest("hex");
}

function validateBrandConfig(brand) {
  const errors = [];
  if (!brand || typeof brand !== "object") errors.push("JSON de marca inválido.");
  if (typeof brand?.brandId !== "string" || !/^[a-z0-9][a-z0-9-_]{1,48}$/i.test(brand.brandId.trim())) {
    errors.push("brandId obrigatório (apenas letras, números, hífen ou underscore).");
  }
  if (typeof brand?.appName !== "string" || !brand.appName.trim()) {
    errors.push("appName obrigatório.");
  }
  if (typeof brand?.companyName !== "string" || !brand.companyName.trim()) {
    errors.push("companyName obrigatório.");
  }
  if (!HEX_COLOR_RE.test(brand?.theme?.primaryColor || "")) {
    errors.push("theme.primaryColor deve estar no formato #RRGGBB.");
  }
  if (!HEX_COLOR_RE.test(brand?.theme?.accentColor || "")) {
    errors.push("theme.accentColor deve estar no formato #RRGGBB.");
  }
  if (errors.length > 0) {
    throw new Error(`Validação de brand.config.json falhou:\n - ${errors.join("\n - ")}`);
  }
}

function collectInstallers(dir, ext) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith(ext))
    .map((f) => path.join(dir, f));
}

function main() {
  const brandArg = getArg("--brand=");
  const publicKeyArg = getArg("--public-key=") || process.env.KONNEXY_LICENSE_PUBLIC_KEY_HEX || "";
  const iconArg = getArg("--icon=");
  const outDirArg = getArg("--out-dir=");
  const dryRun = hasFlag("--dry-run");
  const allowUnlicensed = hasFlag("--allow-unlicensed-build");

  const sourceBrandFile = brandArg ? path.resolve(rootDir, brandArg) : defaultBrandFile;
  if (!fs.existsSync(sourceBrandFile)) {
    console.error(`[White Label Build] Arquivo de marca não encontrado: ${sourceBrandFile}`);
    process.exit(1);
  }

  const brand = JSON.parse(fs.readFileSync(sourceBrandFile, "utf-8"));
  validateBrandConfig(brand);

  const cleanPubKey = publicKeyArg.trim();
  if (!PUBKEY_HEX_RE.test(cleanPubKey)) {
    if (!dryRun && !allowUnlicensed) {
      console.error(
        "[White Label Build] ERRO: KONNEXY_LICENSE_PUBLIC_KEY_HEX (64 chars hex) é obrigatória para builds comerciais.\n" +
          "Passe --public-key=<hex> ou defina KONNEXY_LICENSE_PUBLIC_KEY_HEX (ou use --allow-unlicensed-build apenas em homologação local)."
      );
      process.exit(1);
    }
  }

  const brandSlug = brand.brandId.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!brandSlug || brandSlug.length < 3) {
    console.error("[White Label Build] ERRO: brandId deve gerar um slug válido com ao menos 3 caracteres alfanuméricos.");
    process.exit(1);
  }
  const identifier =
    typeof brand.identifier === "string" && /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*){2,}$/.test(brand.identifier.trim())
      ? brand.identifier.trim()
      : `com.${brandSlug}.pdvcore`;

  const isCustomBrandFile = path.resolve(sourceBrandFile) !== path.resolve(defaultBrandFile);
  if (isCustomBrandFile && identifier === "com.konnexydefault.pdvcore") {
    console.error(
      "[White Label Build] ERRO: Clientes White Label devem possuir brandId/identifier exclusivo para garantir isolamento do diretório %APPDATA%."
    );
    process.exit(1);
  }

  const outDir = outDirArg
    ? path.resolve(rootDir, outDirArg)
    : path.join(rootDir, "dist-installers", brand.brandId.trim().toLowerCase());
  const isolatedDataDir = `%APPDATA%\\${identifier}`;
  const updateBaseUrl = getArg("--update-base-url=") || "";

  console.log("==============================================================");
  console.log("  KONNEXY PDV CORE — GERADOR DE INSTALADORES WHITE LABEL      ");
  console.log("==============================================================");
  console.log(`Marca:        ${brand.appName} (${brand.companyName})`);
  console.log(`Brand ID:     ${brand.brandId}`);
  console.log(`Identifier:   ${identifier}`);
  console.log(`Dados Locais: ${isolatedDataDir}\\pdv_core.db (preservado em upgrades)`);
  console.log(`Ed25519 Pub:  ${PUBKEY_HEX_RE.test(cleanPubKey) ? `${cleanPubKey.slice(0, 12)}... (64 hex)` : "NÃO CONFIGURADA"}`);
  console.log(`Saída:        ${outDir}`);

  if (dryRun) {
    console.log("\n✔ [DRY-RUN] Configuração White Label validada com sucesso (nenhum arquivo alterado).");
    return;
  }

  const originalTauriRaw = fs.readFileSync(tauriConfigFile, "utf-8");
  const originalBrandRaw = fs.existsSync(defaultBrandFile)
    ? fs.readFileSync(defaultBrandFile, "utf-8")
    : null;

  try {
    // 1. Injetar brand.config.json ativo (se veio de arquivo externo)
    if (path.resolve(sourceBrandFile) !== path.resolve(defaultBrandFile)) {
      fs.writeFileSync(defaultBrandFile, JSON.stringify(brand, null, 2), "utf-8");
    }

    // 2. Atualizar metadados de instalador em src-tauri/tauri.conf.json
    const tauriConfig = JSON.parse(originalTauriRaw);
    tauriConfig.productName = brand.appName.trim();
    tauriConfig.identifier = identifier;
    if (Array.isArray(tauriConfig.app?.windows) && tauriConfig.app.windows[0]) {
      tauriConfig.app.windows[0].title = `${brand.appName.trim()} — Ponto de Venda`;
    }
    tauriConfig.bundle = {
      ...(tauriConfig.bundle || {}),
      active: true,
      targets: ["msi", "nsis"],
    };
    fs.writeFileSync(tauriConfigFile, JSON.stringify(tauriConfig, null, 2), "utf-8");

    // 3. Opcional: gerar ícones customizados do cliente antes do empacotamento
    if (iconArg) {
      const iconPath = path.resolve(rootDir, iconArg);
      if (!fs.existsSync(iconPath)) {
        throw new Error(`Arquivo de ícone não encontrado: ${iconPath}`);
      }
      console.log(`[White Label Build] Gerando ícones do cliente a partir de ${iconPath}...`);
      execSync(`npx tauri icon "${iconPath}"`, { cwd: rootDir, stdio: "inherit" });
    }

    // 4. Executar compilação nativa Tauri (MSI + EXE NSIS) com chave pública Ed25519
    console.log("[White Label Build] Compilando executável e instaladores MSI + EXE (NSIS)...");
    const buildEnv = { ...process.env };
    if (PUBKEY_HEX_RE.test(cleanPubKey)) {
      buildEnv.KONNEXY_LICENSE_PUBLIC_KEY_HEX = cleanPubKey;
    }
    execSync("npm run tauri -- build --bundles msi,nsis", {
      cwd: rootDir,
      stdio: "inherit",
      env: buildEnv,
    });

    // 5. Coletar instaladores gerados e emitir checksums SHA-256
    fs.mkdirSync(outDir, { recursive: true });
    const msiFiles = collectInstallers(path.join(bundleBaseDir, "msi"), ".msi");
    const exeFiles = collectInstallers(path.join(bundleBaseDir, "nsis"), ".exe");
    const allInstallers = [...msiFiles, ...exeFiles];

    if (allInstallers.length === 0) {
      throw new Error("Nenhum instalador .msi ou .exe foi encontrado após o build Tauri.");
    }

    const artifacts = [];
    const checksumLines = [];

    for (const src of allInstallers) {
      const filename = path.basename(src);
      const dest = path.join(outDir, filename);
      fs.copyFileSync(src, dest);
      const hash = sha256File(dest);
      const sizeBytes = fs.statSync(dest).size;
      artifacts.push({ filename, sizeBytes, sha256: hash });
      checksumLines.push(`${hash}  ${filename}`);
    }

    fs.writeFileSync(path.join(outDir, "SHA256SUMS.txt"), `${checksumLines.join("\n")}\n`, "utf-8");
    const manifestData = {
      brandId: brand.brandId,
      appName: brand.appName,
      companyName: brand.companyName,
      identifier,
      isolatedDataDir,
      preservesDatabaseOnUpgrade: true,
      version: tauriConfig.version,
      ed25519PublicKeyEmbedded: PUBKEY_HEX_RE.test(cleanPubKey),
      generatedAt: new Date().toISOString(),
      artifacts,
    };

    fs.writeFileSync(path.join(outDir, "release-manifest.json"), JSON.stringify(manifestData, null, 2), "utf-8");

    // Manifesto de atualização assinável (latest.json) compatível com atualização verificada sem serviço pago
    const primaryExe = artifacts.find((a) => a.filename.toLowerCase().endsWith(".exe")) || artifacts[0];
    const updatePayload = {
      version: tauriConfig.version,
      identifier,
      pub_date: new Date().toISOString(),
      notes: `Atualização ${brand.appName} v${tauriConfig.version} (preserva banco SQLite local e configurações).`,
      platforms: {
        "windows-x86_64": {
          filename: primaryExe.filename,
          url: updateBaseUrl ? `${updateBaseUrl.replace(/\/$/, "")}/${primaryExe.filename}` : primaryExe.filename,
          sha256: primaryExe.sha256,
          size_bytes: primaryExe.sizeBytes,
        },
      },
    };

    // Assinatura Ed25519 opcional do manifesto de atualização (sem exigir certificado pago)
    const updaterKeyHex = (process.env.KONNEXY_UPDATER_ED25519_PRIVATE_KEY || "").trim();
    if (/^[0-9a-fA-F]{64}$/.test(updaterKeyHex)) {
      const pkcs8Prefix = Buffer.from("302e020100300506032b657004220420", "hex");
      const privKey = createPrivateKey({
        key: Buffer.concat([pkcs8Prefix, Buffer.from(updaterKeyHex, "hex")]),
        format: "der",
        type: "pkcs8",
      });
      const sig = cryptoSign(null, Buffer.from(JSON.stringify(updatePayload)), privKey).toString("hex");
      updatePayload.signature_ed25519 = sig;
    }

    fs.writeFileSync(path.join(outDir, "latest.json"), JSON.stringify(updatePayload, null, 2), "utf-8");

    console.log(`\n✔ Instaladores personalizados gravados em: ${outDir}`);
    for (const a of artifacts) {
      console.log(`  - ${a.filename} (${(a.sizeBytes / (1024 * 1024)).toFixed(2)} MiB) SHA-256: ${a.sha256}`);
    }
  } finally {
    // Restauração garantida do repositório (sem deixar alterações sujas nem forks)
    fs.writeFileSync(tauriConfigFile, originalTauriRaw, "utf-8");
    if (originalBrandRaw !== null && path.resolve(sourceBrandFile) !== path.resolve(defaultBrandFile)) {
      fs.writeFileSync(defaultBrandFile, originalBrandRaw, "utf-8");
    }
  }
}

main();
