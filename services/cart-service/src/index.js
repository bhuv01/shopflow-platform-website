import express from 'express';
import pino from 'pino';
import pinoHttp from 'pino-http';
import { config } from './config.js';
import { redis, ping } from './redis.js';
import { register, metricsMiddleware } from './metrics.js';

const logger = pino({ level: config.logLevel, base: { service: config.serviceName, env: config.env } });
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '512kb' }));
app.use(pinoHttp({ logger }));
app.use(metricsMiddleware);

app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));
app.get('/readyz', async (_req, res) => {
  try { await ping(); res.json({ status: 'ready' }); }
  catch (err) { logger.warn({ err }, 'not ready'); res.status(503).json({ status: 'not-ready' }); }
});
app.get('/metrics', async (_req, res) => { res.set('Content-Type', register.contentType); res.end(await register.metrics()); });

const key = (userId) => `u:${userId}`;

// Get cart
app.get('/api/v1/cart/:userId', async (req, res, next) => {
  try {
    const items = await redis.hgetall(key(req.params.userId));
    res.json({ userId: req.params.userId, items: Object.fromEntries(Object.entries(items).map(([k, v]) => [k, Number(v)])) });
  } catch (err) { next(err); }
});

// Add / update item quantity
app.put('/api/v1/cart/:userId/items/:productId', async (req, res, next) => {
  try {
    const qty = parseInt(req.body?.quantity, 10);
    if (!Number.isInteger(qty) || qty < 0) return res.status(400).json({ error: 'validation_error' });
    const k = key(req.params.userId);
    if (qty === 0) await redis.hdel(k, req.params.productId);
    else await redis.hset(k, req.params.productId, qty);
    await redis.expire(k, config.redis.ttlSeconds);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Clear cart (e.g. after checkout)
app.delete('/api/v1/cart/:userId', async (req, res, next) => {
  try { await redis.del(key(req.params.userId)); res.status(204).end(); }
  catch (err) { next(err); }
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => { logger.error({ err }, 'unhandled'); res.status(500).json({ error: 'internal_error' }); });

const server = app.listen(config.port, () => logger.info(`${config.serviceName} on :${config.port}`));

function shutdown(signal) {
  logger.info({ signal }, 'shutdown');
  setTimeout(() => process.exit(1), config.shutdownTimeoutMs).unref();
  server.close(async () => { await redis.quit(); process.exit(0); });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
