import express from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';
import rateLimit from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import pino from 'pino';
import pinoHttp from 'pino-http';
import client from 'prom-client';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const logger = pino({ level: config.logLevel, base: { service: config.serviceName, env: config.env } });
const register = new client.Registry();
client.collectDefaultMetrics({ register, prefix: 'api_gateway_' });

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Correlation ID propagated to every downstream service for distributed tracing.
app.use((req, res, next) => {
  req.id = req.headers['x-request-id'] || randomUUID();
  res.setHeader('x-request-id', req.id);
  next();
});
app.use(pinoHttp({ logger, genReqId: (req) => req.id }));

// CORS headers so the UI (served from same origin or a dev port) can call the API.
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-request-id');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));
app.get('/readyz', (_req, res) => res.json({ status: 'ready' }));
app.get('/metrics', async (_req, res) => { res.set('Content-Type', register.contentType); res.end(await register.metrics()); });

// Edge rate limiting (per IP).
app.use('/api', rateLimit({ windowMs: config.rateLimit.windowMs, max: config.rateLimit.max, standardHeaders: true, legacyHeaders: false }));

const proxyOpts = (target) => ({
  target,
  changeOrigin: true,
  xfwd: true,
  on: {
    proxyReq: (proxyReq, req) => proxyReq.setHeader('x-request-id', req.id),
    error: (err, req, res) => {
      logger.error({ err, reqId: req.id }, 'proxy error');
      res.writeHead(502).end(JSON.stringify({ error: 'bad_gateway', message: 'Upstream service unavailable' }));
    },
  },
});

app.use('/api/v1/products', createProxyMiddleware(proxyOpts(config.routes.product)));
app.use('/api/v1/cart', createProxyMiddleware(proxyOpts(config.routes.cart)));
app.use('/api/v1/orders', createProxyMiddleware(proxyOpts(config.routes.order)));

// Serve the static UI for all other routes (SPA fallback).
app.use(express.static(path.join(__dirname, '..', 'public')));
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

const server = app.listen(config.port, () => logger.info(`${config.serviceName} on :${config.port}`));
function shutdown(signal) { logger.info({ signal }, 'shutdown'); setTimeout(() => process.exit(1), config.shutdownTimeoutMs).unref(); server.close(() => process.exit(0)); }
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
