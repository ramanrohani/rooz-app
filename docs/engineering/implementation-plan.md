# Rooz engineering implementation plan

Baseline and evidence: [repository audit](repository-audit.md). Status: initial roadmap; no production authorization. Each batch is independently reviewed; do not merge or deploy agent-authored changes without approval.

| Batch / priority | Current → target; dependencies and risks | Acceptance / verification | Rollback |
|---|---|---|---|
| 1 stabilization P1 | Existing #23 is green but Sonar skipped and deploy provenance insufficient. Coordinate with #16–21; retain manual-only staging. | Actual scan and quality gate; only trusted current staging SHA with passing exact-SHA checks; no privileged fork execution; actionlint; negative deployment-gate tests. | Revert workflow-only commit; keep deployment disabled if gate uncertain. |
| 2 governance P1 | Feature default → protected main after owner inventories all deployment triggers. | Owner approves branch migration, verifies required status names, rulesets, review roles, CODEOWNERS and no direct pushes. Document template/commit/release conventions. | Preserve old branch and existing triggers until migration proven; restore settings via owner. |
| 3 security/privacy P1 | Existing controls → verified account, partner, cycle and integration boundaries. | Threat model, privacy matrix, synthetic multi-account allowed/denied read/write and disconnect/reconnect tests; no real outbound messages, no secret logs; review historical security report. | Revert isolated changes; never restore personal data implicitly. |
| 4 database P1/P2 | Legacy Drizzle vs multi-user SQL → documented authority and CI clean/upgrade paths. | Synthetic DB initialize all migrations; test upgrade from prior versions, foreign_key_check, integrity_check, ownership invariants; authorized recovery rehearsal. | Worker revert is not DB rollback; forward-compatible correction or separately approved restore. |
| 5 quality P2 | Existing node:test + Playwright → measured coverage and enforceable gates. | npm ci; npm run typecheck; npm run lint; npm test; npm run build; npm run test:browser; npm run test:browser:webkit; actionlint; verify coverage and scanner outputs. Use new-code >=80%, critical >=95%, duplication <=3% as targets, not claims. | Revert tooling change, not legitimate tests or thresholds to conceal failures. |
| 6 release/environments P1 | Manual staging and unknown production config → isolated environment bindings and one authoritative deploy path. | Staging-only deployment after approval; validate config via node deployment/check-staging.mjs; smoke /health and public routes; immutable artifact where supported, SHA traceability. Production requires separate explicit approval. | Document Worker version rollback and schema compatibility; no deployment from unverified ref. |
| 7 reliability P2 | Existing health/notification mechanisms → privacy-safe telemetry and rehearsed recovery. | Correlation IDs, sanitized error counters, availability and latency baseline, synthetic alert test, incident/recovery runbooks. Proposed SLO 99.9% availability, p95 <=500ms, errors <0.5%, Worker rollback <=5min; measure before enforcing. | Revert instrumentation, retain privacy safeguards. |
| 8 final evidence P1 | Partial audit → release decision based on actual evidence. | All applicable checks executed on candidate SHA, no unresolved new critical/high findings, review migration and recovery readiness, owner authorizes release. | No release while blocked; maintain known-good version. |

## Definition of done

Acceptance criteria met; relevant tests, strict typecheck and baseline lint/build pass; negative security and privacy cases reviewed; changes scoped and diff reviewed; migration compatibility and rollback considered; documentation and evidence updated; independent review requested. A failed or unexecuted mandatory check is blocked/incomplete, not a pass.

## Manual configuration checklist (owner)

- Confirm canonical production and staging Worker, D1, routes, Git integration and manual deployment paths; do not share credentials or real user records.
- Choose CodeQL Default Setup or advanced workflow, not conflicting modes; verify actual alert inventory.
- Configure Sonar organization/project and token via protected settings; enforce genuine quality gate, including explicit safe fork policy.
- Confirm GitHub rulesets, staging environment reviewers, production authorization, least-privilege tokens and deployment concurrency.
- Verify Cloudflare D1 recovery capabilities and retention for each environment and rehearse recovery with synthetic data.
- Assign real owners and reviewers; create Rooz Engineering board only after permission confirmation; reuse open issues #16–21.

Board proposal: Backlog → Ready → In Progress → Review → QA / Staging → Done. Issue template includes objective, scope, priority, risk, dependencies, acceptance criteria, test plan, DoD and rollback. Use priority:P0–P3 and domain labels after checking existing labels; avoid duplicate issues.
