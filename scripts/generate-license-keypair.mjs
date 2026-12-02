/**
 * Utilitário CLI de infraestrutura (uso exclusivo do operador comercial / DevOps).
 * NUNCA incorporar a chave privada gerada ao código-fonte, Git ou aplicativo desktop.
 *
 * Uso:
 *   node scripts/generate-license-keypair.mjs
 *   node scripts/generate-license-keypair.mjs --admin-password="SuaSenhaForteAqui"
 */

import { generateKeyPairSync, randomBytes, scryptSync } from 'node:crypto';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const pkcs8 = privateKey.export({ format: 'der', type: 'pkcs8' });
const spki = publicKey.export({ format: 'der', type: 'spki' });

const privateSeedHex = pkcs8.subarray(pkcs8.length - 32).toString('hex');
const publicKeyHex = spki.subarray(spki.length - 32).toString('hex');

console.log('==================================================================');
console.log(' KONNEXY PDV — GERAÇÃO DE CHAVES ED25519 (USO EXCLUSIVO SERVIDOR) ');
console.log('==================================================================');
console.log('\n[1] Configurar APENAS no serviço Core na Vercel (NUNCA no app desktop):');
console.log(`LICENSE_ED25519_PRIVATE_KEY=${privateSeedHex}`);
console.log('\n[2] Incorporar no build dos instaladores desktop (chave pública):');
console.log(`KONNEXY_LICENSE_PUBLIC_KEY_HEX=${publicKeyHex}`);

const pwdArg = process.argv.find((a) => a.startsWith('--admin-password='));
if (pwdArg) {
  const password = pwdArg.slice('--admin-password='.length);
  if (password.length < 10) {
    console.error('\nErro: a senha administrativa deve ter pelo menos 10 caracteres.');
    process.exit(1);
  }
  const salt = randomBytes(16).toString('hex');
  const digest = scryptSync(password, Buffer.from(salt, 'hex'), 64, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  }).toString('hex');
  console.log('\n[3] Configurar no serviço Core na Vercel (ADMIN_PASSWORD_HASH):');
  console.log(`ADMIN_PASSWORD_HASH=${salt}:${digest}`);
}
console.log('\n==================================================================\n');
