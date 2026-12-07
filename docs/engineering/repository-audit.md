# Repository Audit (evidence-based)

Date: 2026-12-07  
Scope: local repo `/tmp/opencode/rooz-app` + GitHub repo `ramanrohani/rooz-app` (inspected via `git`/`gh`). No production secrets or production data accessed.

## Baseline (verified)
- Default branch: `feature/multiuser-staging` (HEAD `87fd767`, 2026-12-07).
- Open PRs: #23 `ci: harden workflows and gate staging deploy` (CONFLICTING/DIRTY vs default, head `cc04b09`), #34 draft `Protect account deletion with backup flow` (open), others dependabot.
- Open issue: #27 admin/config unblock (has owner follow-up + status evidence comment).
- CI signals (latest default SHA `87fd767`): Verify Rooz success (run 47789786894), SonarCloud success (run 47789786752). Manual Deploy Cloudflare Worker success on staging SHA `3f400e4` (run 47718650507). Prior default failures on `88b2ca0`: deploy missing `CLOUDFLARE_API_TOKEN` (47648070447), Sonar unauthorized/project-not-found (47648070403), CodeQL mixed/default-vs-advanced failure (47648070384).
- Local verification (this audit): `npm run typecheck` pass; `npm run lint` pass (`0 new errors; 179 existing errors allowed by PR #2 baseline; 39 warnings`); `npm test` pass (42 files, 0 fail); `npm run build` pass.

## Findings

### P0 Critical
| ID | Finding | Evidence | Risk / root cause | Recommendation | Verification |
|---|---|---|---|---|---|
| P0-1 | No branch protection/ruleset on default branch | `gh api repos/ramanrohani/rooz-app/branches/feature/multiuser-staging/protection` => 404; `gh api repos/ramanrohani/rooz-app/rulesets` => `[]` | Unreviewed/broken changes can land; no required-check enforcement | Configure ruleset: PR required, required checks (Verify Rooz + selected code scanning + Sonar gate as decided), block force-push/deletion, linear history | API/UI shows ruleset; PR cannot merge without checks |
| P0-2 | Workflow/code-scanning configuration drift (CodeQL overlap risk) | Default `ci.yml` contains CodeQL analyze job; historical default run 47648070384 failed with CodeQL analyze conflict; `code-scanning/default-setup` API returned 403 (admin scope required) | Duplicate/conflicting scan configs can fail CI or hide authoritative signal | Choose ONE mode (Default Setup OR advanced workflow). Keep only chosen path; pin actions to SHAs; document decision | One code-scanning configuration reports on PR/default |
| P0-3 | PR #23 (CI hardening) is stale/conflicting | PR #23 mergeable=CONFLICTING/DIRTY against default; head `cc04b09` lacks local follow-ups `8e1d3a0`,`67c89b3` | Hardening/governance fixes not merged; duplicate/confused workflow state | Rebase/recreate PR on `87fd767`; keep only relevant hardening/docs; do not overwrite PR #33 fixes | PR mergeable, checks green |
| P0-4 | Staging deploy path depends on external secrets/config | Deploy run 47648070447 failed missing `CLOUDFLARE_API_TOKEN`; later manual run 47718650507 succeeded; deploy workflow still requires staging env secrets/vars | Misconfigured secrets block release; secret leakage risk if mishandled | Keep secrets in GitHub staging environment/Cloudflare; verify names/rotation; no secrets in repo/logs | Manual dispatch preflight passes with publish unchecked |

### P1 High
| ID | Finding | Evidence | Risk / root cause | Recommendation | Verification |
|---|---|---|---|---|---|
| P1-1 | Actions not pinned to immutable SHAs | `.github/workflows/*.yml` use `actions/checkout@v4`, `actions/setup-node@v4`, `github/codeql-action/*@v4`, `SonarSource/sonarqube-scan-action@v6` | Supply-chain tag-move risk | Pin to verified SHAs with version comment; add Dependabot/actions review | Workflow uses full SHAs; actionlint passes |
| P1-2 | Lint baseline debt is large | `eslint-baseline.json` baseline mechanism; lint reports 179 existing allowed errors, 39 warnings | Real defects can hide in baseline | Burn down touched-file debt; ratchet baseline downward; keep "no new errors" gate | Baseline count decreases over time |
| P1-3 | Test coverage not measured/gated | `npm run test:coverage` script exists (`tests/helpers/run-coverage.mjs`, c8) but CI does not run/upload/gate it; no measured baseline recorded | Regressions in critical flows may slip in | Run coverage in CI, publish artifact, set initial baseline then ratchet | Coverage report artifact + documented baseline |
| P1-4 | CI/Sonar workflow duplication | `ci.yml` runs verify+CodeQL; `sonarcloud.yml` runs typecheck/lint/coverage/scan separately; staging-checks action also runs checks | Extra runtime/cost and config drift | Make verify reusable/composite single source; Sonar consumes verification where safe; avoid duplicate installs/builds | Workflow graph shows no unjustified duplicate jobs |
| P1-5 | Secret scanning/dependency review workflows absent | No `.github/workflows/dependency-review.yml` or secret-scan workflow in default branch | Dependency/secret risks reach merge late | Add dependency-review on PR and secret scanning (or document GitHub secret scanning enablement) | Checks run on PR |
| P1-6 | DB migration CI check absent | No dedicated migration-check workflow; migrations exist in `drizzle/` and `staging-migrations/` (0010/0011) | Broken migrations discovered late | Add deterministic migration smoke against disposable local SQLite/D1-local state | CI job applies migrations cleanly |

### P2 Medium
| ID | Finding | Evidence | Risk / root cause | Recommendation | Verification |
|---|---|---|---|---|---|
| P2-1 | Required governance docs missing on default | No `AGENTS.md`, `CODEOWNERS`, issue/PR templates, `docs/security/threat-model.md`, privacy model, runbooks on default | Inconsistent reviews/operations | Add minimal, evidence-based docs/templates | Files present; PR template used |
| P2-2 | Workflow permissions broad in places / not least-privilege everywhere | CI codequality job requests `security-events: write` while also running full verify; deploy has mixed concerns | Token misuse blast radius | Split responsibilities; minimal permissions per job | Workflow permissions audit passes |
| P2-3 | Release/rollback/DR docs partially exist but not complete governance set | `deployment/STAGING-RELEASE.md` exists; no `docs/operations/deployment.md`/rollback/incident/DR runbooks | Operational ambiguity during incidents | Add runbooks aligned with actual Cloudflare/GitHub flow | Runbooks referenced by README/CONTRIBUTING |
| P2-4 | npm audit warnings/debt visibility | Local build warned about baseline-browser-mapping age; prior audits exist in workflows | Dependency risk accumulates | Track via Dependabot + `npm audit --audit-level=high` gate + periodic updates | Audit step green / tracked exceptions |

### P3 Low
| ID | Finding | Evidence | Risk / root cause | Recommendation | Verification |
|---|---|---|---|---|---|
| P3-1 | Console/log noise in tests/scripts | Test output includes expected stderr lines (rate-limit/Telegram/google-calendar tests) | Noise can hide real failures | Keep expected-error assertions; reduce stray logs where safe | Test output cleaner, behavior unchanged |
| P3-2 | Default branch name differs from prompt target (`main`) | Default is `feature/multiuser-staging` | Governance confusion | Keep current default; document migration path to `main` when approved | Docs/rulesets reference actual branch |

## Sensitive areas reviewed (static)
- Auth/session/rate-limit: `lib/multiuser-auth.ts`, `tests/multiuser.test.mjs`, registration journey browser test.
- Multi-user data isolation/privacy routes: `lib/multiuser-data.ts`, `app/api/calendar/route.ts`, account-data tests.
- Telegram webhook/integration: `lib/telegram-webhook.ts`, `lib/multiuser-telegram.ts`, tests.
- Google Calendar OAuth/token handling: `lib/google-calendar.ts`, `lib/google-calendar-crypto.ts`, tests.
- Migrations/schema: `drizzle/`, `staging-migrations/`, migration tests/scripts.

## Blocked / not verified
- GitHub code scanning default setup state (403 admin scope).
- Remote GitHub rulesets/branch protection changes (no admin evidence/permission).
- SonarCloud project binding/token values (secrets not visible; only run outcomes observed).
- Production deployment/readiness (no authorized production action performed).
