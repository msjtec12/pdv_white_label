import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';

// Prefixo DER PKCS#8 para chave privada Ed25519 de 32 bytes (RFC 8410)
const ED25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');
// Prefixo DER SPKI para chave pública Ed25519 de 32 bytes (RFC 8410)
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

/**
 * Serialização canônica determinística idêntica entre Node.js (Cloud Core) e Rust (Desktop).
 * Evita divergências de ordem de chaves JSON ou espaços em branco.
 */
export function buildCanonicalLicenseMessage(payload) {
  const modules = Array.isArray(payload.modules_enabled)
    ? [...payload.modules_enabled].map((m) => String(m).trim()).filter(Boolean).sort()
    : [];

  return [
    'KONNEXY_LICENSE_V2',
    `client_id=${String(payload.client_id ?? '').trim()}`,
    `client_name=${String(payload.client_name ?? '').trim()}`,
    `installation_id=${String(payload.installation_id ?? '').trim()}`,
    `plan=${String(payload.plan ?? '').trim()}`,
    `max_terminals=${Number(payload.max_terminals)}`,
    `modules_enabled=${modules.join(',')}`,
    `expires_at=${String(payload.expires_at ?? '').trim()}`,
  ].join('\n');
}

/**
 * Carrega chave privada Ed25519 a partir de:
 * - hex de 64 caracteres (seed raw de 32 bytes), ou
 * - PEM PKCS#8 (com \n literais ou quebras reais).
 */
export function loadEd25519PrivateKey(rawInput) {
  if (!rawInput || typeof rawInput !== 'string') {
    return null;
  }
  const trimmed = rawInput.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    const der = Buffer.concat([ED25519_PKCS8_PREFIX, Buffer.from(trimmed, 'hex')]);
    return createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
  }
  if (trimmed.includes('BEGIN PRIVATE KEY')) {
    const pem = trimmed.replace(/\\n/g, '\n');
    return createPrivateKey({ key: pem, format: 'pem', type: 'pkcs8' });
  }
  return null;
}

/**
 * Extrai a chave pública Ed25519 em formato hex de 64 caracteres (32 bytes brutos)
 * para incorporação em tempo de compilação no aplicativo desktop.
 */
export function derivePublicKeyHex(privateKey) {
  const pubKey = createPublicKey(privateKey);
  const spkiDer = pubKey.export({ format: 'der', type: 'spki' });
  if (spkiDer.length < 32) {
    throw new Error('Chave pública Ed25519 inválida');
  }
  return spkiDer.subarray(spkiDer.length - 32).toString('hex');
}

export function loadEd25519PublicKeyFromHex(publicKeyHex) {
  if (!publicKeyHex || !/^[0-9a-fA-F]{64}$/.test(publicKeyHex.trim())) {
    return null;
  }
  const der = Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(publicKeyHex.trim(), 'hex')]);
  return createPublicKey({ key: der, format: 'der', type: 'spki' });
}

/**
 * Assina um payload de licença usando Ed25519 e retorna o envelope .klic completo.
 */
export function signLicensePayload(payload, privateKeyRaw) {
  const privateKey = loadEd25519PrivateKey(privateKeyRaw);
  if (!privateKey) {
    throw new Error('Chave privada Ed25519 (LICENSE_ED25519_PRIVATE_KEY) não configurada ou inválida.');
  }

  const normalizedPayload = {
    client_id: String(payload.client_id).trim(),
    client_name: String(payload.client_name).trim(),
    installation_id: String(payload.installation_id).trim(),
    plan: String(payload.plan).trim(),
    max_terminals: Number(payload.max_terminals),
    modules_enabled: [...(payload.modules_enabled || [])].map((m) => String(m).trim()).filter(Boolean).sort(),
    expires_at: String(payload.expires_at).trim(),
  };

  const message = Buffer.from(buildCanonicalLicenseMessage(normalizedPayload), 'utf8');
  const signatureHex = sign(null, message, privateKey).toString('hex');

  return {
    version: 2,
    algorithm: 'Ed25519',
    payload: normalizedPayload,
    signature: signatureHex,
  };
}

/**
 * Verifica assinatura Ed25519 de um arquivo .klic usando apenas a chave pública (hex de 64 chars).
 */
export function verifyLicenseEnvelope(envelope, publicKeyHex) {
  if (!envelope || typeof envelope !== 'object' || !envelope.payload || typeof envelope.signature !== 'string') {
    return false;
  }
  if (!/^[0-9a-fA-F]{128}$/.test(envelope.signature)) {
    return false;
  }
  const publicKey = loadEd25519PublicKeyFromHex(publicKeyHex);
  if (!publicKey) {
    return false;
  }
  const message = Buffer.from(buildCanonicalLicenseMessage(envelope.payload), 'utf8');
  return verify(null, message, publicKey, Buffer.from(envelope.signature, 'hex'));
}
