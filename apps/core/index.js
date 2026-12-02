import express from 'express';
import { neon } from '@neondatabase/serverless';
import health from './api/health.js';
import { registerAdmin } from './admin.js';
import { registerSync } from './sync.js';

export function createCoreApp(options = {}) {
  const app = express();
  const getDb =
    options.getDb ||
    (() => {
      if (!process.env.DATABASE_URL) {
        const err = new Error('DATABASE_URL não configurada');
        err.status = 503;
        throw err;
      }
      return neon(process.env.DATABASE_URL);
    });

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));
  app.disable('x-powered-by');

  app.all('/api/health', options.healthHandler || health);
  registerAdmin(app, getDb);
  registerSync(app, getDb);

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status =
      err?.code === '23505'
        ? 409
        : err?.code === '23503'
        ? 400
        : err?.status === 400 || err?.type === 'entity.parse.failed'
        ? 400
        : err?.status === 503
        ? 503
        : 500;
    const message =
      status === 409
        ? 'Registro duplicado (já existe um item com esses dados).'
        : status === 503
        ? 'Serviço temporariamente indisponível.'
        : status === 400
        ? 'Dados inválidos na solicitação.'
        : 'Não foi possível concluir a operação.';
    return res.status(status).json({ error: message });
  });

  return app;
}

const app = createCoreApp();
export default app;
