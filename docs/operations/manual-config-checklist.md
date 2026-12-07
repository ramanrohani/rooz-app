# Manual Configuration Checklist (admin/owner)

These items require GitHub/Cloudflare/Google/Telegram admin access and cannot be completed safely from code changes alone.

## Verification status (checked 2026-12-07, read-only)

Evidence collected via authenticated `gh` API without exposing credential values.

| Item | Status | Evidence |
|---|---|---|
| Staging Cloudflare credentials | Verified present | Env `staging` secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_D1_READ_TOKEN`; var `CLOUDFLARE_ACCOUNT_ID` |
| Staging environment branch policy | Verified | Env `staging` allows only `feature/multiuser-staging` |
| SonarCloud binding | Verified present | Repo secret `SONAR_TOKEN`; vars `SONAR_ORGANIZATION`, `SONAR_PROJECT_KEY` |
| CodeQL mode | Advanced confirmed; Default Setup unverified | Job `Code quality and security analysis` in `ci.yml` passed on `87fd767`; no `codeql.yml` on default; default-setup API 403 (needs `admin:repo_hook`) |
| Branch protection | Protection exists; details inaccessible | Branch reports `protected: true`; rulesets `[]`; protection-details API 404 due to token permission, not absence |
| Staging deploy run `47718650507` | Read-only preflight confirmed | Run log shows `ROOZ_PUBLISH_STAGING: false` (no publish) |
| 5 High Sonar findings export | Blocked | Anonymous Sonar API returns "Project doesn't exist" (private project); authorized export/token required |
| Deletion-ledger backup/restore | Unverified | No independent evidence available externally |

## GitHub (admin)
- [ ] Confirm default-setup CodeQL is disabled, or explicitly choose it and remove advanced analysis. Never run both.
- [ ] Confirm required status checks on protected `feature/multiuser-staging`: Verify Rooz, `Code quality and security analysis`, SonarCloud gate, actionlint, dependency-review, migration-smoke as intended.
- [ ] Confirm no force-push/deletion and PR/review rules are set on the protected branch.
- [ ] Confirm Actions secrets/env protections remain correct; rotation policy documented.
- [ ] Enable/confirm secret scanning & push protection settings at repo/org level.

## Cloudflare / staging
- [ ] Confirm Worker/D1 staging bindings and secrets match `deployment/wrangler.staging.json`.
- [ ] Confirm production deploy path is separate and approval-gated before any production change.
- [ ] Verify `/health` returns expected `environment` and deployed `revision` after an authorized publish.

## Data/privacy
- [ ] Provide independent encrypted deletion-ledger backup and restore-test evidence before enabling sensitive deletion flows.
- [ ] Approve any migration/data backfill/retention actions; run with a rollback plan.

## Release
- [ ] Decide release tagging/changelog automation (manual now).
- [ ] Configure CODEOWNERS reviewers/teams as real owners.

## Blocked / needs owner
- [ ] Authorized SonarCloud issue export (file path, rule ID, line, description) for the 5 High findings, or temporary read access; no credentials in the issue.
- [ ] Explicit confirmation of CodeQL Default Setup state (our token cannot read it).
- [ ] Deletion-ledger backup/restore evidence or a decision to keep the flow disabled.
