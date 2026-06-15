function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}
export const config = {
  serviceName: process.env.SERVICE_NAME || 'cart-service',
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '8080', 10),
  logLevel: process.env.LOG_LEVEL || 'info',
  redis: {
    host: required('REDIS_HOST'),
    port: parseInt(process.env.REDIS_PORT || '6379', 10),
    password: process.env.REDIS_PASSWORD || undefined,
    tls: process.env.REDIS_TLS === 'true',
    keyPrefix: process.env.REDIS_PREFIX || 'cart:',
    ttlSeconds: parseInt(process.env.CART_TTL_SECONDS || '604800', 10), // 7 days
  },
  shutdownTimeoutMs: parseInt(process.env.SHUTDOWN_TIMEOUT_MS || '10000', 10),
};
