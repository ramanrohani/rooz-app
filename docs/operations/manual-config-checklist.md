# Manual Configuration Checklist (admin/owner)

These items require GitHub/Cloudflare/Google/Telegram admin access and cannot be completed safely from code changes alone.

## GitHub (admin)
- [ ] Choose ONE CodeQL mode: keep Default Setup OR remove it and use advanced workflow. Do not run both.
- [ ] Add branch protection/ruleset for `feature/multiuser-staging` (require PR, required checks, no force-push, review rules as agreed).
- [ ] Confirm required status checks: Verify Rooz, SonarCloud (if gate), actionlint, dependency-review, migration-smoke/code-quality as intended.
- [ ] Confirm Actions secrets/env protections for staging (`CLOUDFLARE_API_TOKEN`, `STAGING_BASE_URL`, `STAGING_SMOKE_EMAIL`, `STAGING_SMOKE_PASSWORD`, Sonar token, etc.).
- [ ] Enable/confirm secret scanning & push protection settings at repo/org level.

## Cloudflare / staging
- [ ] Confirm Worker/D1 staging bindings and secrets match `deployment/wrangler.staging.json`.
- [ ] Confirm production deploy path is separate and approval-gated before any production change.
- [ ] Verify `/health` returns expected `environment` and deployed `revision`.

## Data/privacy
- [ ] Confirm independent encrypted deletion-ledger backup and restore test evidence before enabling sensitive deletion flows.
- [ ] Approve any migration/data backfill/retention actions; run with rollback plan.

## Release
- [ ] Decide release tagging/changelog automation (manual now).
- [ ] Configure CODEOWNERS reviewers/teams as real owners.
