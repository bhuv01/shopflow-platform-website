function required(name){const v=process.env[name];if(!v)throw new Error(`Missing required env var: ${name}`);return v;}
export const config = {
  serviceName: process.env.SERVICE_NAME || 'order-service',
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '8080', 10),
  logLevel: process.env.LOG_LEVEL || 'info',
  db: {
    host: required('DB_HOST'), port: parseInt(process.env.DB_PORT || '5432', 10),
    database: required('DB_NAME'), user: required('DB_USER'), password: required('DB_PASSWORD'),
    poolMax: parseInt(process.env.DB_POOL_MAX || '10', 10), ssl: process.env.DB_SSL === 'true',
  },
  upstreams: {
    product: required('PRODUCT_SERVICE_URL'),
    cart: required('CART_SERVICE_URL'),
  },
  shutdownTimeoutMs: parseInt(process.env.SHUTDOWN_TIMEOUT_MS || '10000', 10),
};
