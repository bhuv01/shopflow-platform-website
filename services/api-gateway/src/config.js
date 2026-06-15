function required(name){const v=process.env[name];if(!v)throw new Error(`Missing required env var: ${name}`);return v;}
export const config = {
  serviceName: process.env.SERVICE_NAME || 'api-gateway',
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '8080', 10),
  logLevel: process.env.LOG_LEVEL || 'info',
  rateLimit: { windowMs: 60000, max: parseInt(process.env.RATE_LIMIT_MAX || '300', 10) },
  routes: {
    product: required('PRODUCT_SERVICE_URL'),
    cart: required('CART_SERVICE_URL'),
    order: required('ORDER_SERVICE_URL'),
  },
  shutdownTimeoutMs: parseInt(process.env.SHUTDOWN_TIMEOUT_MS || '10000', 10),
};
