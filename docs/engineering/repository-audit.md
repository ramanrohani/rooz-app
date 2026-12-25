# Rooz repository audit — initial evidence baseline

Date: 2026-12-06. Baseline: `82eff3a36c64b4cb27c9a0fe6d79debf483f67af` (default branch `feature/multiuser-staging`). This is a **partial audit**, not a production-readiness certification. Evidence is based on GitHub repository metadata, the complete tracked-path inventory, selected source/configuration reads and actual Actions job logs. Local clone failed because the execution environment could not resolve github.com; dependencies and fresh tests were not run locally. No live data, credentials, dashboards, or deployments were accessed.

## Inventory

- Public repository; connector reports pull/push/triage but no admin/maintain. 13 branch refs, no main/master ref in returned inventory. 10 open PRs and 6 standalone open issues at inspection. All returned branches have protected=false; effective rulesets require separate verification.
- Existing CI hardening PR [#23](https://github.com/ramanrohani/rooz-app/pull/23), head `dd9438339b30bf9386bf9621ac1f3c5f6011fe28`, targets current default. Issues #16–21 already cover CI/CD. Do not duplicate them.
- React/Next-compatible Vinext application, Cloudflare Worker entrypoint (`worker/index.ts`), D1, Drizzle legacy schema, multi-user SQL migrations, Google Calendar OAuth, Telegram, Resend email, PWA. Strict TypeScript; npm lockfile and Node >=22.13, CI Node 22.22.0.
- Existing security work: `task-08-security-hardening-report.md`, `tests/security-boundaries.test.mjs`, `tests/multiuser.test.mjs`, `tests/cycle-sharing.test.mjs`, `tests/google-calendar.test.mjs`, `tests/telegram-webhook.test.mjs`. These are useful evidence but not exhaustive assurance.
- PWA service worker caches offline page and icons only (`public/sw.js`); live CDN caching behavior not verified.

## CI baseline

| Evidence | Observed result |
|---|---|
| [Default Verify](https://github.com/ramanrohani/rooz-app/actions/runs/47658211230) | npm ci, typecheck, baseline lint, tests, build, browser step and CodeQL completed successfully. Log reports 30/30 non-browser, 7/7 Chromium and 7/7 WebKit test-runner entries. |
| [Default Sonar](https://github.com/ramanrohani/rooz-app/actions/runs/47658211342) | Structural checks passed; scan failed, scanner exit code 3. |
| [Previous deploy](https://github.com/ramanrohani/rooz-app/actions/runs/47648070447) | Verification succeeded; Wrangler step failed, exit 1; smoke step skipped. Historical SHA 88b2ca0, not proof of current deployment status. |
| [PR #23 Verify](https://github.com/ramanrohani/rooz-app/actions/runs/47670455074) | Verification and browser step success. |
| [PR #23 CodeQL](https://github.com/ramanrohani/rooz-app/actions/runs/47670455125) | Init and analyze executed successfully; alert inventory not verified. |
| [PR #23 Sonar](https://github.com/ramanrohani/rooz-app/actions/runs/47670455042) | Job success; actual scanner skipped. Log explicitly states SONAR_TOKEN not configured. |

Coverage, Sonar ratings, duplication, vulnerability inventory, SLOs and live deployment are not measured here.

## Findings register

Severity indicates engineering risk; confirmed facts are separated from unverified consequences. No newly confirmed P0 application vulnerability; audit coverage remains incomplete.

| ID / severity | Evidence and affected path | Risk / root cause | Remediation and verification |
|---|---|---|---|
| CI-01 P1 | PR #23 `.github/workflows/sonarcloud.yml` and Sonar job above | Green status despite missing scanner; no confirmed enforcing quality gate | Fail closed for trusted mandatory analysis, explicitly distinguish fork policy; provision token/project configuration and demonstrate actual scan and gate pass. |
| CD-01 P1 | PR #23 `.github/workflows/deploy-cloudflare.yml` | Proposed privileged deployment path insufficiently constrains trusted ref and verification provenance; automatic deployment conflicts with prior manual-only policy. No exploitation tested. | Preserve explicit manual staging authorization, exact trusted SHA and push verification, least privilege and environment protection; demonstrate rejected untrusted/stale/missing-check cases. |
| CD-03 P2 | PR #23 deploy health step vs `lib/staging-health.ts` | Proposed smoke expects ok=true while actual API returns status=ok and environment=staging; a healthy deployment would fail the smoke check | PR #25 corrects contract; synthetic test verifies accepted and denied responses, live smoke remains unverified. |
| CD-02 P1 | Previous deployment run; default `.github/workflows/deploy-cloudflare.yml` | Deploy failure; no completed smoke check; exact underlying provider error not established in this audit | Owner validates account/bindings/credentials without disclosing secrets; use approved staging-only config and manual staging smoke. |
| GOV-01 P1 | GitHub repo metadata/branch list | Default branch is long-lived feature branch; deployment dependencies unknown | Inventory GitHub and Cloudflare triggers, review migration to main with owner, protect new trunk, retain old ref until validated. |
| GOV-02 P1 | All returned branch objects protected=false | Direct-push protection not established; rulesets may be separate | Owner verifies effective rules, configures reviews, checks, linear history and no force pushes/deletion; test with harmless PR. |
| DB-01 P2 | `db/schema.ts`, `drizzle.config.ts`, `drizzle/`, `staging-migrations/`, staging Wrangler config | Legacy Drizzle schema and multi-user D1 SQL lifecycle are distinct; schema drift risk if treated as interchangeable | Document authority per runtime; test clean initialization and upgrade using synthetic data, foreign_key_check, invariants, recovery rehearsal. |
| QA-01 P2 | package scripts, sonar-project.properties, CI logs | No verified coverage report or enforceable thresholds; success does not imply 80%/95% | Measure per-module and new-code coverage with existing runner first, then establish thresholds without deleting tests. |
| QA-02 P2 | `scripts/lint.mjs`, `eslint-baseline.json` | Count-based legacy allowances can mask replacement errors of same rule/file; strict lint not established | Freeze baseline, reduce debt incrementally, detect regression at finer granularity; run lint and lint:strict and document counts. |
| CI-02 P2 | Default CI/deploy/Sonar YAML | Mutable action references and duplicated checks; no actionlint verification established | Coordinate #23 rather than duplicate; verify upstream action SHAs, reusable checks, actionlint and fail-closed gate. |
| OPS-01 P2 | `STAGING-README.md`, `deployment/check-staging.mjs`, `deployment/deploy-staging.mjs`, Wrangler config | Static staging restrictions exist; remote deployment mechanisms, recovery and actual isolation not verified | Owner inventory Git integration and dashboard settings, separate credentials/DB, verify actual restore capability and run synthetic recovery exercise. |
| DOC-01 P2 | Complete tracked tree | Root AGENTS.md and requested engineering governance documents absent at baseline | Add reviewable documentation, ownership, manual configuration checklist and decision records. |

## Audit completion gates

Read all relevant source in a network-enabled checkout, review open PR diffs/commit relationships and workflow logs beyond the sampled runs; inspect lockfile/advisories and secret scan safely; trace every route and data ownership/revocation invariant; evaluate migration upgrade, concurrency and notification behavior on synthetic data. Review existing security fixes rather than assuming regressions. Confirm actual staging/production configuration with authorized owner. Record evidence, risk, root cause and verification for every additional finding. Keep sensitive security details out of public reports.
