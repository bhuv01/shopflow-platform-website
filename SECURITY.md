# Security Policy

## Reporting a vulnerability
Email security@shopflow.example (or open a private GitHub Security Advisory).
Do **not** open public issues for vulnerabilities. We acknowledge within 48h.

## Controls in this repository

### Supply chain
- Container images scanned with Trivy; builds fail on HIGH/CRITICAL (unfixed ignored).
- SBOM generated with Syft (SPDX) and attached as an attestation.
- Images signed with cosign (keyless, Sigstore/Fulcio OIDC) + SLSA provenance.
- Recommended: enforce signature verification at admission (Kyverno/Gatekeeper).

### Secrets management
- No secrets in Git. gitleaks runs on every PR and push.
- Runtime secrets pulled from OpenBao/Vault via External Secrets Operator.
- Revocation strategy: rotate the OpenBao Kubernetes-auth role to cut access instantly.

### Application & code
- CodeQL (security-extended) SAST on every PR.
- Dependency review gate blocks new high-severity dependencies.
- Dependabot weekly updates for npm, Docker, and GitHub Actions.

### Runtime hardening (PodSecurity "restricted")
- runAsNonRoot, fixed non-root UID/GID 10001
- readOnlyRootFilesystem with a writable /tmp emptyDir
- allowPrivilegeEscalation: false, all capabilities dropped
- seccompProfile: RuntimeDefault
- automountServiceAccountToken: false

### Network
- Per-service NetworkPolicy: ingress only from api-gateway + monitoring namespace.
- TLS terminated at Traefik; HTTP→HTTPS redirect enforced.
- Edge rate limiting in the api-gateway.

## Least privilege
- Argo CD AppProject restricts allowed source repos, destination namespaces, and
  cluster-scoped resources.
- CODEOWNERS requires security-team review on secret-store and policy changes.
