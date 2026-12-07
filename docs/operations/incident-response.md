# Incident Response Runbook

## Trigger examples
- Failed deploy/health mismatch, elevated 5xx/auth failures, webhook/notification failure spikes, data isolation concern, secret exposure suspicion.

## Immediate actions
1. Contain: pause deploys/release promotions; do not expose secrets or PII.
2. Assess severity (P0-P3) using evidence (logs, run URLs, health checks).
3. Preserve evidence: workflow run IDs, SHAs, timestamps, sanitized errors.
4. Mitigate with least-risk reversible action (disable feature flag/path, rollback Worker if schema-compatible, block traffic only with approval).
5. Communicate status factually; no speculation.

## Security/privacy incident
- Rotate affected credentials.
- Determine blast radius with synthetic/repro steps where possible.
- Do not copy production personal data into chat/issues.
- Open private/security channel per `SECURITY.md`.
