# Contributing

## Workflow
1. Branch from `main`: `feat/<short-desc>` or `fix/<short-desc>`.
2. Keep changes scoped to one service/concern where possible.
3. PR titles MUST follow Conventional Commits (`feat:`, `fix:`, `chore:`, ...) — enforced.
4. Fill in the PR template (rollout/rollback section is required).

## Local checks before pushing
```bash
make lint
make test
make up && make smoke   # optional end-to-end
```

## Adding a new microservice
1. Scaffold under `services/<name>/` following the existing service layout
   (config validation, /healthz, /readyz, /metrics, graceful shutdown, hardened Dockerfile).
2. Add `deploy/values/<name>/{base,dev,staging,prod}.yaml`.
3. Add the service to the `ci.yml` paths-filter and to the ApplicationSet list generator.
4. Add a CODEOWNERS entry.
No new pipeline YAML needed — services inherit `reusable-service-ci.yml`.

## Definition of done
- Tests added/updated and green
- Metrics/logs considered (observability)
- Helm values updated if config changed
- Backwards compatible or migration documented
- No secrets committed
