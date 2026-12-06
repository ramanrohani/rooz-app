# Rooz Engineering Implementation Plan

## Objective
Stabilize CI/CD, security scanning, and release safety first; then harden governance, security/privacy controls, tests, and operations with small reversible PRs.

## Baseline (verified 2026-12-06)
- Default branch: `feature/multiuser-staging` (no `main` protection baseline observed via API).
- Open PR: #23 `ci/hordekiller-workflow-hardening` (CI workflow hardening + CodeQL workflow + governance docs). Checks on latest head: Verify/CodeQL/Workers build green; SonarCloud GitHub app check failing due external project binding.
- Failed default-branch runs (SHA `88b2ca0`): Deploy missing `CLOUDFLARE_API_TOKEN` (#47648070447); Sonar unauthorized/org-not-found (#47648070403); CodeQL analyze failed in mixed setup (#47648070384).
- Quality baseline: lint gate allows 179 pre-existing errors (`eslint-baseline.json`) and reports 38 warnings; no coverage gate; 8 code-scanning alerts (API).

## Prioritized roadmap

| Priority | Work | Status | Acceptance | Rollback |
|---|---|---|---|---|
| P0 | Merge PR #23 (workflow hardening, flake fix, governance docs) | Implemented, awaiting merge | Verify/CodeQL green on PR; deploy only via verified path | Revert PR |
| P0 | Set Cloudflare staging token (`staging` env `CLOUDFLARE_API_TOKEN`) | Blocked (admin/secret) | Manual deploy dry-run+deploy succeeds; `/health` smoke passes | Rotate/revoke token |
| P0 | Bind SonarCloud project + set `SONAR_TOKEN`/vars; pick one Sonar mode | Blocked (external/admin) | Sonar check green or explicitly skipped by policy | Disable Sonar check / revert workflow |
| P0 | Pick one Code Scanning mode (Default Setup OR `.github/workflows/codeql.yml`) | Blocked (admin) | One CodeQL configuration, green on PR/default branch | Restore previous mode |
| P1 | Branch ruleset/protection + required checks | Blocked (admin) | PR required, required checks enforced, no force-push/delete | Adjust ruleset |
| P1 | Add dependency-review + actionlint + DB migration smoke workflows | Planned | New checks pass and report status on PRs | Revert workflow files |
| P1 | Burn down lint baseline / add tests for touched code | Planned (incremental) | Baseline shrinks; no new lint errors; tests added | Revert specific refactor |
| P1 | Threat model, privacy model, security regression tests | Planned | Docs + tests cover authZ/isolation/webhooks | Revert tests/docs |
| P2 | Release/deploy/rollback/incident/DR runbooks + observability | Planned | Docs match actual infra; smoke/health checks verified | N/A |

## Verification commands
```sh
npm run typecheck
npm run lint
npm test
npm run build
```

## Risks
- Enabling stricter gates before baseline cleanup will block delivery (mitigate with Clean-as-You-Code).
- External config (Sonar/Cloudflare/GitHub settings) can block “green” status despite code fixes.
- DB/auth changes risk regressions; require targeted tests and staging verification.

## Definition of Done
- Evidence-backed change, small diff, tests/checks pass, docs updated, no secrets/PII, rollback noted.
