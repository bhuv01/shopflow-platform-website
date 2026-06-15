# ShopFlow Operations Runbook

## On-call quick reference

### Deploy / rollback
- Deploy to prod: Argo CD UI → `*-prod` apps → **Sync** (manual by design).
- Rollback (fast): `argocd app rollback <service>-prod <previous-revision>`.
- Rollback (durable): `git revert <commit>` on the GitOps path; Argo CD reconciles.

### Alert: ServiceHighErrorRate (5xx > 5%)
1. Identify the service from the alert label.
2. Check recent syncs: `argocd app history <service>-prod`.
3. If it correlates with a deploy → rollback (above).
4. Check dependencies: `kubectl get pods -n data` (Postgres/Redis healthy?).
5. Inspect logs: `kubectl logs -n hcn-prod-ns -l app.kubernetes.io/name=<service> --tail=200`.

### Alert: ServiceHighLatencyP99 (> 1s)
1. Check HPA: `kubectl get hpa -n hcn-prod-ns` — is it maxed out?
2. Check DB/Redis saturation via Grafana data-tier dashboard.
3. Scale temporarily: bump `autoscaling.maxReplicas` in `<service>/prod.yaml` (PR).

### Alert: PodCrashLooping
1. `kubectl describe pod -n hcn-prod-ns <pod>` — OOMKilled? Bad config? Failed probe?
2. OOM → raise memory limits in values. Probe → check `/readyz` dependency.
3. Bad secret → confirm ExternalSecret synced: `kubectl get externalsecret -A`.

### Database connectivity lost
1. `kubectl get pods -n data` and check Postgres/Redis primary.
2. Verify the service's DB env + secret: `kubectl get secret <svc>-secret -n <ns>`.
3. Services return 503 on `/readyz` (by design) so they leave the LB rotation cleanly.

## Useful commands
```bash
argocd app list
argocd app get <service>-<env>
kubectl get applicationset -n argocd
kubectl get externalsecret -A
```
