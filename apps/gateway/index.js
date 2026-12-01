import express from 'express';
import health from './api/health.js';
const app = express();
app.disable('x-powered-by');
app.all('/api/health', health);
export default app;
