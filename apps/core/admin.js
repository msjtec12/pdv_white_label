import { randomBytes, createHash, timingSafeEqual, scrypt as scryptCb } from 'node:crypto';
import { promisify } from 'node:util';
import {
  derivePublicKeyHex,
  loadEd25519PrivateKey,
  signLicensePayload,
} from './licenseCrypto.js';

const scrypt = promisify(scryptCb);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const VALID_MODULES = new Set([
  'dashboard',
  'pos',
  'products',
  'inventory',
  'purchases',
  'suppliers',
  'customers',
  'financial',
  'reports',
  'backup',
  'sync',
  'license',
  'users',
  'audit',
  'settings',
]);

function sha256Hex(v) {
  return createHash('sha256').update(v).digest('hex');
}

function safeEqual(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function isSecureRequest(req) {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https' || process.env.VERCEL === '1' || process.env.NODE_ENV === 'production';
}

function getClientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return (fwd || req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

function readSessionCookie(req) {
  const raw = String(req.headers.cookie || '');
  const parts = raw.split(';').map((v) => v.trim());
  for (const name of ['__Host-pdv_session=', 'pdv_session=']) {
    const found = parts.find((v) => v.startsWith(name));
    if (found) return found.slice(name.length);
  }
  return '';
}

function setSessionCookie(req, res, value, maxAgeSeconds) {
  const secure = isSecureRequest(req);
  const cookieName = secure ? '__Host-pdv_session' : 'pdv_session';
  const flags = secure
    ? `Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}`
    : `Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}`;
  res.setHeader('Set-Cookie', `${cookieName}=${value}; ${flags}`);
}

function randomUUID() {
  return globalThis.crypto.randomUUID();
}

async function recordAudit(sql, action, entityId, actorEmail, ipAddress, metadata = {}) {
  try {
    await sql`
      INSERT INTO admin_audit_logs (action, entity_id, actor_email, ip_address, metadata)
      VALUES (${action}, ${entityId || null}, ${actorEmail || null}, ${ipAddress || null}, ${JSON.stringify(metadata)}::jsonb)
    `;
  } catch {
    // Fallback compatível com schema 002 antes da migration 003
    await sql`INSERT INTO admin_audit_logs (action, entity_id) VALUES (${action}, ${entityId || null})`;
  }
}

export function registerAdmin(app, getDb) {
  // Cabeçalhos de segurança e proteção CSRF em todas as rotas administrativas
  app.use('/api/admin', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['x-pdv-request'] !== '1') {
      return res.status(403).json({ error: 'Solicitação inválida (cabeçalho CSRF ausente)' });
    }
    return next();
  });

  // POST /api/admin/login
  app.post('/api/admin/login', async (req, res, next) => {
    try {
      const configuredHash = process.env.ADMIN_PASSWORD_HASH;
      const configuredEmail = process.env.ADMIN_EMAIL;
      if (!configuredHash || !configuredEmail) {
        return res.status(503).json({ error: 'Acesso administrativo não configurado no servidor' });
      }
      const [salt, digest] = configuredHash.split(':');
      if (!/^[0-9a-f]{32}$/i.test(salt || '') || !/^[0-9a-f]{128}$/i.test(digest || '')) {
        return res.status(503).json({ error: 'Formato de ADMIN_PASSWORD_HASH inválido no servidor' });
      }

      const { email, password } = req.body || {};
      if (typeof email !== 'string' || typeof password !== 'string' || password.length > 256 || email.length > 254 || !email.trim() || !password) {
        return res.status(400).json({ error: 'Informe e-mail e senha válidos' });
      }

      const sql = getDb();
      const ip = getClientIp(req);
      const ipBucket = `ip:${ip}`;

      // Proteção dupla contra força bruta: por IP (10 tentativas / 15 min) e global (30 tentativas / 15 min)
      const [ipLimit] = await sql`
        INSERT INTO admin_login_limits (bucket, attempts)
        VALUES (${ipBucket}, 1)
        ON CONFLICT (bucket) DO UPDATE SET
          attempts = CASE WHEN admin_login_limits.window_start < now() - interval '15 minutes' THEN 1 ELSE admin_login_limits.attempts + 1 END,
          window_start = CASE WHEN admin_login_limits.window_start < now() - interval '15 minutes' THEN now() ELSE admin_login_limits.window_start END
        RETURNING attempts
      `;
      const [globalLimit] = await sql`
        INSERT INTO admin_login_limits (bucket, attempts)
        VALUES ('admin', 1)
        ON CONFLICT (bucket) DO UPDATE SET
          attempts = CASE WHEN admin_login_limits.window_start < now() - interval '15 minutes' THEN 1 ELSE admin_login_limits.attempts + 1 END,
          window_start = CASE WHEN admin_login_limits.window_start < now() - interval '15 minutes' THEN now() ELSE admin_login_limits.window_start END
        RETURNING attempts
      `;

      if (ipLimit.attempts > 10 || globalLimit.attempts > 30) {
        await recordAudit(sql, 'LOGIN_RATE_LIMITED', null, email.trim().toLowerCase(), ip, {
          ip_attempts: ipLimit.attempts,
          global_attempts: globalLimit.attempts,
        });
        return res.status(429).json({ error: 'Limite temporário de tentativas atingido. Aguarde 15 minutos.' });
      }

      const derived = (
        await scrypt(password, Buffer.from(salt, 'hex'), 64, {
          N: 32768,
          r: 8,
          p: 1,
          maxmem: 64 * 1024 * 1024,
        })
      ).toString('hex');

      const emailMatches = safeEqual(email.trim().toLowerCase(), configuredEmail.trim().toLowerCase());
      const passMatches = safeEqual(derived, digest.toLowerCase());

      if (!emailMatches || !passMatches) {
        await recordAudit(sql, 'LOGIN_FAILED', null, email.trim().toLowerCase(), ip, {});
        return res.status(401).json({ error: 'Credenciais inválidas' });
      }

      // Limpar sessões expiradas e criar nova sessão persistente
      const token = randomBytes(32).toString('hex');
      const tokenHash = sha256Hex(token);
      const userAgent = String(req.headers['user-agent'] || '').slice(0, 200);

      await sql`DELETE FROM admin_sessions WHERE expires_at <= now()`;
      try {
        await sql`
          INSERT INTO admin_sessions (token_hash, expires_at, ip_address, user_agent)
          VALUES (${tokenHash}, now() + interval '8 hours', ${ip}, ${userAgent})
        `;
      } catch {
        await sql`INSERT INTO admin_sessions (token_hash, expires_at) VALUES (${tokenHash}, now() + interval '8 hours')`;
      }

      // Reset do bucket do IP após login bem-sucedido
      await sql`DELETE FROM admin_login_limits WHERE bucket = ${ipBucket}`;
      await recordAudit(sql, 'LOGIN', null, configuredEmail.trim().toLowerCase(), ip, {});

      setSessionCookie(req, res, token, 28800);
      return res.json({
        ok: true,
        admin: {
          email: configuredEmail.trim().toLowerCase(),
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  // Middleware de autenticação obrigatória para todas as rotas /api/admin/* abaixo
  app.use('/api/admin', async (req, res, next) => {
    try {
      const token = readSessionCookie(req);
      if (!/^[0-9a-f]{64}$/i.test(token)) {
        return res.status(401).json({ error: 'Autenticação necessária' });
      }
      const sql = getDb();
      const rows = await sql`
        SELECT token_hash, expires_at
        FROM admin_sessions
        WHERE token_hash = ${sha256Hex(token)} AND expires_at > now()
        LIMIT 1
      `;
      if (!rows.length) {
        return res.status(401).json({ error: 'Sessão expirada ou revogada' });
      }
      req.adminSession = {
        tokenHash: rows[0].token_hash,
        expiresAt: rows[0].expires_at,
        email: (process.env.ADMIN_EMAIL || 'admin@konnexy.com.br').trim().toLowerCase(),
        ip: getClientIp(req),
      };
      return next();
    } catch (err) {
      return next(err);
    }
  });

  // GET /api/admin/me
  app.get('/api/admin/me', (req, res) => {
    return res.json({
      authenticated: true,
      email: req.adminSession.email,
      expires_at: req.adminSession.expiresAt,
    });
  });

  // POST /api/admin/logout
  app.post('/api/admin/logout', async (req, res, next) => {
    try {
      const sql = getDb();
      await sql`DELETE FROM admin_sessions WHERE token_hash = ${req.adminSession.tokenHash}`;
      await recordAudit(sql, 'LOGOUT', null, req.adminSession.email, req.adminSession.ip, {});
      setSessionCookie(req, res, '', 0);
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  // GET /api/admin/dashboard
  app.get('/api/admin/dashboard', async (req, res, next) => {
    try {
      const sql = getDb();
      const [companiesRow] = await sql`SELECT COUNT(*)::int AS total FROM companies`;
      const [instRow] = await sql`
        SELECT COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE active = true)::int AS active
        FROM installations
      `;
      const [licRow] = await sql`
        SELECT COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE active = true AND expires_at > now())::int AS active,
               COUNT(*) FILTER (WHERE active = true AND expires_at <= now())::int AS expired
        FROM licenses
      `;
      const [syncRow] = await sql`
        SELECT COUNT(*)::int AS total,
               MAX(received_at) AS last_event_at
        FROM sync_events
      `;
      const recentAudit = await sql`
        SELECT id, action, entity_id, created_at
        FROM admin_audit_logs
        ORDER BY created_at DESC
        LIMIT 12
      `;

      const privKey = loadEd25519PrivateKey(process.env.LICENSE_ED25519_PRIVATE_KEY);

      return res.json({
        companies_total: companiesRow?.total ?? 0,
        installations_total: instRow?.total ?? 0,
        installations_active: instRow?.active ?? 0,
        licenses_total: licRow?.total ?? 0,
        licenses_active: licRow?.active ?? 0,
        licenses_expired: licRow?.expired ?? 0,
        sync_events_total: syncRow?.total ?? 0,
        last_sync_event_at: syncRow?.last_event_at ?? null,
        ed25519_configured: Boolean(privKey),
        ed25519_public_key_hex: privKey ? derivePublicKeyHex(privKey) : null,
        recent_audit: recentAudit,
      });
    } catch (err) {
      return next(err);
    }
  });

  // --- EMPRESAS ---
  app.get('/api/admin/companies', async (req, res, next) => {
    try {
      const sql = getDb();
      const rows = await sql`
        SELECT c.id, c.name, c.tax_id, c.created_at,
               (SELECT COUNT(*)::int FROM installations i WHERE i.company_id = c.id) AS installations_count,
               (SELECT COUNT(*)::int FROM licenses l WHERE l.company_id = c.id AND l.active = true AND l.expires_at > now()) AS active_licenses_count
        FROM companies c
        ORDER BY c.created_at DESC
        LIMIT 500
      `;
      return res.json(rows);
    } catch (err) {
      return next(err);
    }
  });

  app.post('/api/admin/companies', async (req, res, next) => {
    try {
      const { name, tax_id } = req.body || {};
      const cleanTax = tax_id == null || tax_id === '' ? null : String(tax_id).replace(/\D/g, '');
      if (typeof name !== 'string' || !name.trim() || name.trim().length > 160 || (cleanTax !== null && !/^\d{14}$/.test(cleanTax))) {
        return res.status(400).json({ error: 'Informe nome válido e CNPJ de 14 dígitos (opcional)' });
      }
      const sql = getDb();
      const id = randomUUID();
      await sql`INSERT INTO companies (id, name, tax_id) VALUES (${id}, ${name.trim()}, ${cleanTax})`;
      await recordAudit(sql, 'COMPANY_CREATED', id, req.adminSession.email, req.adminSession.ip, { name: name.trim(), tax_id: cleanTax });
      return res.status(201).json({ id, name: name.trim(), tax_id: cleanTax });
    } catch (err) {
      return next(err);
    }
  });

  app.patch('/api/admin/companies/:id', async (req, res, next) => {
    try {
      const { id } = req.params;
      if (!UUID_RE.test(id)) return res.status(400).json({ error: 'ID de empresa inválido' });
      const { name, tax_id } = req.body || {};
      const cleanTax = tax_id == null || tax_id === '' ? null : String(tax_id).replace(/\D/g, '');
      if (typeof name !== 'string' || !name.trim() || name.trim().length > 160 || (cleanTax !== null && !/^\d{14}$/.test(cleanTax))) {
        return res.status(400).json({ error: 'Informe nome válido e CNPJ de 14 dígitos (opcional)' });
      }
      const sql = getDb();
      const updated = await sql`
        UPDATE companies SET name = ${name.trim()}, tax_id = ${cleanTax}
        WHERE id = ${id}
        RETURNING id, name, tax_id, created_at
      `;
      if (!updated.length) return res.status(404).json({ error: 'Empresa não encontrada' });
      await recordAudit(sql, 'COMPANY_UPDATED', id, req.adminSession.email, req.adminSession.ip, { name: name.trim() });
      return res.json(updated[0]);
    } catch (err) {
      return next(err);
    }
  });

  // --- INSTALAÇÕES ---
  app.get('/api/admin/installations', async (req, res, next) => {
    try {
      const sql = getDb();
      const rows = await sql`
        SELECT i.id, i.company_id, i.machine_id, i.active, i.created_at,
               c.name AS company_name,
               (i.sync_token_hash IS NOT NULL) AS has_sync_token,
               i.label,
               i.last_seen_at
        FROM installations i
        JOIN companies c ON c.id = i.company_id
        ORDER BY i.created_at DESC
        LIMIT 500
      `;
      return res.json(rows);
    } catch (err) {
      return next(err);
    }
  });

  app.post('/api/admin/installations', async (req, res, next) => {
    try {
      const { company_id, machine_id, label } = req.body || {};
      if (!UUID_RE.test(company_id || '') || typeof machine_id !== 'string' || !machine_id.trim() || machine_id.trim().length > 128) {
        return res.status(400).json({ error: 'Empresa ou Machine ID inválido' });
      }
      const cleanLabel = typeof label === 'string' && label.trim() ? label.trim().slice(0, 120) : null;
      const sql = getDb();
      const id = randomUUID();
      try {
        await sql`
          INSERT INTO installations (id, company_id, machine_id, label)
          VALUES (${id}, ${company_id}, ${machine_id.trim()}, ${cleanLabel})
        `;
      } catch {
        await sql`
          INSERT INTO installations (id, company_id, machine_id)
          VALUES (${id}, ${company_id}, ${machine_id.trim()})
        `;
      }
      await recordAudit(sql, 'INSTALLATION_CREATED', id, req.adminSession.email, req.adminSession.ip, {
        company_id,
        machine_id: machine_id.trim(),
      });
      return res.status(201).json({ id });
    } catch (err) {
      return next(err);
    }
  });

  app.patch('/api/admin/installations/:id', async (req, res, next) => {
    try {
      const { id } = req.params;
      if (!UUID_RE.test(id)) return res.status(400).json({ error: 'ID de instalação inválido' });
      const { active, label } = req.body || {};
      if (typeof active !== 'boolean' && label === undefined) {
        return res.status(400).json({ error: 'Informe active (boolean) ou label' });
      }
      const sql = getDb();
      const current = await sql`SELECT id, active, label FROM installations WHERE id = ${id}`;
      if (!current.length) return res.status(404).json({ error: 'Instalação não encontrada' });

      const nextActive = typeof active === 'boolean' ? active : current[0].active;
      const nextLabel = label === undefined ? current[0].label : (typeof label === 'string' && label.trim() ? label.trim().slice(0, 120) : null);

      const updated = await sql`
        UPDATE installations
        SET active = ${nextActive}, label = ${nextLabel}
        WHERE id = ${id}
        RETURNING id, company_id, machine_id, active, label, created_at
      `;
      await recordAudit(sql, nextActive ? 'INSTALLATION_ACTIVATED' : 'INSTALLATION_DEACTIVATED', id, req.adminSession.email, req.adminSession.ip, {
        active: nextActive,
      });
      return res.json(updated[0]);
    } catch (err) {
      return next(err);
    }
  });

  // Gerar ou rotacionar token Bearer de sincronização para uma instalação desktop
  app.post('/api/admin/installations/:id/sync-token', async (req, res, next) => {
    try {
      const { id } = req.params;
      if (!UUID_RE.test(id)) return res.status(400).json({ error: 'ID de instalação inválido' });

      const sql = getDb();
      const rawToken = `knx_sync_${randomBytes(32).toString('hex')}`;
      const tokenHash = sha256Hex(rawToken);

      const updated = await sql`
        UPDATE installations
        SET sync_token_hash = ${tokenHash}
        WHERE id = ${id}
        RETURNING id, company_id, machine_id
      `;
      if (!updated.length) return res.status(404).json({ error: 'Instalação não encontrada' });

      await recordAudit(sql, 'SYNC_TOKEN_ROTATED', id, req.adminSession.email, req.adminSession.ip, {
        machine_id: updated[0].machine_id,
      });

      // Retorna o token em claro UMA ÚNICA VEZ; apenas o hash SHA-256 fica no Neon
      return res.status(201).json({
        installation_id: updated[0].id,
        company_id: updated[0].company_id,
        machine_id: updated[0].machine_id,
        sync_token: rawToken,
      });
    } catch (err) {
      return next(err);
    }
  });

  // --- LICENÇAS OFFLINE ED25519 ---
  app.get('/api/admin/license-public-key', (req, res) => {
    const privKey = loadEd25519PrivateKey(process.env.LICENSE_ED25519_PRIVATE_KEY);
    if (!privKey) {
      return res.status(503).json({
        configured: false,
        error: 'LICENSE_ED25519_PRIVATE_KEY não configurada no serviço core',
      });
    }
    return res.json({
      configured: true,
      algorithm: 'Ed25519',
      public_key_hex: derivePublicKeyHex(privKey),
    });
  });

  app.get('/api/admin/licenses', async (req, res, next) => {
    try {
      const sql = getDb();
      const rows = await sql`
        SELECT l.id, l.company_id, c.name AS company_name,
               l.installation_id, i.machine_id,
               l.plan, l.max_terminals, l.modules_enabled,
               l.expires_at, l.active, l.created_at,
               l.signed_payload, l.signature_ed25519
        FROM licenses l
        JOIN companies c ON c.id = l.company_id
        LEFT JOIN installations i ON i.id = l.installation_id
        ORDER BY l.created_at DESC
        LIMIT 500
      `;
      return res.json(rows);
    } catch (err) {
      return next(err);
    }
  });

  app.post('/api/admin/licenses', async (req, res, next) => {
    try {
      const privateKeyRaw = process.env.LICENSE_ED25519_PRIVATE_KEY;
      if (!loadEd25519PrivateKey(privateKeyRaw)) {
        return res.status(503).json({
          error: 'Emissão indisponível: variável LICENSE_ED25519_PRIVATE_KEY não configurada no servidor.',
        });
      }

      const { company_id, installation_id, plan, max_terminals, modules_enabled, expires_at } = req.body || {};
      if (!UUID_RE.test(company_id || '')) {
        return res.status(400).json({ error: 'Selecione uma empresa válida' });
      }
      if (installation_id != null && installation_id !== '' && !UUID_RE.test(installation_id)) {
        return res.status(400).json({ error: 'ID de instalação inválido' });
      }
      if (typeof plan !== 'string' || !plan.trim() || plan.trim().length > 64) {
        return res.status(400).json({ error: 'Informe o nome do plano' });
      }
      const maxTerm = Number(max_terminals ?? 1);
      if (!Number.isInteger(maxTerm) || maxTerm < 1 || maxTerm > 500) {
        return res.status(400).json({ error: 'Quantidade de terminais deve ser um inteiro entre 1 e 500' });
      }
      if (typeof expires_at !== 'string' || !ISO_DATE_RE.test(expires_at.trim())) {
        return res.status(400).json({ error: 'Informe a data de expiração no formato AAAA-MM-DD' });
      }
      const modules = Array.isArray(modules_enabled)
        ? [...new Set(modules_enabled.map((m) => String(m).trim()).filter((m) => VALID_MODULES.has(m)))].sort()
        : ['customers', 'financial', 'inventory', 'pos', 'products', 'purchases', 'reports'];
      if (!modules.length) {
        return res.status(400).json({ error: 'Selecione ao menos um módulo habilitado' });
      }

      const sql = getDb();
      const companies = await sql`SELECT id, name FROM companies WHERE id = ${company_id}`;
      if (!companies.length) return res.status(404).json({ error: 'Empresa não encontrada' });

      let machineId = '*';
      let instUuid = null;
      if (installation_id) {
        const insts = await sql`
          SELECT id, machine_id FROM installations
          WHERE id = ${installation_id} AND company_id = ${company_id}
        `;
        if (!insts.length) {
          return res.status(404).json({ error: 'Instalação não encontrada para a empresa selecionada' });
        }
        machineId = insts[0].machine_id;
        instUuid = insts[0].id;
      }

      const licenseId = randomUUID();
      const envelope = signLicensePayload(
        {
          client_id: company_id,
          client_name: companies[0].name,
          installation_id: machineId,
          plan: plan.trim(),
          max_terminals: maxTerm,
          modules_enabled: modules,
          expires_at: expires_at.trim(),
        },
        privateKeyRaw
      );

      const expiresTs = `${expires_at.trim()}T23:59:59Z`;
      await sql`
        INSERT INTO licenses (
          id, company_id, installation_id, plan, max_terminals,
          modules_enabled, expires_at, active, signed_payload, signature_ed25519
        ) VALUES (
          ${licenseId}, ${company_id}, ${instUuid}, ${plan.trim()}, ${maxTerm},
          ${JSON.stringify(modules)}::jsonb, ${expiresTs}::timestamptz, true,
          ${JSON.stringify(envelope)}::jsonb, ${envelope.signature}
        )
      `;
      await sql`INSERT INTO license_events (license_id, event_type) VALUES (${licenseId}, 'ISSUED_ED25519')`;
      await recordAudit(sql, 'LICENSE_ISSUED', licenseId, req.adminSession.email, req.adminSession.ip, {
        company_id,
        machine_id: machineId,
        plan: plan.trim(),
        expires_at: expires_at.trim(),
      });

      return res.status(201).json({
        id: licenseId,
        klic: envelope,
      });
    } catch (err) {
      return next(err);
    }
  });

  app.patch('/api/admin/licenses/:id/revoke', async (req, res, next) => {
    try {
      const { id } = req.params;
      if (!UUID_RE.test(id)) return res.status(400).json({ error: 'ID de licença inválido' });
      const sql = getDb();
      const updated = await sql`
        UPDATE licenses SET active = false WHERE id = ${id} RETURNING id, company_id
      `;
      if (!updated.length) return res.status(404).json({ error: 'Licença não encontrada' });
      await sql`INSERT INTO license_events (license_id, event_type) VALUES (${id}, 'REVOKED')`;
      await recordAudit(sql, 'LICENSE_REVOKED', id, req.adminSession.email, req.adminSession.ip, {
        company_id: updated[0].company_id,
      });
      return res.json({ ok: true, id });
    } catch (err) {
      return next(err);
    }
  });

  // --- CONFIGURAÇÕES WHITE LABEL (brand_configs) ---
  app.get('/api/admin/brand-configs', async (req, res, next) => {
    try {
      const sql = getDb();
      const rows = await sql`
        SELECT c.id AS company_id, c.name AS company_name, c.tax_id,
               b.config, b.updated_at
        FROM companies c
        LEFT JOIN brand_configs b ON b.company_id = c.id
        ORDER BY c.created_at DESC
        LIMIT 500
      `;
      return res.json(rows);
    } catch (err) {
      return next(err);
    }
  });

  app.get('/api/admin/brand-configs/:companyId', async (req, res, next) => {
    try {
      const { companyId } = req.params;
      if (!UUID_RE.test(companyId)) return res.status(400).json({ error: 'ID de empresa inválido' });
      const sql = getDb();
      const rows = await sql`
        SELECT c.id AS company_id, c.name AS company_name, c.tax_id,
               b.config, b.updated_at
        FROM companies c
        LEFT JOIN brand_configs b ON b.company_id = c.id
        WHERE c.id = ${companyId}
      `;
      if (!rows.length) return res.status(404).json({ error: 'Empresa não encontrada' });
      return res.json(rows[0]);
    } catch (err) {
      return next(err);
    }
  });

  app.put('/api/admin/brand-configs/:companyId', async (req, res, next) => {
    try {
      const { companyId } = req.params;
      if (!UUID_RE.test(companyId)) return res.status(400).json({ error: 'ID de empresa inválido' });
      const cfg = req.body || {};

      if (typeof cfg.appName !== 'string' || !cfg.appName.trim() || cfg.appName.length > 80) {
        return res.status(400).json({ error: 'Nome do aplicativo (appName) obrigatório (máx. 80 caracteres)' });
      }
      if (typeof cfg.brandId !== 'string' || !/^[a-z0-9][a-z0-9-_]{1,48}$/i.test(cfg.brandId.trim())) {
        return res.status(400).json({ error: 'brandId deve conter apenas letras, números, hífen ou underscore' });
      }
      const primaryColor = cfg.theme?.primaryColor || '#0284c7';
      const accentColor = cfg.theme?.accentColor || '#0ea5e9';
      if (!HEX_COLOR_RE.test(primaryColor) || !HEX_COLOR_RE.test(accentColor)) {
        return res.status(400).json({ error: 'Cores primária e destaque devem estar no formato hexadecimal (#RRGGBB)' });
      }

      const normalizedConfig = {
        brandId: cfg.brandId.trim().toLowerCase(),
        appName: cfg.appName.trim(),
        companyName: String(cfg.companyName || cfg.appName).trim().slice(0, 160),
        tradeName: String(cfg.tradeName || cfg.appName).trim().slice(0, 160),
        cnpj: String(cfg.cnpj || '').trim().slice(0, 24),
        ie: String(cfg.ie || '').trim().slice(0, 32),
        phone: String(cfg.phone || '').trim().slice(0, 32),
        email: String(cfg.email || '').trim().slice(0, 120),
        address: {
          street: String(cfg.address?.street || '').trim().slice(0, 120),
          number: String(cfg.address?.number || '').trim().slice(0, 20),
          neighborhood: String(cfg.address?.neighborhood || '').trim().slice(0, 80),
          city: String(cfg.address?.city || '').trim().slice(0, 80),
          state: String(cfg.address?.state || '').trim().slice(0, 2).toUpperCase(),
          zip: String(cfg.address?.zip || '').trim().slice(0, 12),
        },
        theme: {
          mode: cfg.theme?.mode === 'dark' ? 'dark' : 'light',
          primaryColor,
          primaryHover: HEX_COLOR_RE.test(cfg.theme?.primaryHover || '') ? cfg.theme.primaryHover : primaryColor,
          accentColor,
          borderRadius: String(cfg.theme?.borderRadius || '0.5rem').slice(0, 16),
        },
        modules: {
          dashboard: cfg.modules?.dashboard !== false,
          pos: cfg.modules?.pos !== false,
          products: cfg.modules?.products !== false,
          inventory: cfg.modules?.inventory !== false,
          customers: cfg.modules?.customers !== false,
          suppliers: cfg.modules?.suppliers !== false,
          financial: cfg.modules?.financial !== false,
          reports: cfg.modules?.reports !== false,
          audit: cfg.modules?.audit !== false,
          settings: cfg.modules?.settings !== false,
          cloudSync: cfg.modules?.cloudSync !== false,
        },
        receipt: {
          showLogo: cfg.receipt?.showLogo !== false,
          headerLines: Array.isArray(cfg.receipt?.headerLines)
            ? cfg.receipt.headerLines.map((l) => String(l).trim()).filter(Boolean).slice(0, 5)
            : [],
          footer: String(cfg.receipt?.footer || 'Obrigado pela preferência!').trim().slice(0, 200),
        },
      };

      const sql = getDb();
      const exists = await sql`SELECT id FROM companies WHERE id = ${companyId}`;
      if (!exists.length) return res.status(404).json({ error: 'Empresa não encontrada' });

      await sql`
        INSERT INTO brand_configs (company_id, config, updated_at)
        VALUES (${companyId}, ${JSON.stringify(normalizedConfig)}::jsonb, now())
        ON CONFLICT (company_id) DO UPDATE SET
          config = EXCLUDED.config,
          updated_at = now()
      `;

      await recordAudit(sql, 'BRAND_CONFIG_UPDATED', companyId, req.adminSession.email, req.adminSession.ip, {
        brandId: normalizedConfig.brandId,
        appName: normalizedConfig.appName,
      });

      return res.json({ company_id: companyId, config: normalizedConfig });
    } catch (err) {
      return next(err);
    }
  });

  // --- AUDITORIA & EVENTOS DE SINCRONIZAÇÃO ---
  app.get('/api/admin/audit-logs', async (req, res, next) => {
    try {
      const sql = getDb();
      const rows = await sql`
        SELECT id, action, entity_id, actor_email, ip_address, metadata, created_at
        FROM admin_audit_logs
        ORDER BY created_at DESC
        LIMIT 200
      `;
      return res.json(rows);
    } catch (err) {
      return next(err);
    }
  });

  app.get('/api/admin/sync-events', async (req, res, next) => {
    try {
      const sql = getDb();
      const rows = await sql`
        SELECT s.event_id, s.company_id, c.name AS company_name,
               s.installation_id, i.machine_id, s.payload, s.received_at
        FROM sync_events s
        JOIN companies c ON c.id = s.company_id
        JOIN installations i ON i.id = s.installation_id
        ORDER BY s.received_at DESC
        LIMIT 100
      `;
      return res.json(rows);
    } catch (err) {
      return next(err);
    }
  });
}
