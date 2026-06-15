# ShopFlow — Complete Deployment Instructions

> Step-by-step guide: what to change, where to change it, and how to deploy —
> both locally with Docker Compose and on Kubernetes with Argo CD.

---

## Table of Contents

1. [Prerequisites](#1-prerequisites)
2. [Project Structure — What Lives Where](#2-project-structure--what-lives-where)
3. [LOCAL DEPLOYMENT — Docker Compose](#3-local-deployment--docker-compose)
   - 3.1 [Clone & First Run](#31-clone--first-run)
   - 3.2 [What to Change for Local Dev](#32-what-to-change-for-local-dev)
   - 3.3 [Common Make Commands](#33-common-make-commands)
   - 3.4 [Verify Everything Works](#34-verify-everything-works)
   - 3.5 [Troubleshooting Local](#35-troubleshooting-local)
4. [KUBERNETES DEPLOYMENT — Step by Step](#4-kubernetes-deployment--step-by-step)
   - 4.1 [Choose Your Cluster](#41-choose-your-cluster)
   - 4.2 [Install Argo CD](#42-install-argo-cd)
   - 4.3 [Push Images to a Registry](#43-push-images-to-a-registry)
   - 4.4 [Change #1 — Update Your GitHub Repo URL](#44-change-1--update-your-github-repo-url)
   - 4.5 [Change #2 — Update Image Repositories](#45-change-2--update-image-repositories)
   - 4.6 [Change #3 — Update Namespaces (optional)](#46-change-3--update-namespaces-optional)
   - 4.7 [Change #4 — Update Domain Names](#47-change-4--update-domain-names)
   - 4.8 [Change #5 — Configure Secrets (Vault/OpenBao)](#48-change-5--configure-secrets-vaultopenbao)
   - 4.9 [Bootstrap Everything with ONE Command](#49-bootstrap-everything-with-one-command)
   - 4.10 [Watch Argo CD Deploy](#410-watch-argo-cd-deploy)
   - 4.11 [Access the App on K8s](#411-access-the-app-on-k8s)
5. [Without Vault — Simpler K8s Setup](#5-without-vault--simpler-k8s-setup)
6. [Updating & Redeploying](#6-updating--redeploying)
7. [Environment Promotion — Dev → Staging → Prod](#7-environment-promotion--dev--staging--prod)
8. [Complete File Change Reference](#8-complete-file-change-reference)

---

## 1. Prerequisites

### For Local (Docker Compose)
| Tool | Min Version | Install |
|------|------------|---------|
| Docker Desktop | 4.x | https://docs.docker.com/get-docker/ |
| Docker Compose | v2 (built-in) | Included with Docker Desktop |
| make | any | Mac: `xcode-select --install` · Linux: `sudo apt install build-essential` |

### For Kubernetes
| Tool | Min Version | Install |
|------|------------|---------|
| kubectl | 1.28+ | https://kubernetes.io/docs/tasks/tools/ |
| helm | 3.14+ | https://helm.sh/docs/intro/install/ |
| argocd CLI | 2.10+ | https://argo-cd.readthedocs.io/en/stable/cli_installation/ |
| A cluster | — | kind / minikube / k3d / EKS / GKE / AKS |

---

## 2. Project Structure — What Lives Where

```
shopflow-platform/
│
├── services/                        ← Application source code
│   ├── api-gateway/
│   │   ├── src/
│   │   │   ├── index.js             ← Gateway logic (proxy, CORS, rate-limit)
│   │   │   └── config.js            ← Reads env vars (ports, URLs, rate limit)
│   │   ├── public/
│   │   │   └── index.html           ← Entire frontend SPA (login + shop + cart)
│   │   ├── Dockerfile
│   │   └── package.json
│   ├── product-service/
│   │   ├── src/
│   │   │   ├── app.js               ← All product API routes
│   │   │   ├── config.js            ← DB config from env vars
│   │   │   └── db.js                ← PostgreSQL connection pool
│   │   ├── db/001_init.sql          ← Creates products table + seed data
│   │   └── Dockerfile
│   ├── cart-service/
│   │   ├── src/
│   │   │   ├── index.js             ← All cart API routes
│   │   │   ├── config.js            ← Redis config from env vars
│   │   │   └── redis.js             ← Redis connection
│   │   └── Dockerfile
│   └── order-service/
│       ├── src/
│       │   ├── index.js             ← Order API + calls product & cart
│       │   ├── config.js            ← DB + upstream URLs from env vars
│       │   └── db.js                ← PostgreSQL connection pool
│       ├── db/001_init.sql          ← Creates orders + order_items tables
│       └── Dockerfile
│
├── docker-compose.yml               ← Local full-stack definition
├── Makefile                         ← Shortcuts: up/down/test/smoke/lint
│
├── deploy/
│   ├── helm/microservice/           ← ONE shared Helm chart for all 4 services
│   │   ├── Chart.yaml
│   │   ├── values.yaml              ← Default values (image, probes, HPA, etc.)
│   │   └── templates/               ← Deployment, Service, HPA, NetworkPolicy…
│   └── values/                      ← Per-service, per-env overrides
│       ├── api-gateway/
│       │   ├── base.yaml            ← image repo, env vars (shared across envs)
│       │   ├── dev.yaml             ← dev overrides (1 replica, debug logs)
│       │   ├── staging.yaml         ← staging overrides
│       │   └── prod.yaml            ← prod overrides (HPA, production env)
│       ├── product-service/         ← same pattern
│       ├── cart-service/            ← same pattern
│       └── order-service/           ← same pattern
│
└── gitops/
    ├── argocd/
    │   ├── bootstrap/
    │   │   ├── root-app.yaml        ← THE ONLY FILE YOU APPLY BY HAND
    │   │   └── platform-app.yaml    ← Installs Postgres, Redis, ESO, Traefik
    │   ├── projects/
    │   │   └── shopflow.yaml        ← ArgoCD AppProject (RBAC + source guard)
    │   └── applicationsets/
    │       └── shopflow-services.yaml  ← Matrix: 4 services × 3 envs = 12 apps
    └── platform/
        ├── data/
        │   ├── postgres-product.yaml   ← Bitnami PostgreSQL for products
        │   ├── postgres-order.yaml     ← Bitnami PostgreSQL for orders
        │   └── redis.yaml              ← Bitnami Redis for cart
        ├── external-secrets/
        │   ├── operator.yaml           ← Installs ESO operator
        │   └── clustersecretstore.yaml ← Points ESO at OpenBao/Vault
        ├── ingress-traefik/            ← TLS cert + HTTP→HTTPS redirect
        └── monitoring/                 ← kube-prometheus-stack + alerts
```

---

## 3. LOCAL DEPLOYMENT — Docker Compose

### 3.1 Clone & First Run

```bash
# Step 1 — Get the code
git clone https://github.com/YOUR_ORG/shopflow-platform.git
cd shopflow-platform

# Step 2 — Build images and start everything
make up

# This runs: docker compose up --build -d
# First run takes ~3-5 minutes (downloads base images, installs npm deps)
# Subsequent runs: ~30 seconds
```

**When it's ready you'll see:**
```
✔ Container shopflow-postgres-product  Started
✔ Container shopflow-postgres-order    Started
✔ Container shopflow-redis             Started
✔ Container shopflow-product-service   Started
✔ Container shopflow-cart-service      Started
✔ Container shopflow-order-service     Started
✔ Container shopflow-api-gateway       Started
```

**Open:** http://localhost:8080  
**Login:** `admin` / `admin`

---

### 3.2 What to Change for Local Dev

#### Change the login credentials (UI only)

File: `services/api-gateway/public/index.html`

Find this line (~line 772):
```javascript
var USERS = {admin:'admin'};
```

Change to add more users or change password:
```javascript
var USERS = {
  admin: 'admin',
  john:  'password123',
  demo:  'demo'
};
```

After changing: `docker compose up --build -d api-gateway`

---

#### Change the API rate limit

File: `services/api-gateway/src/config.js`

```javascript
rateLimit: {
  windowMs: 60000,                                        // window in ms (60s)
  max: parseInt(process.env.RATE_LIMIT_MAX || '300', 10), // requests per window
},
```

Or set it via environment in `docker-compose.yml`:
```yaml
api-gateway:
  environment:
    RATE_LIMIT_MAX: "500"   # ← change this number
```

After changing: `docker compose up -d api-gateway` (no rebuild needed for env vars)

---

#### Change database passwords (local)

File: `docker-compose.yml`

```yaml
postgres-product:
  environment:
    POSTGRES_PASSWORD: localpw    # ← change this

product-service:
  environment:
    DB_PASSWORD: localpw          # ← must match above
```

> ⚠️ After changing passwords, run `make down` first (wipes volumes), then `make up`.

---

#### Add seed data to products

File: `services/product-service/db/001_init.sql`

At the bottom, add your INSERT statements:
```sql
INSERT INTO products (sku, name, description, price_cents, currency, stock)
VALUES
  ('MY-SKU-001', 'My Product', 'A great product', 4999, 'USD', 100),
  ('MY-SKU-002', 'Another Product', 'Even better', 9999, 'USD', 50);
```

After changing: `make down && make up` (seed runs only on fresh DB)

---

#### Change which port the gateway listens on

File: `docker-compose.yml`

```yaml
api-gateway:
  ports:
    - "9090:8080"   # ← change 8080 to any port you want (host:container)
```

After changing: `docker compose up -d api-gateway`

---

### 3.3 Common Make Commands

```bash
make up        # Start everything (builds images if needed)
make down      # Stop everything + wipe volumes (fresh start)
make logs      # Tail logs from all containers live
make test      # Run unit + integration tests for all 4 services
make lint      # ESLint all services
make smoke     # Run quick end-to-end test via curl

# Restart just one service (faster than full rebuild)
docker compose restart api-gateway
docker compose up --build -d product-service   # rebuild + restart one service

# See container status
docker compose ps

# Get a shell inside a container
docker compose exec api-gateway sh
docker compose exec postgres-product psql -U app -d products
docker compose exec redis redis-cli
```

---

### 3.4 Verify Everything Works

```bash
# Gateway health
curl localhost:8080/healthz
# Expected: {"status":"ok"}

# List products (checks product-service + postgres are working)
curl localhost:8080/api/v1/products
# Expected: {"data":[...],"count":N}

# Add to cart (checks cart-service + redis are working)
curl -X PUT localhost:8080/api/v1/cart/u1/items/1 \
  -H 'Content-Type: application/json' \
  -d '{"quantity":2}'
# Expected: {"ok":true}

# Place order (checks order-service + all upstreams)
curl -X POST localhost:8080/api/v1/orders \
  -H 'Content-Type: application/json' \
  -d '{"userId":"u1"}'
# Expected: {"orderId":1,"totalCents":...}

# Or run everything at once:
make smoke
```

---

### 3.5 Troubleshooting Local

| Problem | Cause | Fix |
|---------|-------|-----|
| Port 8080 already in use | Another process on 8080 | Change port in docker-compose.yml or kill: `lsof -ti:8080 \| xargs kill` |
| `product-service` keeps restarting | Postgres not ready yet | Wait 30s, it retries. Or: `docker compose logs postgres-product` |
| `Cannot GET /api/v1/products` (502) | Service not started | `docker compose ps` — check all containers are Up |
| DB error: role "app" does not exist | Volume from old run | `make down` then `make up` |
| Images not updating after code change | Old cached layer | `docker compose up --build -d` (the `--build` flag forces rebuild) |
| `make` not found on Windows | Windows has no make | Use: `docker compose up --build -d` directly |

---

## 4. KUBERNETES DEPLOYMENT — Step by Step

### 4.1 Choose Your Cluster

**Option A — Local cluster (no cloud account needed):**
```bash
# kind (recommended for local K8s)
brew install kind          # Mac
kind create cluster --name shopflow --config - <<EOF
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
  - role: control-plane
  - role: worker
  - role: worker
EOF

# OR minikube
minikube start --cpus 4 --memory 8192 --driver docker

# OR k3d (lightweight)
k3d cluster create shopflow --agents 2 -p "8080:80@loadbalancer"
```

**Option B — Cloud cluster:**
```bash
# AWS EKS
eksctl create cluster --name shopflow --region us-east-1 --nodes 3

# Google GKE
gcloud container clusters create shopflow --num-nodes 3 --zone us-central1-a

# Azure AKS
az aks create --resource-group myRG --name shopflow --node-count 3
```

Verify kubectl is pointing at your cluster:
```bash
kubectl cluster-info
kubectl get nodes   # should show your nodes as Ready
```

---

### 4.2 Install Argo CD

```bash
# Create namespace and install
kubectl create namespace argocd
kubectl apply -n argocd \
  -f https://raw.githubusercontent.com/argoproj/argo-cd/stable/manifests/install.yaml

# Wait until all pods are running (takes ~2 minutes)
kubectl wait --for=condition=Ready pods --all -n argocd --timeout=300s

# Get the auto-generated admin password
kubectl get secret argocd-initial-admin-secret \
  -n argocd -o jsonpath="{.data.password}" | base64 --decode
# Copy this password — you'll need it to log in

# Access the Argo CD UI
kubectl port-forward svc/argocd-server -n argocd 8443:443 &
# Open: https://localhost:8443
# Username: admin
# Password: (the one you copied above)

# Log in via CLI
argocd login localhost:8443 \
  --username admin \
  --password <PASTE_PASSWORD_HERE> \
  --insecure
```

---

### 4.3 Push Images to a Registry

Argo CD pulls images from a container registry. You need to build and push your images first.

**Option A — GitHub Container Registry (GHCR) — Recommended:**
```bash
# Log in
echo $GITHUB_TOKEN | docker login ghcr.io -u YOUR_GITHUB_USERNAME --password-stdin

# Build and push all 4 images
cd shopflow-platform

docker build -t ghcr.io/YOUR_GITHUB_ORG/api-gateway:v1.0.0     services/api-gateway
docker build -t ghcr.io/YOUR_GITHUB_ORG/product-service:v1.0.0  services/product-service
docker build -t ghcr.io/YOUR_GITHUB_ORG/cart-service:v1.0.0     services/cart-service
docker build -t ghcr.io/YOUR_GITHUB_ORG/order-service:v1.0.0    services/order-service

docker push ghcr.io/YOUR_GITHUB_ORG/api-gateway:v1.0.0
docker push ghcr.io/YOUR_GITHUB_ORG/product-service:v1.0.0
docker push ghcr.io/YOUR_GITHUB_ORG/cart-service:v1.0.0
docker push ghcr.io/YOUR_GITHUB_ORG/order-service:v1.0.0
```

**Option B — Docker Hub:**
```bash
docker login

docker build -t YOUR_DOCKERHUB_USER/shopflow-api-gateway:v1.0.0     services/api-gateway
docker push YOUR_DOCKERHUB_USER/shopflow-api-gateway:v1.0.0
# ... repeat for other services
```

---

### 4.4 Change #1 — Update Your GitHub Repo URL

**File:** `gitops/argocd/bootstrap/root-app.yaml`

Find and replace:
```yaml
# BEFORE (line ~14)
repoURL: https://github.com/shopflow/shopflow-platform.git

# AFTER — use YOUR repo URL
repoURL: https://github.com/YOUR_ORG/shopflow-platform.git
```

**File:** `gitops/argocd/applicationsets/shopflow-services.yaml`

Find and replace ALL occurrences (there are 2):
```yaml
# BEFORE
repoURL: https://github.com/shopflow/shopflow-platform.git

# AFTER
repoURL: https://github.com/YOUR_ORG/shopflow-platform.git
```

**File:** `gitops/argocd/bootstrap/platform-app.yaml`

```yaml
# BEFORE
repoURL: https://github.com/shopflow/shopflow-platform.git

# AFTER
repoURL: https://github.com/YOUR_ORG/shopflow-platform.git
```

> ✅ Quick check: `grep -r "shopflow/shopflow-platform" gitops/` — replace every result.

---

### 4.5 Change #2 — Update Image Repositories

**File:** `deploy/values/api-gateway/base.yaml`
```yaml
# BEFORE
image:
  repository: ghcr.io/shopflow/api-gateway

# AFTER
image:
  repository: ghcr.io/YOUR_ORG/api-gateway
  tag: "v1.0.0"   # ← add your image tag
```

**File:** `deploy/values/product-service/base.yaml`
```yaml
image:
  repository: ghcr.io/YOUR_ORG/product-service
  tag: "v1.0.0"
```

**File:** `deploy/values/cart-service/base.yaml`
```yaml
image:
  repository: ghcr.io/YOUR_ORG/cart-service
  tag: "v1.0.0"
```

**File:** `deploy/values/order-service/base.yaml`
```yaml
image:
  repository: ghcr.io/YOUR_ORG/order-service
  tag: "v1.0.0"
```

**Also update internal service URLs in base.yaml files:**

`deploy/values/api-gateway/base.yaml` — update to match your namespace:
```yaml
env:
  PRODUCT_SERVICE_URL: http://product-service.shopflow-dev.svc.cluster.local
  CART_SERVICE_URL: http://cart-service.shopflow-dev.svc.cluster.local
  ORDER_SERVICE_URL: http://order-service.shopflow-dev.svc.cluster.local
```

`deploy/values/order-service/base.yaml`:
```yaml
env:
  PRODUCT_SERVICE_URL: http://product-service.shopflow-dev.svc.cluster.local
  CART_SERVICE_URL: http://cart-service.shopflow-dev.svc.cluster.local
```

> ℹ️ For staging/prod, the namespace in the URL changes to `shopflow-staging` / `hcn-prod-ns`.

---

### 4.6 Change #3 — Update Namespaces (optional)

By default the app deploys to:
- `shopflow-dev` (dev)
- `shopflow-staging` (staging)
- `hcn-prod-ns` (prod)

To change the prod namespace, edit **`gitops/argocd/applicationsets/shopflow-services.yaml`**:

```yaml
# Find this block (~line 22):
- { env: prod, namespace: hcn-prod-ns, autoSync: "false", syncWave: "2" }

# Change to your namespace:
- { env: prod, namespace: shopflow-prod, autoSync: "false", syncWave: "2" }
```

Also update the service URLs in `deploy/values/*/base.yaml` to match.

---

### 4.7 Change #4 — Update Domain Names

**File:** `deploy/values/api-gateway/dev.yaml`
```yaml
ingressRoute:
  host: api.dev.shopflow.example   # ← change to your actual domain
```

**File:** `deploy/values/api-gateway/staging.yaml`
```yaml
ingressRoute:
  host: api.staging.shopflow.example  # ← change
```

**File:** `deploy/values/api-gateway/prod.yaml`
```yaml
ingressRoute:
  host: api.shopflow.example   # ← change to your prod domain
```

**File:** `gitops/platform/ingress-traefik/certificate.yaml` — update the domain for TLS cert:
```yaml
spec:
  dnsNames:
    - api.shopflow.example       # ← your domain
    - api.dev.shopflow.example   # ← your dev domain
```

> ℹ️ If you don't have a domain yet, skip this and use port-forwarding instead (Step 4.11).

---

### 4.8 Change #5 — Configure Secrets (Vault/OpenBao)

The services need DB passwords and Redis password. These come from Vault/OpenBao via
External Secrets Operator (ESO).

**Step A — Install and configure OpenBao (or use Vault):**
```bash
# Install OpenBao via Helm
helm repo add openbao https://openbao.github.io/openbao-helm
helm install openbao openbao/openbao -n openbao --create-namespace

# Initialize and unseal (save the keys!)
kubectl exec -it openbao-0 -n openbao -- bao operator init
kubectl exec -it openbao-0 -n openbao -- bao operator unseal <UNSEAL_KEY_1>
kubectl exec -it openbao-0 -n openbao -- bao operator unseal <UNSEAL_KEY_2>
kubectl exec -it openbao-0 -n openbao -- bao operator unseal <UNSEAL_KEY_3>

# Port-forward and log in
kubectl port-forward svc/openbao -n openbao 8200:8200 &
export VAULT_ADDR=http://localhost:8200
bao login <ROOT_TOKEN>
```

**Step B — Store secrets in OpenBao:**
```bash
# Enable KV v2
bao secrets enable -path=secret kv-v2

# Product service DB credentials
bao kv put secret/shopflow/product-service/db \
  username=app \
  password=YOUR_STRONG_PASSWORD_HERE

# Order service DB credentials
bao kv put secret/shopflow/order-service/db \
  username=app \
  password=YOUR_STRONG_PASSWORD_HERE

# Cart service Redis password
bao kv put secret/shopflow/cart-service/redis \
  password=YOUR_REDIS_PASSWORD_HERE

# Also store Postgres admin passwords (used by Bitnami chart)
bao kv put secret/shopflow/postgres-product \
  postgres-password=ADMIN_PW \
  password=YOUR_STRONG_PASSWORD_HERE \
  replication-password=REPL_PW

bao kv put secret/shopflow/postgres-order \
  postgres-password=ADMIN_PW \
  password=YOUR_STRONG_PASSWORD_HERE \
  replication-password=REPL_PW

bao kv put secret/shopflow/redis \
  password=YOUR_REDIS_PASSWORD_HERE
```

**Step C — Update ClusterSecretStore to point at your OpenBao:**

File: `gitops/platform/external-secrets/clustersecretstore.yaml`
```yaml
spec:
  provider:
    vault:
      # Change this to your OpenBao/Vault URL:
      server: "https://openbao.openbao.svc.cluster.local:8200"
      path: "secret"
      version: "v2"
      auth:
        kubernetes:
          mountPath: "kubernetes"
          role: "shopflow"   # ← must match the Vault role you create
```

---

### 4.9 Bootstrap Everything with ONE Command

Once you've made all the changes above and pushed them to Git:

```bash
# Make sure your git changes are committed and pushed
git add -A
git commit -m "chore: configure for my deployment"
git push origin main

# Apply the single root application — Argo CD takes over from here
kubectl apply -f gitops/argocd/bootstrap/root-app.yaml
```

**What happens next (automatically):**

```
Wave -1:  shopflow-platform syncs first
          ├── ESO operator installs
          ├── ClusterSecretStore connects to OpenBao
          ├── Postgres (products) deploys
          ├── Postgres (orders) deploys
          ├── Redis deploys
          ├── Traefik IngressRoute configures
          └── kube-prometheus-stack installs

Wave 0:   product-service and cart-service deploy
          (wait for Postgres and Redis to be healthy)

Wave 1:   order-service deploys
          (needs product and cart ready)

Wave 2:   api-gateway deploys
          (needs all 3 services ready)
```

Total time: ~5-10 minutes for first deploy.

---

### 4.10 Watch Argo CD Deploy

**Via UI:** https://localhost:8443 (if port-forwarded in step 4.2)

**Via CLI:**
```bash
# Watch all applications
watch argocd app list

# Watch a specific app sync
argocd app get shopflow-root
argocd app get api-gateway-dev

# Watch pods come up
kubectl get pods -n shopflow-dev -w

# Check events if something fails
kubectl describe pod -l app=api-gateway -n shopflow-dev
kubectl logs -l app=api-gateway -n shopflow-dev --tail=50
```

**Expected final state:**
```
NAME                      STATUS  HEALTH
shopflow-root             Synced  Healthy
shopflow-platform         Synced  Healthy
api-gateway-dev           Synced  Healthy
product-service-dev       Synced  Healthy
cart-service-dev          Synced  Healthy
order-service-dev         Synced  Healthy
api-gateway-staging       Synced  Healthy
...
```

---

### 4.11 Access the App on K8s

**Option A — Port forward (no domain needed):**
```bash
kubectl port-forward svc/api-gateway 8080:80 -n shopflow-dev
# Open: http://localhost:8080
```

**Option B — NodePort (kind/minikube):**
```bash
# Patch the service to NodePort temporarily
kubectl patch svc api-gateway -n shopflow-dev \
  -p '{"spec":{"type":"NodePort"}}'

# Get the port
kubectl get svc api-gateway -n shopflow-dev
# Look for something like: 80:32456/TCP  → use port 32456

# For minikube: get the URL
minikube service api-gateway -n shopflow-dev --url

# For kind: use localhost with the nodePort
curl http://localhost:32456/healthz
```

**Option C — Via Traefik IngressRoute (real cluster with domain):**
```bash
# Check Traefik's external IP
kubectl get svc traefik -n kube-system
# EXTERNAL-IP → point your DNS A record to this IP

# Then access via domain:
# https://api.dev.shopflow.example
```

---

## 5. Without Vault — Simpler K8s Setup

If you don't want to set up Vault/OpenBao, you can use plain Kubernetes Secrets instead.

**Step 1 — Disable ExternalSecret in values files:**

In each service's `base.yaml`, change:
```yaml
# BEFORE
externalSecret:
  enabled: true
  data: [...]

# AFTER
externalSecret:
  enabled: false
```

**Step 2 — Create Kubernetes Secrets manually:**
```bash
# Product service DB password
kubectl create secret generic product-service-db \
  --from-literal=DB_USER=app \
  --from-literal=DB_PASSWORD=yourpassword \
  -n shopflow-dev

# Order service DB password
kubectl create secret generic order-service-db \
  --from-literal=DB_USER=app \
  --from-literal=DB_PASSWORD=yourpassword \
  -n shopflow-dev

# Cart service Redis password
kubectl create secret generic cart-service-redis \
  --from-literal=REDIS_PASSWORD=yourredispassword \
  -n shopflow-dev
```

**Step 3 — Add env vars directly in values files:**

`deploy/values/product-service/dev.yaml`:
```yaml
env:
  DB_USER: app
  DB_PASSWORD: yourpassword   # ← OK for dev, NOT for prod
  NODE_ENV: development
```

> ⚠️ Never commit real passwords to Git. This approach is only for local K8s testing.

---

## 6. Updating & Redeploying

### Change code → redeploy locally
```bash
# Edit any file in services/
vim services/api-gateway/public/index.html

# Rebuild and restart just that service
docker compose up --build -d api-gateway
```

### Change code → redeploy to K8s

```bash
# Step 1 — Build and push new image
docker build -t ghcr.io/YOUR_ORG/api-gateway:v1.1.0 services/api-gateway
docker push ghcr.io/YOUR_ORG/api-gateway:v1.1.0

# Step 2 — Update the image tag in Git
vim deploy/values/api-gateway/dev.yaml
# Change: tag: "v1.0.0" → tag: "v1.1.0"

# Step 3 — Commit and push
git add deploy/values/api-gateway/dev.yaml
git commit -m "chore: bump api-gateway to v1.1.0 in dev"
git push

# Argo CD detects the change within 3 minutes and deploys automatically (dev/staging)
# For prod — you must manually click Sync in the Argo CD UI
```

### Update a single Helm value without rebuilding

```bash
# Example: increase rate limit in dev without a code change
vim deploy/values/api-gateway/dev.yaml
# Add: env: { RATE_LIMIT_MAX: "1000" }

git add . && git commit -m "chore: increase rate limit in dev" && git push
# Argo CD picks it up and rolls out new pods
```

### Force a manual sync
```bash
argocd app sync api-gateway-dev
argocd app sync api-gateway-dev --force   # even if Argo thinks it's in sync
```

---

## 7. Environment Promotion — Dev → Staging → Prod

### Promote dev image to staging

```bash
# 1. Get current dev image tag
cat deploy/values/api-gateway/dev.yaml | grep tag
# tag: "v1.1.0"

# 2. Update staging to same tag
vim deploy/values/api-gateway/staging.yaml
# Change: tag: "v1.1.0"

# 3. Commit and push — staging auto-syncs
git add deploy/values/api-gateway/staging.yaml
git commit -m "chore: promote api-gateway v1.1.0 to staging"
git push
```

### Promote staging to prod (requires human approval)

```bash
# 1. Update prod values
vim deploy/values/api-gateway/prod.yaml
# Change: tag: "v1.1.0"

# 2. Commit and push
git add deploy/values/api-gateway/prod.yaml
git commit -m "chore: promote api-gateway v1.1.0 to prod"
git push

# 3. Argo CD sees the change but does NOT auto-deploy (prod has autoSync: false)
# Manually trigger sync:
argocd app sync api-gateway-prod

# OR click "Sync" in the Argo CD UI for api-gateway-prod
```

### Rollback prod to previous version

```bash
# Option A — Git revert (recommended — keeps audit trail)
git revert HEAD
git push
argocd app sync api-gateway-prod

# Option B — Argo CD rollback to previous version
argocd app history api-gateway-prod     # see version list
argocd app rollback api-gateway-prod 3  # roll back to version 3

# Option C — Helm rollback
helm rollback api-gateway 1 -n hcn-prod-ns
```

---

## 8. Complete File Change Reference

This is every file you need to edit and exactly what to change for a new deployment.

| File | What to Change | When |
|------|---------------|------|
| `gitops/argocd/bootstrap/root-app.yaml` | `repoURL` → your GitHub URL | K8s deploy |
| `gitops/argocd/bootstrap/platform-app.yaml` | `repoURL` → your GitHub URL | K8s deploy |
| `gitops/argocd/applicationsets/shopflow-services.yaml` | Both `repoURL` values + prod `namespace` | K8s deploy |
| `gitops/platform/external-secrets/clustersecretstore.yaml` | Vault/OpenBao `server` URL | K8s deploy |
| `gitops/platform/ingress-traefik/certificate.yaml` | Your domain names for TLS | K8s deploy |
| `deploy/values/api-gateway/base.yaml` | `image.repository`, `image.tag`, service URLs | K8s deploy |
| `deploy/values/api-gateway/dev.yaml` | `ingressRoute.host` | K8s deploy |
| `deploy/values/api-gateway/staging.yaml` | `ingressRoute.host` | K8s deploy |
| `deploy/values/api-gateway/prod.yaml` | `ingressRoute.host`, `image.tag` for prod | K8s deploy |
| `deploy/values/product-service/base.yaml` | `image.repository`, `image.tag` | K8s deploy |
| `deploy/values/cart-service/base.yaml` | `image.repository`, `image.tag` | K8s deploy |
| `deploy/values/order-service/base.yaml` | `image.repository`, `image.tag`, service URLs | K8s deploy |
| `docker-compose.yml` | Passwords, ports | Local dev |
| `services/api-gateway/public/index.html` | Login credentials (`var USERS`) | Local/K8s |
| `services/api-gateway/src/config.js` | Rate limit defaults | Local/K8s |
| `services/product-service/db/001_init.sql` | Seed data | Local/K8s |

### Minimum changes for first K8s deploy (checklist)

```
□ 1. Push your code to a GitHub repo
□ 2. Build & push 4 Docker images to ghcr.io/YOUR_ORG/...
□ 3. Edit root-app.yaml          → your repoURL
□ 4. Edit platform-app.yaml      → your repoURL
□ 5. Edit shopflow-services.yaml → your repoURL (x2)
□ 6. Edit all 4 base.yaml files  → your image.repository + image.tag
□ 7. Create secrets in Vault/OpenBao  (or disable ESO and use K8s Secrets)
□ 8. git add -A && git commit && git push
□ 9. kubectl apply -f gitops/argocd/bootstrap/root-app.yaml
□ 10. Watch Argo CD at https://localhost:8443
```

---

*All secrets must be in Vault/OpenBao or Kubernetes Secrets — never committed to Git.*  
*For issues, check: `kubectl describe pod <pod-name> -n shopflow-dev` and `kubectl logs <pod-name> -n shopflow-dev`*
