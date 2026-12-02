import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { generateKeyPairSync, randomBytes, scryptSync } from 'node:crypto';
import { createCoreApp } from './index.js';
import {
  buildCanonicalLicenseMessage,
  derivePublicKeyHex,
  loadEd25519PrivateKey,
  signLicensePayload,
  verifyLicenseEnvelope,
} from './licenseCrypto.js';
import { createGatewayApp } from '../gateway/index.js';

/**
 * Armazenamento relacional em memória para exercitar o SQL real de `apps/core`
 * em testes automatizados sem alterar ou recriar o banco de produção Neon.
 */
function createTestSqlHarness() {
  const sessions = new Map();
  const limits = new Map();
  const companies = new Map();
  const installations = new Map();
  const licenses = new Map();
  const brandConfigs = new Map();
  const syncEvents = new Map();
  const auditLogs = [];

  const sql = async (strings, ...values) => {
    const query = strings.join('?').replace(/\s+/g, ' ').trim();

    if (query.startsWith('INSERT INTO admin_login_limits')) {
      const bucket = values[0] ?? 'admin';
      const cur = limits.get(bucket) || { attempts: 0 };
      cur.attempts += 1;
      limits.set(bucket, cur);
      return [{ attempts: cur.attempts }];
    }
    if (query.startsWith('DELETE FROM admin_login_limits')) {
      limits.delete(values[0]);
      return [];
    }
    if (query.startsWith('DELETE FROM admin_sessions WHERE expires_at')) {
      return [];
    }
    if (query.startsWith('INSERT INTO admin_sessions')) {
      sessions.set(values[0], {
        token_hash: values[0],
        expires_at: new Date(Date.now() + 8 * 3600 * 1000).toISOString(),
      });
      return [];
    }
    if (query.startsWith('SELECT token_hash, expires_at FROM admin_sessions')) {
      const row = sessions.get(values[0]);
      return row ? [row] : [];
    }
    if (query.startsWith('DELETE FROM admin_sessions WHERE token_hash')) {
      sessions.delete(values[0]);
      return [];
    }
    if (query.startsWith('INSERT INTO admin_audit_logs')) {
      auditLogs.unshift({
        id: globalThis.crypto.randomUUID(),
        action: values[0],
        entity_id: values[1] ?? null,
        actor_email: values[2] ?? null,
        ip_address: values[3] ?? null,
        created_at: new Date().toISOString(),
      });
      return [];
    }
    if (query.startsWith('INSERT INTO companies')) {
      const [id, name, tax_id] = values;
      companies.set(id, { id, name, tax_id, created_at: new Date().toISOString() });
      return [];
    }
    if (query.startsWith('SELECT id, name FROM companies WHERE id =')) {
      const c = companies.get(values[0]);
      return c ? [c] : [];
    }
    if (query.startsWith('SELECT id FROM companies WHERE id =')) {
      const c = companies.get(values[0]);
      return c ? [{ id: c.id }] : [];
    }
    if (query.includes('FROM companies c') && query.includes('installations_count')) {
      return [...companies.values()].map((c) => ({
        ...c,
        installations_count: [...installations.values()].filter((i) => i.company_id === c.id).length,
        active_licenses_count: [...licenses.values()].filter((l) => l.company_id === c.id && l.active).length,
      }));
    }
    if (query.startsWith('INSERT INTO installations')) {
      const [id, company_id, machine_id, label] = values;
      installations.set(id, {
        id,
        company_id,
        machine_id,
        label: label ?? null,
        active: true,
        sync_token_hash: null,
        last_seen_at: null,
        created_at: new Date().toISOString(),
      });
      return [];
    }
    if (query.startsWith('SELECT id, machine_id FROM installations')) {
      const inst = installations.get(values[0]);
      return inst && inst.company_id === values[1] ? [inst] : [];
    }
    if (query.startsWith('UPDATE installations SET sync_token_hash =')) {
      const [hash, id] = values;
      const inst = installations.get(id);
      if (!inst) return [];
      inst.sync_token_hash = hash;
      return [{ id: inst.id, company_id: inst.company_id, machine_id: inst.machine_id }];
    }
    if (query.includes('WHERE i.sync_token_hash =')) {
      const hash = values[0];
      const inst = [...installations.values()].find((i) => i.sync_token_hash === hash);
      if (!inst) return [];
      const c = companies.get(inst.company_id);
      return [{ ...inst, company_name: c?.name || '' }];
    }
    if (query.startsWith('UPDATE installations SET last_seen_at =')) {
      const inst = installations.get(values[0]);
      if (inst) inst.last_seen_at = new Date().toISOString();
      return [];
    }
    if (query.startsWith('INSERT INTO licenses')) {
      const [id, company_id, installation_id, plan, max_terminals, modules_enabled, expires_at, signed_payload, signature_ed25519] = values;
      licenses.set(id, {
        id,
        company_id,
        installation_id,
        plan,
        max_terminals,
        modules_enabled: JSON.parse(modules_enabled),
        expires_at,
        active: true,
        signed_payload: JSON.parse(signed_payload),
        signature_ed25519,
        created_at: new Date().toISOString(),
      });
      return [];
    }
    if (query.startsWith('INSERT INTO license_events')) {
      return [];
    }
    if (query.startsWith('INSERT INTO brand_configs')) {
      const [company_id, config] = values;
      brandConfigs.set(company_id, { company_id, config: JSON.parse(config), updated_at: new Date().toISOString() });
      return [];
    }
    if (query.startsWith('INSERT INTO sync_events')) {
      const [company_id, installation_id, event_id, payload] = values;
      const key = `${installation_id}:${event_id}`;
      if (syncEvents.has(key)) return [];
      syncEvents.set(key, { company_id, installation_id, event_id, payload: JSON.parse(payload), received_at: new Date().toISOString() });
      return [{ event_id }];
    }
    if (query.startsWith('SELECT event_id, installation_id, payload, received_at FROM sync_events')) {
      const companyId = values[0];
      const selfInstallationId = values[1];
      const hasSince = query.includes('received_at >');
      const sinceIso = hasSince ? values[2] : null;
      const limit = hasSince ? values[3] : values[2];
      return [...syncEvents.values()]
        .filter((e) => e.company_id === companyId && e.installation_id !== selfInstallationId)
        .filter((e) => !sinceIso || Date.parse(e.received_at) > Date.parse(sinceIso))
        .sort((a, b) => a.received_at.localeCompare(b.received_at))
        .slice(0, limit);
    }
    if (query.startsWith('SELECT COUNT(*)::int AS total_events')) {
      const count = [...syncEvents.values()].filter((e) => e.company_id === values[0] && e.installation_id === values[1]).length;
      return [{ total_events: count, last_received_at: null }];
    }
    if (query.startsWith('SELECT id, action, entity_id')) {
      return auditLogs;
    }

    return [];
  };

  return { sql, auditLogs, syncEvents };
}

function listen(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

test('Ed25519 license signing, canonical message format and tamper rejection', () => {
  const { privateKey } = generateKeyPairSync('ed25519');
  const pkcs8 = privateKey.export({ format: 'der', type: 'pkcs8' });
  const seedHex = pkcs8.subarray(pkcs8.length - 32).toString('hex');
  const pubHex = derivePublicKeyHex(loadEd25519PrivateKey(seedHex));

  const payload = {
    client_id: '11111111-2222-3333-4444-555555555555',
    client_name: 'Mercado Homologação',
    installation_id: 'KNX-AAAA-BBBB-CCCC',
    plan: 'Profissional',
    max_terminals: 3,
    modules_enabled: ['reports', 'pos', 'financial'],
    expires_at: '2027-12-31',
  };

  const canonical = buildCanonicalLicenseMessage(payload);
  assert.match(canonical, /^KONNEXY_LICENSE_V2\nclient_id=11111111-/);
  assert.ok(canonical.includes('modules_enabled=financial,pos,reports'));

  const klic = signLicensePayload(payload, seedHex);
  assert.equal(klic.algorithm, 'Ed25519');
  assert.equal(klic.signature.length, 128);
  assert.equal(verifyLicenseEnvelope(klic, pubHex), true);

  // Adulteração deve falhar
  const tampered = { ...klic, payload: { ...klic.payload, max_terminals: 99 } };
  assert.equal(verifyLicenseEnvelope(tampered, pubHex), false);
});

test('Gateway -> Core (PDV_CORE_URL) full commercial flow: CSRF, scrypt login, Ed25519 license, White Label & idempotent sync', async () => {
  // Configurar credenciais de teste temporárias apenas neste processo
  const salt = randomBytes(16).toString('hex');
  const password = 'SenhaComercialTeste#2026';
  const digest = scryptSync(password, Buffer.from(salt, 'hex'), 64, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  }).toString('hex');
  const { privateKey } = generateKeyPairSync('ed25519');
  const pkcs8 = privateKey.export({ format: 'der', type: 'pkcs8' });
  const edSeedHex = pkcs8.subarray(pkcs8.length - 32).toString('hex');
  const edPubHex = derivePublicKeyHex(loadEd25519PrivateKey(edSeedHex));

  process.env.ADMIN_EMAIL = 'admin@konnexy.test';
  process.env.ADMIN_PASSWORD_HASH = `${salt}:${digest}`;
  process.env.LICENSE_ED25519_PRIVATE_KEY = edSeedHex;
  delete process.env.VERCEL;
  process.env.NODE_ENV = 'test';

  const harness = createTestSqlHarness();
  const coreApp = createCoreApp({
    getDb: () => harness.sql,
    healthHandler: (req, res) => res.json({ ok: true }),
  });
  const core = await listen(coreApp);

  process.env.PDV_CORE_URL = core.url;
  const gatewayApp = createGatewayApp({ coreUrl: core.url });
  const gateway = await listen(gatewayApp);

  try {
    // 1. Health pelo Gateway -> Core
    const healthRes = await fetch(`${gateway.url}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.deepEqual(await healthRes.json(), { ok: true });

    // 2. CSRF protection (sem X-PDV-Request: 1 deve retornar 403)
    const csrfRes = await fetch(`${gateway.url}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@konnexy.test', password }),
    });
    assert.equal(csrfRes.status, 403);

    // 3. Senha incorreta deve retornar 401 e registrar auditoria LOGIN_FAILED
    const badLogin = await fetch(`${gateway.url}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PDV-Request': '1' },
      body: JSON.stringify({ email: 'admin@konnexy.test', password: 'errada' }),
    });
    assert.equal(badLogin.status, 401);
    assert.ok(harness.auditLogs.some((l) => l.action === 'LOGIN_FAILED'));

    // 4. Login válido via Gateway preservando cookie de sessão HttpOnly
    const loginRes = await fetch(`${gateway.url}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PDV-Request': '1' },
      body: JSON.stringify({ email: 'admin@konnexy.test', password }),
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get('set-cookie') || '';
    const sessionCookie = setCookie.split(';')[0];
    assert.ok(sessionCookie.includes('pdv_session='));

    // 5. Criar empresa, instalação, token de sync, licença Ed25519 e White Label
    const compRes = await fetch(`${gateway.url}/api/admin/companies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PDV-Request': '1', Cookie: sessionCookie },
      body: JSON.stringify({ name: 'Padaria Central', tax_id: '12345678000199' }),
    });
    assert.equal(compRes.status, 201);
    const { id: companyId } = await compRes.json();

    const instRes = await fetch(`${gateway.url}/api/admin/installations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PDV-Request': '1', Cookie: sessionCookie },
      body: JSON.stringify({ company_id: companyId, machine_id: 'KNX-1111-2222-3333', label: 'Caixa 01' }),
    });
    assert.equal(instRes.status, 201);
    const { id: installationId } = await instRes.json();

    const tokenRes = await fetch(`${gateway.url}/api/admin/installations/${installationId}/sync-token`, {
      method: 'POST',
      headers: { 'X-PDV-Request': '1', Cookie: sessionCookie },
    });
    assert.equal(tokenRes.status, 201);
    const { sync_token: syncToken } = await tokenRes.json();
    assert.ok(syncToken.startsWith('knx_sync_'));

    const licRes = await fetch(`${gateway.url}/api/admin/licenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PDV-Request': '1', Cookie: sessionCookie },
      body: JSON.stringify({
        company_id: companyId,
        installation_id: installationId,
        plan: 'Profissional',
        max_terminals: 2,
        expires_at: '2027-12-31',
        modules_enabled: ['pos', 'products', 'reports'],
      }),
    });
    assert.equal(licRes.status, 201);
    const { klic } = await licRes.json();
    assert.equal(verifyLicenseEnvelope(klic, edPubHex), true);

    const brandRes = await fetch(`${gateway.url}/api/admin/brand-configs/${companyId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-PDV-Request': '1', Cookie: sessionCookie },
      body: JSON.stringify({
        brandId: 'padaria-central',
        appName: 'Padaria Central PDV',
        companyName: 'Padaria Central Ltda',
        theme: { primaryColor: '#059669', accentColor: '#10b981' },
      }),
    });
    assert.equal(brandRes.status, 200);

    // 6. Sincronização real autenticada pelo Gateway (/api/sync/events) com idempotência
    const eventId = globalThis.crypto.randomUUID();
    const syncPayload = {
      events: [
        {
          event_id: eventId,
          entity_name: 'sales',
          entity_id: 'sale-001',
          operation: 'INSERT',
          payload: { total_cents: 4590 },
        },
      ],
    };

    const unauthSync = await fetch(`${gateway.url}/api/sync/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer token_invalido_123456789012345678901234567890' },
      body: JSON.stringify(syncPayload),
    });
    assert.equal(unauthSync.status, 401);

    const firstSync = await fetch(`${gateway.url}/api/sync/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${syncToken}` },
      body: JSON.stringify(syncPayload),
    });
    assert.equal(firstSync.status, 200);
    const firstJson = await firstSync.json();
    assert.deepEqual(firstJson.accepted_ids, [eventId]);
    assert.deepEqual(firstJson.duplicate_ids, []);

    // Replay do mesmo event_id deve ser reconhecido como duplicado sem erro
    const replaySync = await fetch(`${gateway.url}/api/sync/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${syncToken}` },
      body: JSON.stringify(syncPayload),
    });
    assert.equal(replaySync.status, 200);
    const replayJson = await replaySync.json();
    assert.deepEqual(replayJson.accepted_ids, []);
    assert.deepEqual(replayJson.duplicate_ids, [eventId]);

    // 6b. Multi-Caixa (GET /api/sync/events): Caixa 02 recebe evento do Caixa 01; Caixa 01 não recebe o próprio evento
    const inst2Res = await fetch(`${gateway.url}/api/admin/installations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PDV-Request': '1', Cookie: sessionCookie },
      body: JSON.stringify({ company_id: companyId, machine_id: 'KNX-4444-5555-6666', label: 'Caixa 02' }),
    });
    assert.equal(inst2Res.status, 201);
    const { id: installation2Id } = await inst2Res.json();

    const token2Res = await fetch(`${gateway.url}/api/admin/installations/${installation2Id}/sync-token`, {
      method: 'POST',
      headers: { 'X-PDV-Request': '1', Cookie: sessionCookie },
    });
    const { sync_token: syncToken2 } = await token2Res.json();

    const pullCaixa1 = await fetch(`${gateway.url}/api/sync/events`, {
      headers: { Authorization: `Bearer ${syncToken}` },
    });
    assert.equal(pullCaixa1.status, 200);
    const pullCaixa1Json = await pullCaixa1.json();
    assert.equal(pullCaixa1Json.events.length, 0);

    const pullCaixa2 = await fetch(`${gateway.url}/api/sync/events`, {
      headers: { Authorization: `Bearer ${syncToken2}` },
    });
    assert.equal(pullCaixa2.status, 200);
    const pullCaixa2Json = await pullCaixa2.json();
    assert.equal(pullCaixa2Json.events.length, 1);
    assert.equal(pullCaixa2Json.events[0].event_id, eventId);
    assert.equal(pullCaixa2Json.events[0].source_installation_id, installationId);

    // 6c. Isolamento estrito multi-tenant (P1): Empresa B NÃO pode ver eventos da Empresa A nem emitir licença cruzada
    const compBRes = await fetch(`${gateway.url}/api/admin/companies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PDV-Request': '1', Cookie: sessionCookie },
      body: JSON.stringify({ name: 'Farmácia Concorrente B', tax_id: '98765432000188' }),
    });
    assert.equal(compBRes.status, 201);
    const { id: companyBId } = await compBRes.json();

    const instBRes = await fetch(`${gateway.url}/api/admin/installations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PDV-Request': '1', Cookie: sessionCookie },
      body: JSON.stringify({ company_id: companyBId, machine_id: 'KNX-9999-8888-7777', label: 'Caixa B1' }),
    });
    assert.equal(instBRes.status, 201);
    const { id: installationBId } = await instBRes.json();

    const tokenBRes = await fetch(`${gateway.url}/api/admin/installations/${installationBId}/sync-token`, {
      method: 'POST',
      headers: { 'X-PDV-Request': '1', Cookie: sessionCookie },
    });
    const { sync_token: syncTokenB } = await tokenBRes.json();

    // Empresa B puxa eventos -> deve receber ZERO eventos da Empresa A
    const pullCompanyB = await fetch(`${gateway.url}/api/sync/events`, {
      headers: { Authorization: `Bearer ${syncTokenB}` },
    });
    assert.equal(pullCompanyB.status, 200);
    const pullCompanyBJson = await pullCompanyB.json();
    assert.equal(pullCompanyBJson.events.length, 0, 'Isolamento multi-tenant: Empresa B jamais pode ler eventos da Empresa A');

    // Tentativa de emitir licença para instalação da Empresa A usando company_id da Empresa B deve falhar (400/404)
    const crossTenantLic = await fetch(`${gateway.url}/api/admin/licenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PDV-Request': '1', Cookie: sessionCookie },
      body: JSON.stringify({
        company_id: companyBId,
        installation_id: installationId, // pertence à Empresa A!
        plan: 'Profissional',
        max_terminals: 1,
        expires_at: '2027-12-31',
        modules_enabled: ['pos'],
      }),
    });
    assert.ok(crossTenantLic.status === 400 || crossTenantLic.status === 404, 'Licença cruzada entre empresas deve ser rejeitada');

    // 7. Logout invalida sessão
    const logoutRes = await fetch(`${gateway.url}/api/admin/logout`, {
      method: 'POST',
      headers: { 'X-PDV-Request': '1', Cookie: sessionCookie },
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await fetch(`${gateway.url}/api/admin/me`, {
      headers: { Cookie: sessionCookie },
    });
    assert.equal(afterLogout.status, 401);
  } finally {
    gateway.server.close();
    core.server.close();
  }
});
