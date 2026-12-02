import { createHash } from 'node:crypto';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BATCH_SIZE = 100;

function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex');
}

function extractBearerToken(req) {
  const auth = String(req.headers.authorization || '');
  if (!auth.startsWith('Bearer ')) return '';
  return auth.slice(7).trim();
}

async function authenticateInstallation(sql, req) {
  const token = extractBearerToken(req);
  if (!token || token.length < 32 || token.length > 256) {
    return null;
  }
  const tokenHash = sha256Hex(token);
  const rows = await sql`
    SELECT i.id, i.company_id, i.machine_id, i.active, c.name AS company_name
    FROM installations i
    JOIN companies c ON c.id = i.company_id
    WHERE i.sync_token_hash = ${tokenHash}
    LIMIT 1
  `;
  if (!rows.length || !rows[0].active) {
    return null;
  }
  return rows[0];
}

export function registerSync(app, getDb) {
  app.use('/api/sync', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Verificação autenticada de conectividade e vínculo do terminal
  app.get('/api/sync/status', async (req, res, next) => {
    try {
      const sql = getDb();
      const installation = await authenticateInstallation(sql, req);
      if (!installation) {
        return res.status(401).json({ ok: false, error: 'Token de instalação inválido ou instalação desativada' });
      }

      await sql`UPDATE installations SET last_seen_at = now() WHERE id = ${installation.id}`;
      const [stats] = await sql`
        SELECT COUNT(*)::int AS total_events, MAX(received_at) AS last_received_at
        FROM sync_events
        WHERE company_id = ${installation.company_id} AND installation_id = ${installation.id}
      `;

      return res.json({
        ok: true,
        installation_id: installation.id,
        company_id: installation.company_id,
        company_name: installation.company_name,
        machine_id: installation.machine_id,
        total_events: stats?.total_events ?? 0,
        last_received_at: stats?.last_received_at ?? null,
        server_time: new Date().toISOString(),
      });
    } catch (err) {
      return next(err);
    }
  });

  // Ingestão idempotente de eventos da fila sync_queue do SQLite desktop
  app.post('/api/sync/events', async (req, res, next) => {
    try {
      const sql = getDb();
      const installation = await authenticateInstallation(sql, req);
      if (!installation) {
        return res.status(401).json({ ok: false, error: 'Token de instalação inválido ou instalação desativada' });
      }

      const body = req.body || {};
      const events = Array.isArray(body.events) ? body.events : [];
      if (events.length === 0) {
        return res.status(400).json({ ok: false, error: 'Envie ao menos um evento em events[]' });
      }
      if (events.length > MAX_BATCH_SIZE) {
        return res.status(400).json({ ok: false, error: `Máximo de ${MAX_BATCH_SIZE} eventos por lote` });
      }

      // Validar todos os eventos antes de gravar
      const normalized = [];
      for (const ev of events) {
        if (!ev || typeof ev !== 'object') {
          return res.status(400).json({ ok: false, error: 'Formato de evento inválido' });
        }
        const eventId = typeof ev.event_id === 'string' ? ev.event_id.trim() : '';
        if (!UUID_RE.test(eventId)) {
          return res.status(400).json({ ok: false, error: 'event_id deve ser um UUID válido' });
        }
        if (typeof ev.entity_name !== 'string' || !ev.entity_name.trim() || ev.entity_name.length > 64) {
          return res.status(400).json({ ok: false, error: 'entity_name inválido' });
        }
        if (typeof ev.entity_id !== 'string' || !ev.entity_id.trim() || ev.entity_id.length > 128) {
          return res.status(400).json({ ok: false, error: 'entity_id inválido' });
        }
        if (!['INSERT', 'UPDATE', 'DELETE'].includes(ev.operation)) {
          return res.status(400).json({ ok: false, error: 'operation deve ser INSERT, UPDATE ou DELETE' });
        }
        const payload = {
          entity_name: ev.entity_name.trim(),
          entity_id: ev.entity_id.trim(),
          operation: ev.operation,
          created_at: typeof ev.created_at === 'string' ? ev.created_at : new Date().toISOString(),
          data: ev.payload ?? {},
        };
        normalized.push({ eventId, payload });
      }

      const acceptedIds = [];
      const duplicateIds = [];

      for (const item of normalized) {
        const inserted = await sql`
          INSERT INTO sync_events (company_id, installation_id, event_id, payload)
          VALUES (${installation.company_id}, ${installation.id}, ${item.eventId}, ${JSON.stringify(item.payload)}::jsonb)
          ON CONFLICT (installation_id, event_id) DO NOTHING
          RETURNING event_id
        `;
        if (inserted.length > 0) {
          acceptedIds.push(item.eventId);
        } else {
          duplicateIds.push(item.eventId);
        }
      }

      await sql`UPDATE installations SET last_seen_at = now() WHERE id = ${installation.id}`;

      return res.status(200).json({
        ok: true,
        accepted_ids: acceptedIds,
        duplicate_ids: duplicateIds,
        accepted_count: acceptedIds.length,
        duplicate_count: duplicateIds.length,
        server_time: new Date().toISOString(),
      });
    } catch (err) {
      return next(err);
    }
  });

  // Pull incremental multi-caixas: retorna apenas eventos de OUTROS terminais da MESMA empresa
  app.get('/api/sync/events', async (req, res, next) => {
    try {
      const sql = getDb();
      const installation = await authenticateInstallation(sql, req);
      if (!installation) {
        return res.status(401).json({ ok: false, error: 'Token de instalação inválido ou instalação desativada' });
      }

      const rawLimit = Number(req.query.limit ?? 100);
      const limit = Number.isInteger(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, 200) : 100;
      const since = typeof req.query.since === 'string' && req.query.since.trim() ? req.query.since.trim() : null;

      if (since && Number.isNaN(Date.parse(since))) {
        return res.status(400).json({ ok: false, error: 'Parâmetro since deve ser um timestamp ISO-8601 válido' });
      }

      const rows = since
        ? await sql`
            SELECT event_id, installation_id, payload, received_at
            FROM sync_events
            WHERE company_id = ${installation.company_id}
              AND installation_id <> ${installation.id}
              AND received_at > ${since}::timestamptz
            ORDER BY received_at ASC, event_id ASC
            LIMIT ${limit + 1}
          `
        : await sql`
            SELECT event_id, installation_id, payload, received_at
            FROM sync_events
            WHERE company_id = ${installation.company_id}
              AND installation_id <> ${installation.id}
            ORDER BY received_at ASC, event_id ASC
            LIMIT ${limit + 1}
          `;

      const hasMore = rows.length > limit;
      const slice = hasMore ? rows.slice(0, limit) : rows;
      const nextCursor = slice.length > 0 ? slice[slice.length - 1].received_at : since || new Date().toISOString();

      await sql`UPDATE installations SET last_seen_at = now() WHERE id = ${installation.id}`;

      return res.status(200).json({
        ok: true,
        events: slice.map((r) => ({
          event_id: r.event_id,
          source_installation_id: r.installation_id,
          payload: r.payload,
          received_at: r.received_at,
        })),
        next_cursor: nextCursor,
        has_more: hasMore,
        server_time: new Date().toISOString(),
      });
    } catch (err) {
      return next(err);
    }
  });
}
