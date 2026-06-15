# syntax=docker/dockerfile:1.7
# ---- Stage 1: dependencies ----
FROM node:20.18-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN --mount=type=cache,target=/root/.npm \
    npm install --omit=dev --no-audit --no-fund

# ---- Stage 2: runtime ----
FROM node:20.18-bookworm-slim AS runtime
ENV NODE_ENV=production \
    NODE_OPTIONS="--max-old-space-size=256"
WORKDIR /app

# Run as an unprivileged, well-known UID (non-root) for PodSecurity "restricted".
RUN groupadd --gid 10001 app && useradd --uid 10001 --gid app --no-create-home app

COPY --from=deps --chown=app:app /app/node_modules ./node_modules
COPY --chown=app:app package.json ./
COPY --chown=app:app src ./src

USER 10001
EXPOSE 8080

# Container-level healthcheck (defence in depth alongside k8s probes).
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# tini-style signal handling is provided by node; we forward SIGTERM in index.js.
CMD ["node", "src/index.js"]
