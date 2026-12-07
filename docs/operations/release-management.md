# Release Management

## Policy (current, evidence-based)
- Trunk/default branch: `feature/multiuser-staging` (approved default). Short-lived PR branches only.
- Versioning: SemVer fields exist in `package.json` (`0.1.0`) but release tagging automation is not configured. Use Conventional Commits and bump version when a release is approved.
- Changelog: no automated changelog tool configured; record release notes in PR/issue and GitHub release notes when approved.

## Release flow
1. Issue/PR with acceptance criteria and risk.
2. CI green (Verify Rooz, required security scans, Sonar as configured).
3. Review/approval.
4. Merge to `feature/multiuser-staging`.
5. Staging deploy via manual `Deploy Cloudflare Worker` workflow (`publish=false` preflight, then `publish=true` with approval).
6. Smoke + `/health` revision verification.
7. Production release only with explicit human approval and separate authorized path.

## Artifact/traceability
- Build artifact is packaged in deploy workflow (`rooz-dist-${sha}`) and only deployed by same workflow after gates.
- Deploy verifies `/health` returns expected `environment` and `revision` SHA.

## Blockers / manual
- No production release workflow/environment configured in repo.
- No release-please/semantic-release automation enabled (evaluate before adding).
- Branch protection/ruleset and required checks must be configured by admin.
