# Observability

## Current signals (verified in code/config)
- `/health` endpoint reports environment/revision/readiness flags (`deployment/deploy-staging.mjs`, smoke checks).
- Cloudflare Worker logs/observability are the primary platform (see `deployment/STAGING-RELEASE.md` notes).
- CI/deploy artifacts: GitHub Actions logs, Playwright reports/screenshots where configured.

## Minimum operational checks
- Deploy gate: typecheck/lint/test/build/audit/secret scan/browser/CodeQL.
- Post-deploy: `/health` revision + schema flags; landing page smoke.
- Monitor worker exceptions, auth failures, webhook/notification failures, migration/readiness 503s.

## Gaps
- No Sentry/external APM configured in repo; do not add without privacy review.
- SLOs in prompt are targets, not measured guarantees.
- Alert routing/ownership requires admin confirmation.
