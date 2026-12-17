# Roozama CI/CD operations

The only target of this release process is `rooz-staging` at
[therealraman.shop](https://therealraman.shop), with its own D1 database. The release
branch is `feature/multiuser-staging`. A push, a merged PR, a successful preflight,
and a verified live release are different states. None implies the next.

## Workflow map

| GitHub Actions workflow | Trigger | Responsibility |
| --- | --- | --- |
| [Verify Rooz](../.github/workflows/ci.yml) | PRs and pushes to `main`, `master`, `feature/multiuser-staging`, `fix/**` and `codex/**` | `verify` runs the [shared staging checks](../.github/actions/staging-checks/action.yml): install, typecheck, lint, test, secret and dependency scans, build, Worker smoke, Wrangler dry run, and Chromium/WebKit. The **Code quality and security analysis** job runs after `verify`, uploads JavaScript/TypeScript CodeQL SARIF and rejects missing output or High/Critical findings under the release checker. No cloud deploy. |
| [SonarCloud](../.github/workflows/sonarcloud.yml) | Same-repository PRs (opened, synchronized, reopened); pushes to `feature/multiuser-staging` only | Fails early if `SONAR_TOKEN` is missing, generates Chromium coverage and submits LCOV with the pinned scanner, then waits for the Sonar Quality Gate. Verify Rooz owns standalone typecheck/lint. Fork PRs do not get the secret-backed scan job. |
| [Migration Smoke](../.github/workflows/migration-smoke.yml) | PRs, pushes to Staging/`main`/`master`, manual dispatch | Exercises migrations on disposable SQLite and runs migration tests. Does not touch remote D1. |
| [Actionlint](../.github/workflows/actionlint.yml) | PRs or Staging pushes changing Actions/workflow files; manual dispatch | Lints all workflow YAML. A docs-only PR need not produce this check. |
| [Deploy Cloudflare Worker](../.github/workflows/deploy-cloudflare.yml) | Manual dispatch, and its jobs only run from `feature/multiuser-staging` | Rebuilds the selected revision with the shared checks, packages the build by SHA, and checks the protected environment credentials and remote Staging schema. With **Publish** checked, also enforces exact-revision CI/Sonar provenance and publishes the verified artifact. |

The Staging branch requires the GitHub Actions contexts `verify` and
`Code quality and security analysis` (including for administrators). Merge a
reviewed PR through branch protection; do not rename required jobs without
coordinating their settings. The deploy workflow separately requires successful
**push** runs of `ci.yml` and `sonarcloud.yml` for the *current exact Staging HEAD*.
A green PR check, another branch's run or an older successful run does not satisfy
publication provenance. The deploy rebuild is intentional, not redundant: its own
verified artifact is the only one it publishes.

Configure GitHub code scanning for the repository-managed **advanced** CodeQL job
in Verify Rooz, the single CodeQL analysis owner on PRs and pushes. Do not enable
CodeQL Default Setup or add another workflow for the same language. Configure
SonarCloud for **CI-based analysis**, not simultaneous Automatic Analysis. Keep
Cloudflare Workers Builds disconnected from this Worker and avoid alternate deploy
hooks that bypass the protected workflow. Weekly update PRs are managed by
[Dependabot](../.github/dependabot.yml).

## Required settings and credentials

These are names, not values. Enter credentials only in the provider's approved
secret UI. Do not copy values, database rows, backups or key material to Actions
artifacts, Issues or chat.

| Location | Setting | Purpose |
| --- | --- | --- |
| GitHub repository Actions secrets | `SONAR_TOKEN` | Token with **Execute Analysis** on the imported Sonar project. The job does not use the protected Staging environment. |
| GitHub repository Actions variables | `SONAR_ORGANIZATION`, `SONAR_PROJECT_KEY` | Set explicitly to match the imported project. Workflow fallbacks are `ramanrohani` and `ramanrohani_rooz-app`. |
| GitHub protected `staging` environment variable | `CLOUDFLARE_ACCOUNT_ID` | Selects the account hosting `rooz-staging`. |
| GitHub protected `staging` environment secrets | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_D1_READ_TOKEN` | Separate credentials for the Staging Worker and read-only schema checks; the Worker credential does not need D1 edit access. Use the narrowest scopes in the runbook. |
| GitHub protected `staging` environment secrets | `DELETION_LEDGER_ENCRYPTION_KEY`, `DELETION_LEDGER_DATA_KEYS` | Escrowed key inputs required to publish; a read-only preflight does not validate recovery. Follow the [recovery runbook](../deployment/ACCOUNT-DELETION-RECOVERY.md). |
| GitHub protected `staging` environment variable | `ROOZ_DELETION_RECOVERY_APPROVED_SHA` | Required to publish with account deletion enabled. Record only the exact independently tested, owner-approved Staging SHA. Never reuse an earlier SHA or turn off an already active feature to bypass this check. |
| Cloudflare `rooz-staging` Worker secret bindings | `MAIL_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_TOKEN_ENCRYPTION_KEY` | The workflow checks binding names, not values; keep the service credentials scoped to Staging. |

Restrict the GitHub `staging` environment to `feature/multiuser-staging`. Verify
the required reviewer setting, **Prevent self-review**, and disabled admin bypass
where available; a branch protection check does not attest those environment
settings. Apply the full [one-time setup](../deployment/STAGING-RELEASE.md#one-time-release-setup).

## Preflight, publish, and verify

1. Confirm the protected branch, permissions, disconnected auto-builds, active
   Worker version and runtime setting parity. Review pending migrations, record a
   fresh backup bookmark, and verify recovery evidence using the
   [Staging release runbook](../deployment/STAGING-RELEASE.md#release-sequence).
2. In Actions, pick the dispatch from the Staging branch with **Publish** unchecked
   (`publish=false`, the default). This rebuilds and checks Worker credentials,
   binding names and D1 schema without publishing or applying migrations. The same
   protected environment still applies. A green preflight does not prove CI/Sonar
   release provenance, recovery, or rollout.
3. Only after the migration, recovery and release gates are satisfied, dispatch with
   **Publish** checked under the documented approval process. Preserve approved
   active runtime settings, including the account-deletion setting; a release must
   not use an unchecked deletion input simply to avoid exact-SHA approval.
4. Verify the Cloudflare active version and the [live health endpoint](https://therealraman.shop/health):
   HTTP 200, JSON `status: ok` and environment `staging`, the *exact released commit SHA*,
   and the expected readiness flags. The publish job requires an accessible landing
   page too. Smoke-test with isolated accounts.
   Record the workflow run, commit, version, and health result together.

If a candidate introduces a migration, use the runbook on that exact revision.
For example, a revision that includes the Telegram Undo 0022 gate needs a verified
receipt and trigger definitions before publishing. A green PR or disposable SQLite
smoke test does not show that the migration is applied to Staging. Do not run a
blanket migration command to clear a schema error.

## Troubleshooting

| Symptom | Check first |
| --- | --- |
| A required check is missing, or CodeQL reports overlapping configuration | Match the PR revision and the two required status-context names. Confirm code scanning uses the repo-managed analysis, not Default Setup alongside it. Inspect the CodeQL job and SARIF validation; a missing result is not a clean scan. |
| Sonar reports `403`, `not allowed to use private projects`, or `Project not found` | Inspect the failing step. Verify project binding, org/key, token scope and permissions, CI analysis mode, and whether the plan permits the project's visibility. Only an authorized owner should change billing/visibility or rotate tokens; do not make a repo public to bypass an error. |
| Sonar scanned but the gate is red, or coverage is zero | Separate analysis submission from gate failure. Verify LCOV was generated/imported by the coverage step and inspect the Sonar gate for the correct revision. Do not skip coverage or turn failures into success. |
| `Exact revision has no successful … push run` or Staging HEAD changed | Ensure both named workflow **push** runs succeeded for the branch tip being released. If HEAD changed, review and retest that revision; don't approve a stale release. |
| A preflight reports missing credentials, a binding mismatch or a schema error | Check the named Staging environment variable/secret, the Worker credential vs D1 read credential and the pinned Worker/database. Use the exact migration procedure in the release runbook. Do not grant broad access or run another environment's migration. |
| GitHub Actions is green but the site still shows an old version | Confirm **Publish** was enabled and the publish job actually ran. Compare the active Worker version and `/health` revision. If those don't match the approved release, inspect the rollout rather than asserting success or changing DNS. |
| Account deletion recovery evidence or SHA is missing | Keep the current deployment in place. Follow the [isolated recovery drill](../deployment/ACCOUNT-DELETION-RECOVERY.md) and have the authorized operator confirm the exact revision. A preflight or backup bookmark alone does not prove recovery. |

Update this guide and the linked runbooks in the same PR whenever workflow triggers,
required check names, settings, or release prerequisites change.
