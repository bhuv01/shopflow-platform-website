# ShopFlow — Cloud-Native E-Commerce Platform

A complete **enterprise-grade reference project** showing how a real platform team ships
microservices: Node.js services + PostgreSQL + Redis, a React-style SPA frontend, packaged
with Helm, built and signed by **GitHub Actions**, and continuously delivered to Kubernetes
via **Argo CD (GitOps)**.

---

## Table of Contents

1. [Architecture](#architecture)
2. [Repository Layout](#repository-layout)
3. [Quick Start — Local (Docker Compose)](#quick-start--local-docker-compose)
4. [Testing the API Gateway](#testing-the-api-gateway)
5. [Security Features](#security-features)
6. [Deploy on Kubernetes](#deploy-on-kubernetes)
7. [CI Pipeline (GitHub Actions)](#ci-pipeline-github-actions)
8. [CD Pipeline (Argo CD / GitOps)](#cd-pipeline-argo-cd--gitops)
9. [Observability](#observability)
10. [Environments & Promotion](#environments--promotion)
11. [Production Notes](#production-notes)

---

## Architecture

```
Client (Browser)
    │
    ▼
┌─────────────────────────────────────────────────────────┐
│  api-gateway :8080                                       │
│  ├── Serves static UI  (GET /)                          │
│  ├── Rate limiting     (100 req/min per IP)             │
│  ├── Correlation IDs   (x-request-id header)            │
│  ├── CORS headers                                       │
│  ├── /api/v1/products  → product-service:8080           │
│  ├── /api/v1/cart      → cart-service:8080              │
│  └── /api/v1/orders    → order-service:8080             │
└─────────────────────────────────────────────────────────┘
         │               │               │
         ▼               ▼               ▼
  product-service   cart-service    order-service
  (PostgreSQL)      (Redis)         (PostgreSQL)
                                    ├── calls product-service
                                    └── calls cart-service
```

**Place-order flow:** Browser → api-gateway → order-service → reads cart (cart-service) →
prices each item (product-service) → writes order to Postgres in a transaction → clears cart.
Every hop carries `x-request-id` for end-to-end tracing.

---

## Repository Layout

```
shopflow-platform/
├── services/
│   ├── api-gateway/          # Edge: routing, rate-limit, CORS, static UI
│   │   ├── src/index.js
│   │   ├── public/index.html # Full SPA (login + shop + cart + orders)
│   │   └── Dockerfile
│   ├── product-service/      # Catalog — PostgreSQL
│   ├── cart-service/         # Cart    — Redis
│   └── order-service/        # Orders  — PostgreSQL + upstream calls
├── deploy/
│   ├── helm/microservice/    # ONE shared Helm chart for all services
│   └── values/<service>/     # base.yaml + dev / staging / prod overlays
├── gitops/
│   ├── argocd/               # App-of-Apps, AppProject, ApplicationSet
│   └── platform/             # Postgres, Redis, ESO, Traefik, Prometheus
├── .github/workflows/        # ci, security, release, gitops-bump
├── docker-compose.yml        # Full local stack in one command
└── Makefile                  # up / down / test / lint / smoke / bootstrap
```

---

## Quick Start — Local (Docker Compose)

### Prerequisites
- Docker Desktop (or Docker Engine + Compose plugin)
- `make` (comes with Xcode Tools on Mac, `build-essential` on Linux)

### 1. Clone and start

```bash
git clone <your-repo-url>
cd shopflow-platform

make up
# Equivalent to: docker compose up --build -d
```

This starts **6 containers**:

| Container        | Port (host) | Description                        |
|------------------|-------------|------------------------------------|
| api-gateway      | 8080        | Entry point — UI + API proxy       |
| product-service  | —           | Product catalog (internal only)    |
| cart-service     | —           | Cart via Redis (internal only)     |
| order-service    | —           | Order orchestration (internal only)|
| postgres-product | 5433        | Products database                  |
| postgres-order   | 5434        | Orders database                    |
| redis            | 6379        | Cart storage                       |

### 2. Open the UI

```
http://localhost:8080
```

Login with: **username:** `admin` | **password:** `admin`

### 3. Useful make commands

```bash
make up       # Build images and start all containers (detached)
make down     # Stop and remove containers + volumes
make logs     # Tail logs from all containers
make smoke    # Run end-to-end smoke test (curl-based)
make test     # Run unit + integration tests for all services
make lint     # ESLint all services
make ps       # Show container status
```

### 4. Watch logs per service

```bash
docker compose logs -f api-gateway
docker compose logs -f product-service
docker compose logs -f cart-service
docker compose logs -f order-service
```

---

## Testing the API Gateway

The gateway runs on `http://localhost:8080`. All business APIs are under `/api/v1/`.

### Health & readiness

```bash
# Liveness — is the process up?
curl localhost:8080/healthz
# → {"status":"ok"}

# Readiness — can it serve traffic?
curl localhost:8080/readyz
# → {"status":"ready"}

# Prometheus metrics
curl localhost:8080/metrics
```

### Products API

```bash
# List all products (supports ?limit=N, max 200)
curl localhost:8080/api/v1/products

# Get a specific product
curl localhost:8080/api/v1/products/1

# Create a product
curl -X POST localhost:8080/api/v1/products \
  -H 'Content-Type: application/json' \
  -d '{"sku":"WIDGET-001","name":"Test Widget","price_cents":2999,"stock":50}'

# With description and currency
curl -X POST localhost:8080/api/v1/products \
  -H 'Content-Type: application/json' \
  -d '{"sku":"PRO-001","name":"Pro Widget","price_cents":9999,"currency":"USD","stock":10,"description":"A great product"}'
```

### Cart API

```bash
# Get cart for a user
curl localhost:8080/api/v1/cart/u1

# Add / update item quantity (PUT = set quantity)
curl -X PUT localhost:8080/api/v1/cart/u1/items/1 \
  -H 'Content-Type: application/json' \
  -d '{"quantity":2}'

# Add another item
curl -X PUT localhost:8080/api/v1/cart/u1/items/2 \
  -H 'Content-Type: application/json' \
  -d '{"quantity":1}'

# Remove an item (set quantity to 0)
curl -X PUT localhost:8080/api/v1/cart/u1/items/1 \
  -H 'Content-Type: application/json' \
  -d '{"quantity":0}'

# Clear entire cart
curl -X DELETE localhost:8080/api/v1/cart/u1
```

### Orders API

```bash
# Place an order (reads cart, prices it, writes to DB, clears cart)
curl -X POST localhost:8080/api/v1/orders \
  -H 'Content-Type: application/json' \
  -d '{"userId":"u1"}'

# Get an order by ID
curl localhost:8080/api/v1/orders/1
```

### Full end-to-end test (manual)

```bash
# 1. Create a product
curl -X POST localhost:8080/api/v1/products \
  -H 'Content-Type: application/json' \
  -d '{"sku":"E2E-001","name":"E2E Product","price_cents":1500,"stock":20}'

# 2. Add it to cart (use the id returned above, e.g. 1)
curl -X PUT localhost:8080/api/v1/cart/u1/items/1 \
  -H 'Content-Type: application/json' \
  -d '{"quantity":3}'

# 3. Verify cart
curl localhost:8080/api/v1/cart/u1

# 4. Place order
curl -X POST localhost:8080/api/v1/orders \
  -H 'Content-Type: application/json' \
  -d '{"userId":"u1"}'

# 5. Cart should now be empty
curl localhost:8080/api/v1/cart/u1
```

### Testing rate limiting

The gateway limits **100 requests per minute per IP**. To test it:

```bash
# Hammer the endpoint — you'll get 429 Too Many Requests after 100 hits
for i in $(seq 1 110); do
  STATUS=$(curl -s -o /dev/null -w "%{http_code}" localhost:8080/api/v1/products)
  echo "Request $i: $STATUS"
done
```

### Testing CORS headers

```bash
curl -I -X OPTIONS localhost:8080/api/v1/products \
  -H 'Origin: http://example.com' \
  -H 'Access-Control-Request-Method: GET'
# Should return 204 with Access-Control-Allow-* headers
```

### Testing x-request-id propagation

```bash
# Pass your own ID — it echoes back and is forwarded to upstream services
curl -v localhost:8080/api/v1/products \
  -H 'x-request-id: my-trace-id-123'
# Check response headers: x-request-id: my-trace-id-123
```

### Testing 502 bad gateway (stop a service)

```bash
docker compose stop product-service

curl localhost:8080/api/v1/products
# → {"error":"bad_gateway","message":"Upstream service unavailable"}

docker compose start product-service
```

---

## Security Features

### 1. Rate Limiting

Configured in `services/api-gateway/src/config.js`:

```
Window : 60 seconds
Max    : 100 requests per IP
Headers: RateLimit-* (RFC 6585)
```

When exceeded, the client receives `429 Too Many Requests`.

### 2. Correlation IDs (Distributed Tracing)

Every request gets an `x-request-id`. If the client doesn't send one, the gateway
generates a UUID. This ID is:
- Forwarded to every upstream service via `proxyReq.setHeader`
- Logged by every service via `pino-http`
- Returned in the response headers

This makes it possible to trace a single request across all 4 services in logs.

### 3. Container Hardening

Each Dockerfile uses:
- **Multi-stage build** — final image has no build tools
- **Non-root user** — UID/GID 10001 (`app`)
- **Minimal base** — `node:20-bookworm-slim`

```dockerfile
RUN groupadd --gid 10001 app && useradd --uid 10001 --gid app --no-create-home app
USER 10001
```

Kubernetes manifests additionally set:
```yaml
securityContext:
  readOnlyRootFilesystem: true
  allowPrivilegeEscalation: false
  capabilities:
    drop: [ALL]
  seccompProfile:
    type: RuntimeDefault
```

### 4. Secret Management (Kubernetes)

Secrets never go in Git. The `External Secrets Operator` pulls from **OpenBao/Vault**:

```yaml
# gitops/platform/external-secrets/clustersecretstore.yaml
spec:
  provider:
    vault:
      auth:
        kubernetes:
          role: shopflow-secrets-reader
```

### 5. Supply Chain Security (CI)

| Check         | Tool              | Failure Condition     |
|---------------|-------------------|-----------------------|
| CVE scan      | Trivy             | Any HIGH or CRITICAL  |
| SBOM          | Syft              | Attached to every image|
| Image signing | cosign (keyless)  | Sigstore/Fulcio       |
| SLSA          | GitHub Attestation| Level 2 provenance    |
| SAST          | CodeQL            | Security alerts       |
| Secrets scan  | gitleaks          | Any hardcoded secret  |
| Dependency    | dependency-review | Known vulnerabilities |

### 6. Network Policies (Kubernetes)

Each service has a `NetworkPolicy` that enforces:
- **product-service**: only accepts traffic from `api-gateway` and `order-service`
- **cart-service**: only accepts traffic from `api-gateway` and `order-service`
- **order-service**: only accepts traffic from `api-gateway`
- **api-gateway**: accepts external traffic on port 8080 only

### 7. Authentication (UI)

The SPA uses session-based auth (username: `admin`, password: `admin`). Login state is
stored in `sessionStorage` — cleared on tab close. The login page blocks all routes until
authenticated.

---

## Deploy on Kubernetes

### Prerequisites

```bash
# Required tools
kubectl   >= 1.28
helm      >= 3.14
argocd    (CLI, optional)

# A running cluster — local options:
kind      # kind create cluster --name shopflow
minikube  # minikube start
k3d       # k3d cluster create shopflow
```

### Step 1 — Install Argo CD

```bash
kubectl create namespace argocd
kubectl apply -n argocd \
  -f https://raw.githubusercontent.com/argoproj/argo-cd/stable/manifests/install.yaml

# Wait for Argo CD to be ready
kubectl wait --for=condition=available deployment/argocd-server \
  -n argocd --timeout=120s

# Get initial admin password
kubectl get secret argocd-initial-admin-secret \
  -n argocd -o jsonpath="{.data.password}" | base64 -d && echo

# Port-forward Argo CD UI
kubectl port-forward svc/argocd-server -n argocd 8443:443
# Open https://localhost:8443  (admin / <password above>)
```

### Step 2 — Bootstrap the platform

```bash
# Update the repoURL in gitops/argocd/bootstrap/root-app.yaml to your repo
# Then apply the root App-of-Apps:
make bootstrap
# Equivalent to:
kubectl apply -f gitops/argocd/bootstrap/root-app.yaml
```

This single command unfolds into:

```
root-app
├── shopflow-platform (wave -1)
│   ├── External Secrets Operator
│   ├── Postgres (products + orders)
│   ├── Redis
│   ├── Traefik + cert-manager
│   └── kube-prometheus-stack
└── shopflow-services (ApplicationSet)
    ├── api-gateway    × {dev, staging, prod}
    ├── product-service × {dev, staging, prod}
    ├── cart-service   × {dev, staging, prod}
    └── order-service  × {dev, staging, prod}
```

### Step 3 — Configure secrets in Vault/OpenBao

```bash
# Port-forward Vault
kubectl port-forward svc/vault 8200:8200 -n platform

# Set DB credentials for product-service
vault kv put secret/shopflow/product-service \
  DB_HOST=postgres-product \
  DB_NAME=products \
  DB_USER=app \
  DB_PASSWORD=<your-password>

# Set DB credentials for order-service
vault kv put secret/shopflow/order-service \
  DB_HOST=postgres-order \
  DB_NAME=orders \
  DB_USER=app \
  DB_PASSWORD=<your-password>

# Set Redis password for cart-service
vault kv put secret/shopflow/cart-service \
  REDIS_PASSWORD=<your-password>
```

### Step 4 — Check deployment status

```bash
# Check all apps
kubectl get applications -n argocd

# Check pods in dev
kubectl get pods -n shopflow-dev

# Check pods in staging
kubectl get pods -n shopflow-staging

# Watch rollout
kubectl rollout status deployment/api-gateway -n shopflow-dev
```

### Step 5 — Access the app

```bash
# Dev environment (port-forward)
kubectl port-forward svc/api-gateway 8080:8080 -n shopflow-dev
# Open http://localhost:8080

# Or via Traefik IngressRoute (if configured):
# https://shopflow.dev.yourdomain.com
```

### Helm — Manual deploy (without Argo CD)

```bash
# Install product-service in dev
helm upgrade --install product-service deploy/helm/microservice \
  -n shopflow-dev --create-namespace \
  -f deploy/values/product-service/base.yaml \
  -f deploy/values/product-service/dev.yaml

# Install api-gateway
helm upgrade --install api-gateway deploy/helm/microservice \
  -n shopflow-dev \
  -f deploy/values/api-gateway/base.yaml \
  -f deploy/values/api-gateway/dev.yaml

# Uninstall
helm uninstall api-gateway -n shopflow-dev
```

### Rollback

```bash
# Via Argo CD (preferred — reverts to a git commit)
argocd app rollback shopflow-api-gateway-prod

# Via Helm
helm rollback api-gateway 1 -n shopflow-prod

# Via kubectl
kubectl rollout undo deployment/api-gateway -n shopflow-prod
```

---

## CI Pipeline (GitHub Actions)

Every PR and push to `main` triggers:

```
push / PR
    │
    ├── detect-changes   (dorny/paths-filter — only build what changed)
    │
    ├── service-ci (matrix: api-gateway, product-service, cart-service, order-service)
    │   ├── npm lint
    │   ├── npm test  (ephemeral Postgres + Redis in GitHub Actions)
    │   ├── docker build  (Buildx + layer cache)
    │   ├── trivy scan    (fail on HIGH/CRITICAL CVE)
    │   └── [main only]
    │       ├── push to GHCR
    │       ├── syft SBOM
    │       ├── cosign sign (keyless via Sigstore)
    │       └── SLSA provenance
    │
    └── gitops-bump (main only)
        └── opens PR updating deploy/values/*/dev.yaml image tags
```

**Separate `security.yml`** (also runs weekly):
- CodeQL SAST
- gitleaks secret scanning
- dependency-review
- Trivy IaC config scan

---

## CD Pipeline (Argo CD / GitOps)

Git is the **single source of truth**. Argo CD polls the repo every 3 minutes and
reconciles the cluster.

```
Git commit (image tag bump)
    │
    ▼
Argo CD detects drift
    │
    ├── dev / staging → auto-sync (self-heal enabled)
    └── prod          → manual sync (human clicks in UI or runs argocd app sync)
```

### Sync waves (ordering)

```
Wave -1 : platform (Postgres, Redis, ESO, Traefik)
Wave  0 : product-service, cart-service
Wave  1 : order-service   (needs cart + product ready)
Wave  2 : api-gateway     (needs all services ready)
```

### Promote staging → prod

```bash
# 1. Update prod image tag in git
vim deploy/values/api-gateway/prod.yaml
# Change: tag: "v1.4.1"

# 2. Commit and push
git commit -am "chore: promote api-gateway v1.4.1 to prod"
git push

# 3. In Argo CD UI: click Sync on shopflow-api-gateway-prod
# Or via CLI:
argocd app sync shopflow-api-gateway-prod
```

---

## Observability

### Metrics

Every service exposes Prometheus metrics at `/metrics`:

```bash
curl localhost:8080/metrics | grep http_request
```

Key metrics:
- `http_requests_total` — request count by route + status
- `http_request_duration_seconds` — latency histogram
- `api_gateway_process_cpu_seconds_total` — CPU usage
- `nodejs_heap_size_used_bytes` — memory

### Alerts (SLOs)

Defined in `gitops/platform/monitoring/alerts.yaml`:

| Alert                  | Condition                          |
|------------------------|------------------------------------|
| HighErrorRate          | 5xx rate > 1% over 5 min          |
| HighLatency            | p99 latency > 500ms over 5 min    |
| ServiceDown            | No healthy pods for 2 min         |
| PodCrashLooping        | Restart count > 5 in 15 min       |

### Structured logs

All services use `pino` (JSON logging). Every log line has:
- `service` — which microservice
- `reqId` — the `x-request-id` for cross-service tracing
- `method`, `url`, `statusCode`, `responseTime`

```bash
# Pretty-print logs locally (install pino-pretty)
docker compose logs -f api-gateway | npx pino-pretty
```

---

## Environments & Promotion

| Env     | Namespace        | Sync      | Replicas | Notes                        |
|---------|------------------|-----------|----------|------------------------------|
| dev     | shopflow-dev     | Automatic | 1        | Auto-bumped by CI            |
| staging | shopflow-staging | Automatic | 2–6 HPA  | Promote from dev manually    |
| prod    | hcn-prod-ns      | **Manual**| 3–30 HPA | Human approval required      |

---

## Production Notes

When moving to real production, swap these:

| Current (reference)          | Production replacement                          |
|------------------------------|-------------------------------------------------|
| Bitnami Postgres in-cluster  | CloudNativePG operator or managed DB (RDS, AlloyDB) |
| Bitnami Redis in-cluster     | Redis Operator or managed (ElastiCache, Memorystore) |
| No admission control         | Kyverno policy to verify cosign signatures       |
| Basic canary (Helm)          | Argo Rollouts (canary/blue-green)                |
| Init SQL scripts             | Flyway/dbmate as Argo CD pre-sync hooks          |
| No log aggregation           | Loki + Promtail or ELK stack                    |
| No alerting destinations     | Alertmanager → PagerDuty / Slack                |

---

Licensed under Apache-2.0. Built as an enterprise reference architecture.
