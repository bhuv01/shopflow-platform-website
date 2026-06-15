import express from 'express';
import pino from 'pino';
import pinoHttp from 'pino-http';
import { config } from './config.js';
import { pool, ping } from './db.js';
import { register, metricsMiddleware } from './metrics.js';

const logger = pino({ level: config.logLevel, base: { service: config.serviceName, env: config.env } });
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use(pinoHttp({ logger }));
app.use(metricsMiddleware);

app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));
app.get('/readyz', async (_req, res) => {
  try { await ping(); res.json({ status: 'ready' }); }
  catch (err) { logger.warn({ err }, 'not ready'); res.status(503).json({ status: 'not-ready' }); }
});
app.get('/metrics', async (_req, res) => { res.set('Content-Type', register.contentType); res.end(await register.metrics()); });

// Helper: resilient upstream fetch with timeout.
async function fetchJson(url, opts = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 3000);
  try {
    const r = await fetch(url, { ...opts, signal: ctrl.signal });
    if (!r.ok) throw new Error(`upstream ${url} -> ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

// Place an order: read the user's cart, price it via product-service,
// persist the order transactionally, then clear the cart.
app.post('/api/v1/orders', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ error: 'validation_error', message: 'userId required' });

    const cart = await fetchJson(`${config.upstreams.cart}/api/v1/cart/${userId}`);
    const items = Object.entries(cart.items || {});
    if (items.length === 0) return res.status(422).json({ error: 'empty_cart' });

    let totalCents = 0;
    const lineItems = [];
    for (const [productId, qty] of items) {
      const { data: product } = await fetchJson(`${config.upstreams.product}/api/v1/products/${productId}`);
      totalCents += product.price_cents * qty;
      lineItems.push({ productId, qty, unit_cents: product.price_cents });
    }

    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO orders (user_id, total_cents, currency, status) VALUES ($1,$2,'USD','CONFIRMED') RETURNING id`,
      [userId, totalCents],
    );
    const orderId = rows[0].id;
    for (const li of lineItems) {
      await client.query(
        `INSERT INTO order_items (order_id, product_id, quantity, unit_cents) VALUES ($1,$2,$3,$4)`,
        [orderId, li.productId, li.qty, li.unit_cents],
      );
    }
    await client.query('COMMIT');

    // Best-effort cart clear (outside the DB transaction).
    await fetch(`${config.upstreams.cart}/api/v1/cart/${userId}`, { method: 'DELETE' }).catch(() => {});

    res.status(201).json({ orderId, totalCents, currency: 'USD', items: lineItems });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
});

app.get('/api/v1/orders/:id', async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM orders WHERE id=$1', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'not_found' });
    const items = await pool.query('SELECT product_id, quantity, unit_cents FROM order_items WHERE order_id=$1', [req.params.id]);
    res.json({ data: { ...rows[0], items: items.rows } });
  } catch (err) { next(err); }
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => { logger.error({ err }, 'unhandled'); res.status(500).json({ error: 'internal_error' }); });

const server = app.listen(config.port, () => logger.info(`${config.serviceName} on :${config.port}`));
function shutdown(signal){logger.info({signal},'shutdown');setTimeout(()=>process.exit(1),config.shutdownTimeoutMs).unref();server.close(async()=>{await pool.end();process.exit(0);});}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
