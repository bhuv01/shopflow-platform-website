import express from 'express';
import { pool, ping } from './db.js';
import { register, metricsMiddleware } from './metrics.js';
import { config } from './config.js';

export function createApp(logger) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use(metricsMiddleware);

  // Liveness: process is up. Must be cheap, no downstream deps.
  app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));

  // Readiness: can we serve traffic? Checks DB connectivity.
  app.get('/readyz', async (_req, res) => {
    try {
      await ping();
      res.json({ status: 'ready' });
    } catch (err) {
      logger.warn({ err }, 'readiness check failed');
      res.status(503).json({ status: 'not-ready' });
    }
  });

  // Prometheus scrape endpoint.
  app.get('/metrics', async (_req, res) => {
    res.set('Content-Type', register.contentType);
    res.end(await register.metrics());
  });

  // ---- Business endpoints ----
  app.get('/api/v1/products', async (req, res, next) => {
    try {
      const limit = Math.min(parseInt(req.query.limit || '50', 10), 200);
      const { rows } = await pool.query(
        'SELECT id, sku, name, description, price_cents, currency, stock FROM products ORDER BY id LIMIT $1',
        [limit],
      );
      res.json({ data: rows, count: rows.length });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/v1/products/:id', async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        'SELECT id, sku, name, description, price_cents, currency, stock FROM products WHERE id = $1',
        [req.params.id],
      );
      if (rows.length === 0) return res.status(404).json({ error: 'not_found' });
      res.json({ data: rows[0] });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/v1/products', async (req, res, next) => {
    try {
      const { sku, name, description, price_cents, currency = 'USD', stock = 0 } = req.body;
      if (!sku || !name || price_cents == null) {
        return res.status(400).json({ error: 'validation_error', message: 'sku, name, price_cents required' });
      }
      const { rows } = await pool.query(
        `INSERT INTO products (sku, name, description, price_cents, currency, stock)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [sku, name, description ?? null, price_cents, currency, stock],
      );
      res.status(201).json({ id: rows[0].id });
    } catch (err) {
      if (err.code === '23505') return res.status(409).json({ error: 'conflict', message: 'sku exists' });
      next(err);
    }
  });

  // Centralised error handler — never leak stack traces to clients.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    logger.error({ err, path: req.path }, 'unhandled error');
    res.status(500).json({ error: 'internal_error' });
  });

  return app;
}
