# CI/CD Workflows (Rooz)

This proposal builds on PR #23; do not merge or deploy without independent review. The current default remains feature/multiuser-staging.

## Workflow map

- `.github/workflows/ci.yml` (Verify Rooz) calls `verify-reusable.yml` for install, typecheck, lint, test, build and configured browser tests.
- `.github/workflows/codeql.yml` runs advanced JS/TS CodeQL. Choose Default Setup or advanced, not both; analysis execution does not establish zero findings.
- `.github/workflows/sonarcloud.yml` requires explicit SONAR_TOKEN, SONAR_ORGANIZATION and SONAR_PROJECT_KEY for trusted runs and waits for the actual quality gate. Fork PR analysis is skipped without credentials; review and a successful trusted push scan are required before staging. Missing configuration on trusted runs is a failure, not a green skip.
- `.github/workflows/deploy-cloudflare.yml` is manual-only on feature/multiuser-staging. No arbitrary ref input or privileged workflow_run trigger. The exact dispatch SHA must still be the current staging branch head and have successful latest push runs of Verify Rooz, CodeQL and SonarCloud. Missing/failed/skipped checks block deployment. Recheck before upload; an unavoidable small race with concurrent pushes remains, so use branch/environment protection. Never use this workflow for production.

The staging-only config and guarded deployment script are reused. The health contract is status=ok and environment=staging (lib/staging-health.ts); HTTP 200 is required, response body is not printed. Smoke does not establish all features work. No migrations are executed by this pipeline. A fresh build on the verified SHA is reproducible in principle via the lockfile but is not promotion of the original CI artifact; artifact promotion remains a separate improvement.

## Required owner configuration

1. Configure branch protection/rulesets with actual check names and explicit fork review policy. Protect the staging environment, restrict deployment branches and require independent authorization; remote settings are not changed here.
2. Select CodeQL mode and review actual findings.
3. Configure SonarCloud project binding, required variables and scoped token in GitHub settings; verify actual quality gate and coverage configuration. Do not copy token values into issues/logs.
4. Configure scoped Cloudflare staging token and required Worker secrets; verify exact account/Worker/D1 binding and sole deployment authority. No production credentials.
5. Review the release gate and negative tests; run actionlint and full CI. Only after approval perform a manual staging release and record the real outcome.

## Troubleshooting and rollback

- Missing/stale/failed exact-SHA check: wait for authorized trusted push checks; never bypass the release guard.
- Sonar failure: validate project binding, credentials, analysis mode and actual quality gate. Do not lower thresholds to obtain green.
- Dry-run/deploy failure: check staging-only account, permissions, binding and config without exposing secrets. The local Wrangler dry-run and real upload are not yet verified by this patch.
- Health failure: verify status, environment, DB migration readiness and private provider logs. Do not print sensitive responses.
- Revert workflow-only changes if necessary; keep deployment disabled if gate safety is uncertain. Worker rollback does not revert D1. No automatic release or production rollback is authorized.
