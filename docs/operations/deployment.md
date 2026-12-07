# Deployment Runbook

## Authoritative staging path (verified)
- Workflow: `.github/workflows/deploy-cloudflare.yml` (`workflow_dispatch`, branch `feature/multiuser-staging` only).
- Checks before publish: staging checks action, secret scanner, npm audit high, build, smoke-built-worker, wrangler dry-run, Playwright Chromium+WebKit, CodeQL release gate (`deployment/check-codeql-release.mjs`).
- Publish requires GitHub `staging` environment approval/controls and `ROOZ_PUBLISH_STAGING=true` input.
- Worker config: `deployment/wrangler.staging.json` (worker `rooz-staging`, D1 binding `DB`, route `therealraman.shop`).
- Post-deploy verification: `/health` confirms environment/staging revision/flags; landing page checked.

## Manual preconditions
- Cloudflare Git auto-deploy disconnected for this Worker (avoid dual deploy paths).
- GitHub staging environment restricted to `feature/multiuser-staging` with reviewer protection.
- Secrets/vars present (names only): `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_D1_READ_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`; Worker secrets verified by name.
- Migration readiness checked before publish when schema changes.

## Safe operator flow
1. Confirm CI green on target SHA.
2. Run workflow with `publish=false` (preflight).
3. Obtain human approval and confirm migration/recovery evidence.
4. Run workflow with `publish=true`.
5. Verify `/health`, key user flows, and logs/alerts.

## Production
No production deployment is authorized by this document. Any production path requires separate approved workflow/config, credentials, and rollback validation.
