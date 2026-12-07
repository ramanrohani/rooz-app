# Rooz Engineering Implementation Plan (evidence-based)

Date: 2026-12-07  
Baseline: default branch `feature/multiuser-staging` @ `87fd767` (green Verify Rooz + SonarCloud on push; manual staging deploy succeeded on `3f400e4`).

## Objective
Stabilize and harden Rooz delivery with small, reversible, evidence-backed changes: CI/CD reliability, security scanning clarity, governance/docs, and safe release/migration operations.

## Current state (verified)
- Stack: Node/npm, TypeScript, Next/Vinext, Cloudflare Worker + D1 (`deployment/wrangler.staging.json`), Drizzle + SQL migrations (`drizzle/`, `staging-migrations/`), Playwright/Node tests.
- CI: `ci.yml` (verify + CodeQL analyze job), `sonarcloud.yml`, `deploy-cloudflare.yml` (manual, staging env). Actions are tag-pinned (not SHA-pinned) on default.
- Governance: no branch protection/ruleset (API 404/empty), no AGENTS/CODEOWNERS/templates on default.
- Quality: typecheck/test/build pass locally; lint passes with baseline allowance (179 existing errors, 39 warnings).
- Blockers: PR #23 conflicting; CodeQL mode choice needs admin confirmation; some external secrets/settings are admin-managed.

## Target state
- Deterministic, least-privilege CI with pinned actions, no unjustified duplication, and clear required checks.
- Single authoritative code-scanning mode (Default Setup OR advanced workflow) documented.
- Protected default branch with PR + required checks.
- Security/privacy/testing/ops docs reflect actual system and constraints.
- Release/deploy/rollback paths are documented, reversible, and require explicit human authorization.

## Prioritized roadmap

| Priority | Task | Status | Depends on | Acceptance criteria | Verification | Rollback |
|---|---|---|---|---|---|---|
| P0 | Reconcile PR #23 on top of `87fd767` | in progress | none | PR mergeable; no regression vs PR #33 fixes | PR checks green | close/revert PR |
| P0 | Pin workflow actions to verified SHAs | planned in this branch | PR #23 reconcile | No mutable action tags in workflows | workflow diff + actionlint | revert workflow commit |
| P0 | Choose one CodeQL mode | blocked (admin) | repo admin | one mode active; no duplicate/conflict | code scanning config + runs | restore prior mode |
| P0 | Confirm staging deploy secrets/vars | externally observed OK (manual run) | admin | preflight/publish runs documented | Actions run URL | rotate/revoke secret |
| P1 | Add dependency-review workflow | planned | none | PR gets dependency review check | Actions run on PR | revert file |
| P1 | Add actionlint workflow | planned | none | workflow syntax validated in CI | Actions run on PR | revert file |
| P1 | Add DB migration smoke check | planned | existing migration scripts | disposable DB applies migrations | CI job green | revert file |
| P1 | Add AGENTS + governance templates | planned | none | files present, match repo reality | file review | revert commit |
| P1 | Branch ruleset/protection | blocked (admin) | checks identified | PR+required checks+no force push/delete | API/UI evidence | admin revert |
| P2 | Security/privacy/testing/runbook docs | planned | audit evidence | docs exist, evidence-based, no secrets | doc review | revert docs |
| P2 | Coverage baseline + ratchet | partially planned | test harness | coverage command/result recorded; gate plan | `npm run test:coverage` | remove gate/report only |
| P2 | Lint baseline burn-down | ongoing | none | baseline decreases on touched areas | lint baseline diff | revert refactor |

## Verification commands
```sh
npm run typecheck
npm run lint
npm test
npm run build
# when relevant:
npm run test:browser
npm run test:browser:webkit
npm run test:coverage
```

## Risks
- Enabling new required checks before branch protection/check names are stable can block merges.
- CodeQL mode mismatch can cause duplicate/confusing results.
- Migration/deploy changes carry data risk; require staging verification and no production action without approval.

## Definition of done
- Acceptance criteria met with evidence (command output/run URL).
- No secrets/PII added.
- Docs updated for behavior/ops changes.
- Rollback path documented.
- Remaining blockers explicitly labeled.
