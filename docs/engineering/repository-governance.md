# Repository governance — proposed owner configuration

## Baseline and ownership

The inspected default is feature/multiuser-staging at 82eff3a; no main branch was returned. All returned branches reported protected=false; effective rulesets are not established. The connected integration has no admin permission. This proposal changes files only, not remote settings. CODEOWNERS initially names the verified repository owner @ramanrohani; confirm the responsible owner and independent reviewers before enforcement. Add additional confirmed security/database/CI reviewers when available; do not invent teams.

## Safe trunk migration

1. Owner inventories GitHub Actions branch filters, Cloudflare Git integration, dashboard/Worker/D1 mappings, deployment permissions and existing open PR targets. Identify the actual production SHA from authorized deployment records; do not infer it from the default branch.
2. Resolve CI hardening and genuine Sonar gate first. Identify exact check names and negative cases, including fork PRs, and verify that the intended candidate is compatible with staging.
3. With explicit approval, establish main from an agreed verified commit. Keep the current branch; update branch filters and deployment guards in a reviewed change. Do not trigger deployment as part of the migration.
4. Configure and verify rulesets/environment protections, adjust default branch and retarget active PRs only after review. Validate CI on a harmless PR.
5. Confirm Cloudflare configuration and staging verification before changing any production mapping. Retire the old branch only after dependency audit and separate approval.

Rollback: retain the original branch and known-good settings until the new trunk is verified; owner restores branch/default/trigger settings if needed. No force pushes, data migrations or deployment implicit in branch migration.

## Ruleset proposal

- Scope: main (and current shared default during transition). Require PR, independent review where practical, CODEOWNERS approval for sensitive files, dismissal of stale approvals, resolved conversations, verified required checks and linear history; block force pushes and deletion.
- Restrict direct pushes and bypass roles to explicitly authorized emergency governance; record and review exceptions.
- Require actual CI/check names only after provisioning genuine checks. Fork PRs must never receive secrets; require trusted push scan before release. Do not require a check that is absent or misreport skipped scans as success.
- Prefer squash/rebase merge as compatible with linear history; conventional commit guidance; release notes reviewed before tags.
- Staging and production environments need distinct restricted credentials and approved branch rules. Require explicit human authorization for production. Do not assume GitHub plan supports every control: document actual capabilities and compensating process.

## Engineering board

Proposed board Rooz Engineering, workflow Backlog → Ready → In Progress → Review → QA / Staging → Done. Owner creates/configures only after confirming permissions. Each task records objective, scope, priority, risk, dependencies, acceptance criteria, test plan, DoD and rollback. Reuse existing issues #16–21 for workflow hardening. Review existing labels before introducing priority:P0/P1/P2/P3, security, privacy, architecture, database, frontend, backend, infrastructure, ci-cd, testing, documentation, technical-debt, regression, performance. No duplicate issues created by this batch.
