import express from 'express';
import health from './api/health.js';

const ALLOWED_PREFIXES = ['/api/admin', '/api/sync'];
const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']);

function isSafeProxyPath(pathname) {
  if (!pathname.startsWith('/api/')) return false;
  if (pathname.includes('..') || pathname.includes('\\') || pathname.includes('//')) return false;
  return ALLOWED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function createGatewayApp(options = {}) {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.raw({ type: '*/*', limit: '256kb' }));

  app.all('/api/health', options.healthHandler || health);

  const forwardToCore = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (!ALLOWED_METHODS.has(req.method)) {
      return res.status(405).json({ error: 'Método HTTP não permitido' });
    }

    const base = options.coreUrl || process.env.PDV_CORE_URL;
    if (!base) {
      return res.status(503).json({ error: 'Serviço PDV Core não configurado (PDV_CORE_URL ausente)' });
    }

    const incomingUrl = new URL(req.originalUrl, 'http://gateway.local');
    if (!isSafeProxyPath(incomingUrl.pathname)) {
      return res.status(404).json({ error: 'Rota não encontrada' });
    }

    const targetUrl = new URL(`${incomingUrl.pathname}${incomingUrl.search}`, base);

    const headers = {};
    for (const key of ['content-type', 'cookie', 'authorization', 'x-pdv-request', 'user-agent', 'accept']) {
      if (req.headers[key]) {
        headers[key] = String(req.headers[key]);
      }
    }

    const clientIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '');
    if (clientIp) headers['x-forwarded-for'] = clientIp;
    const proto = String(req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http'));
    headers['x-forwarded-proto'] = proto;

    const hasBody = !['GET', 'HEAD'].includes(req.method) && Buffer.isBuffer(req.body) && req.body.length > 0;

    try {
      const upstream = await fetch(targetUrl, {
        method: req.method,
        headers,
        body: hasBody ? req.body : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });

      const contentType = upstream.headers.get('content-type');
      if (contentType) res.setHeader('Content-Type', contentType);

      const setCookies =
        typeof upstream.headers.getSetCookie === 'function'
          ? upstream.headers.getSetCookie()
          : upstream.headers.get('set-cookie')
          ? [upstream.headers.get('set-cookie')]
          : [];
      if (setCookies.length > 0) {
        res.setHeader('Set-Cookie', setCookies);
      }

      const payload = Buffer.from(await upstream.arrayBuffer());
      return res.status(upstream.status).send(payload);
    } catch (err) {
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      return res.status(isTimeout ? 504 : 502).json({
        error: isTimeout
          ? 'Tempo esgotado na comunicação com o serviço Core.'
          : 'Falha ao comunicar com o serviço Core.',
      });
    }
  };

  app.all('/api/admin', forwardToCore);
  app.all('/api/admin/*path', forwardToCore);
  app.all('/api/sync', forwardToCore);
  app.all('/api/sync/*path', forwardToCore);

  return app;
}

const app = createGatewayApp();
export default app;
