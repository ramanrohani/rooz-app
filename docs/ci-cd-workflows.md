# CI/CD Workflows (Rooz)

## Workflow map

- `.github/workflows/ci.yml` (`Verify Rooz`)
  - Triggers: `pull_request`, `push` to `main`, `master`, `feature/multiuser-staging`, `fix/**`, `codex/**`, `ci/**`, and `workflow_dispatch`.
  - Purpose: canonical verification gate.
  - Checks: dependency install, typecheck, lint, tests, production build, browser tests (when configured).

- `.github/workflows/verify-reusable.yml` (`Verify (reusable)`)
  - Purpose: single source of truth for verification steps to avoid drift across workflows.

- `.github/workflows/codeql.yml` (`CodeQL`)
  - Triggers: `pull_request`, `push` to protected/mainline branches, weekly schedule, `workflow_dispatch`.
  - Purpose: JavaScript/TypeScript security/static analysis.
  - Mode: advanced workflow. Repository must not run GitHub Code Scanning Default Setup at the same time (choose one source of truth).

- `.github/workflows/sonarcloud.yml` (`SonarCloud`)
  - Triggers: `push` to mainline branches, `pull_request` (same-repo), `workflow_dispatch`.
  - Purpose: SonarCloud analysis.
  - Requirements: `SONAR_TOKEN` secret; `SONAR_ORGANIZATION` and `SONAR_PROJECT_KEY` repository variables when defaults do not match the SonarCloud project.
  - Behavior: skips with an explicit message when `SONAR_TOKEN` is not configured.

- `.github/workflows/deploy-cloudflare.yml` (`Deploy Cloudflare Worker`)
  - Triggers: `workflow_run` after successful `Verify Rooz` on `feature/multiuser-staging`, or manual `workflow_dispatch`.
  - Purpose: build and deploy staging Worker only from a verified ref.
  - Environment: `staging`.
  - Requirements: `CLOUDFLARE_API_TOKEN` in `staging` environment; Worker secrets managed in Cloudflare (`MAIL_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`).
  - Post-deploy checks: `GET /health` JSON status and public homepage availability.

## Required repository configuration

1. Branch protection/ruleset on the target branch requires `Verify Rooz / verify`.
2. Code scanning mode is explicitly selected: Default Setup **or** `.github/workflows/codeql.yml` (not both).
3. SonarCloud project binding matches `SONAR_ORGANIZATION`/`SONAR_PROJECT_KEY` (or the documented defaults).
4. Cloudflare `staging` environment contains a valid `CLOUDFLARE_API_TOKEN` with Worker + D1 deploy permissions.

## Operational notes

- Deploy is gated by successful verification (`workflow_run`) to prevent unverified releases.
- Actions are pinned to immutable commit SHAs.
- Workflow permissions are least-privilege.
- Concurrency prevents redundant runs; staging deploy is non-canceling.
- `deployment/wrangler.staging.json` is the staging deployment contract; build output must exist at `dist/server/index.js` and `dist/client` before deploy.

## Troubleshooting

- **Deploy fails before upload:** confirm `CLOUDFLARE_API_TOKEN`, account permissions, D1 binding, routes/custom domain, and wrangler dry-run output.
- **CodeQL fails with configuration conflict:** disable Default Setup when using `codeql.yml` (or remove `codeql.yml` when using Default Setup).
- **SonarCloud fails:** confirm token, org/project key, and SonarCloud Automatic Analysis setting (avoid conflicting analysis sources).
- **Staging health check fails:** inspect `https://therealraman.shop/health` response and Cloudflare Worker logs; verify required runtime secrets/bindings.
