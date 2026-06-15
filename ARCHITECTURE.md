# Architecture

## Services
| Service | Language | Datastore | Responsibility |
|---|---|---|---|
| api-gateway | Node/Express | — | Edge: routing, rate-limit, request-id, TLS terminus (via Traefik) |
| product-service | Node/Express | PostgreSQL | Product catalog CRUD |
| cart-service | Node/Express | Redis | Per-user cart, TTL-expiring |
| order-service | Node/Express | PostgreSQL | Order orchestration (saga-ish across cart+product) |

## Cross-cutting conventions (every service)
- Config: env-only, validated at boot (`config.js`).
- Endpoints: `/healthz`, `/readyz`, `/metrics`, then `/api/v1/...`.
- Logging: structured JSON (pino) with service/env base fields + request id.
- Shutdown: SIGTERM drains in-flight requests, closes pools, exits within timeout.

## Order placement (sequence)
1. Gateway forwards `POST /api/v1/orders` to order-service.
2. order-service reads cart from cart-service.
3. For each line, fetches price from product-service.
4. Writes `orders` + `order_items` in a single Postgres transaction.
5. Best-effort cart clear (outside the DB transaction).

## Delivery topology
- **Build:** GitHub Actions → GHCR (signed, SBOM, provenance).
- **Config:** Helm chart + per-env values in `gitops/`.
- **Deploy:** Argo CD ApplicationSet reconciles cluster from Git.
- **Platform:** ESO+OpenBao (secrets), Traefik+cert-manager (ingress/TLS),
  kube-prometheus-stack (observability), Bitnami charts (data tier).

## Why these choices
- **Reusable Helm chart**: one hardened template, per-service values → no drift.
- **ApplicationSet matrix**: 12 apps from one definition → scales to hundreds.
- **Manual prod sync**: deliberate, audited production changes.
- **External Secrets**: secrets live in OpenBao, not Git or images.
