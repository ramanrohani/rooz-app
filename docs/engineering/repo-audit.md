# Repository Audit (evidence-based)

Date: 2026-12-06  
Scope: `ramanrohani/rooz-app` @ `88b2ca025811808c938e1c75b4ec0a6ab6cebd97` (default branch `feature/multiuser-staging`) + PR branch `ci/hordekiller-workflow-hardening` (PR #23).

## Verified baseline
- Stack: Next/Vinext app + Cloudflare Worker (`worker/index.ts`), D1 binding `DB`, staging config `deployment/wrangler.staging.json`.
- CI commands (`package.json`): `typecheck` (`tsc --noEmit`), `lint` (`node scripts/lint.mjs`, baseline-gated), `test` (`node --test`), `build` (`vinext build`), browser tests present.
- Workflows (pre-fix): `ci.yml`, `sonarcloud.yml`, `deploy-cloudflare.yml`; Dependabot active.

## Findings (P0-P3)

### P0 - Broken CI/CD signal and unsafe deploy path
- Evidence: Deploy run https://github.com/ramanrohani/rooz-app/actions/runs/47648070447 failed at `wrangler deploy` with missing `CLOUDFLARE_API_TOKEN` (env non-interactive). Build/typecheck/lint/test passed before deploy.
- Evidence: Deploy workflow triggered on `push` to `feature/multiuser-staging` with no Verify/Sonar/CodeQL gate; concurrency/deploy not tied to verified SHA.
- Risk: Unverified or broken changes can be deployed; failed deploys block confidence.
- Remediation: Gate deploy on successful Verify (`workflow_run`) or manual dispatch; deploy verified SHA; add dry-run + `/health` smoke check; require `staging` env token. (Implemented in PR #23)

### P1 - CodeQL configuration conflict / failing security scan
- Evidence: Verify run https://github.com/ramanrohani/rooz-app/actions/runs/47648070384 — `verify` job passed; CodeQL analyze step failed after init. CodeQL was embedded in CI (advanced setup).
- Risk: Security scanning signal red/ambiguous; possible Default Setup vs advanced workflow conflict.
- Remediation: Dedicated CodeQL workflow (pinned, least privilege) and disable Default Setup if advanced is selected. (Workflow implemented/running green: https://github.com/ramanrohani/rooz-app/actions/runs/47670368987; repo setting requires admin confirmation.)

### P1 - SonarCloud scan misconfigured
- Evidence: Sonar run https://github.com/ramanrohani/rooz-app/actions/runs/47648070403 failed: "Not authorized or organization not found" / missing token warning; action unpinned (`@v6`).
- Evidence: SonarCloud project API reports "Project doesn't exist" for `ramanrohani_rooz-app`; PR SonarCloud app check fails.
- Risk: No reliable quality gate/coverage signal.
- Remediation: Pin action, explicit org/project key vars, token guard. External: bind SonarCloud project, set `SONAR_TOKEN` (+ vars), choose Automatic vs CI analysis. (Workflow hardened in PR #23; external config blocked.)

### P1 - Duplicated workflow logic / drift
- Evidence: Same install/typecheck/lint/test/build repeated in CI, Sonar, deploy workflows.
- Risk: Maintenance drift, inconsistent behavior, wasted minutes.
- Remediation: Reusable verify workflow as single source of truth. (Implemented in PR #23)

### P2 - Quality debt masked by lint baseline
- Evidence: `npm run lint` passes with `0 new errors; 179 existing errors allowed by PR #2 baseline; 38 warnings` (local run on branch). Baseline file: `eslint-baseline.json`.
- Risk: Existing defects remain invisible; regression-only gate.
- Remediation: Burn down baseline file-by-file, fix warnings, enforce stricter rules incrementally with tests.

### P2 - Supply-chain/action hardening gaps
- Evidence (pre-fix): floating major tags (`@v4/@v3/@v6`), broad permissions (`security-events: write` at workflow scope in CI).
- Remediation: Pin actions to commit SHAs, least-privilege permissions, explicit timeouts/concurrency. (Implemented in PR #23)

### P2 - Test flake (time-dependent)
- Evidence: `tests/goals.test.mjs` failed in CI (`completed 105 !== 120`) due to real-time suggestion duration; passed locally when rerun. 
- Remediation: Made assertion time-independent (`60 + accepted.minutes`). (Fixed in PR #23)

### P3 - Deployment/config documentation drift
- Evidence: README stated deploy after successful push to `main`; actual deploy targeted `feature/multiuser-staging`. Wrangler config contains nonstandard `secrets.required` metadata (informational only).
- Remediation: Added `docs/ci-cd-workflows.md`; align README/deploy contract in follow-up.

## Blockers requiring human/admin action
- Set `CLOUDFLARE_API_TOKEN` in GitHub `staging` environment (Worker+D1 deploy permissions).
- Bind SonarCloud project and set `SONAR_TOKEN` (+ `SONAR_ORGANIZATION`/`SONAR_PROJECT_KEY` vars if needed); resolve Automatic vs CI analysis mode.
- Confirm Code Scanning mode (Default Setup off if using advanced `codeql.yml`).
- Configure branch protection/ruleset requiring `Verify Rooz / verify` (+ selected security checks).
