-- Idempotent schema migration for product-service.
-- In production run via a Kubernetes Job / init migration step (e.g. Flyway, dbmate, sqitch).
CREATE TABLE IF NOT EXISTS products (
  id           BIGSERIAL PRIMARY KEY,
  sku          TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  description  TEXT,
  price_cents  INTEGER NOT NULL CHECK (price_cents >= 0),
  currency     CHAR(3) NOT NULL DEFAULT 'USD',
  stock        INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_sku ON products (sku);

INSERT INTO products (sku, name, description, price_cents, currency, stock)
VALUES
  ('SKU-1001', 'Aurora Mechanical Keyboard', 'Hot-swappable 75% keyboard', 12900, 'USD', 240),
  ('SKU-1002', 'Nimbus Wireless Mouse', 'Ergonomic 8k polling mouse', 5900, 'USD', 530),
  ('SKU-1003', 'Vertex 4K Monitor', '32-inch IPS display', 45900, 'USD', 75)
ON CONFLICT (sku) DO NOTHING;
