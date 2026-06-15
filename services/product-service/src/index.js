import { createApp } from './app.js';
import { config } from './config.js';
import { pool } from './db.js';
import pino from 'pino';
import pinoHttp from 'pino-http';

const logger = pino({ level: config.logLevel, base: { service: config.serviceName, env: config.env } });
const app = createApp(logger);
app.use(pinoHttp({ logger }));

const server = app.listen(config.port, () => {
  logger.info(`${config.serviceName} listening on :${config.port}`);
});

// Graceful shutdown: drain in-flight requests, close DB pool, then exit.
// Critical for zero-downtime rolling deploys in Kubernetes.
function shutdown(signal) {
  logger.info({ signal }, 'shutdown initiated');
  const timer = setTimeout(() => {
    logger.error('forced shutdown after timeout');
    process.exit(1);
  }, config.shutdownTimeoutMs).unref();

  server.close(async () => {
    try {
      await pool.end();
      clearTimeout(timer);
      logger.info('clean shutdown complete');
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'error during shutdown');
      process.exit(1);
    }
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => logger.error({ reason }, 'unhandledRejection'));
