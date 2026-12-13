# Cross-Agent Handoff — Roozama Unified Production Migration

**Updated:** 2026-12-13  
**Current Agent:** Google Antigravity  
**Target Handoff Agent:** OpenAI Codex (Astra 6.3) or next session  
**Branch:** `feat/unified-production-migration`  
**Worktree:** `c:\Users\raman\rooz-app-production-migration`  
**Base Commit:** `b39841d` (`origin/feature/multiuser-staging`, PR #51 `codex/offline-first`)

---

## 1. Original Objectives & Strict Authorization Boundary
- **Goal:** Prepare Roozama for public launch on `roozama.ir` by safely merging legitimate user data from **both** Legacy Production (`raman.life` / D1 `rooz`) and Current Staging (`therealraman.shop` / D1 `rooz-staging`) into a single independent Production D1 database on the latest verified schema (`0001`–`0021`), with deterministic migration tooling, isolated rehearsal, and complete cutover/rollback runbook.
- **Strictly Forbidden Without Explicit Owner Authorization:**
  - Never modify live `rooz` (`raman.life`) or `rooz-staging` (`therealraman.shop`).
  - Never execute the real Production merge, apply remote Production migrations, change DNS, connect/redirect domains, deploy to Production, disable security/deletion protections, enable ads/bulk notifications, or merge branches.
  - Never include secrets, credentials, raw DB exports, or PII (emails, names, event titles, notes, health/cycle data) in Git commits or handoff docs.

## 2. Milestone Progress
- **Completed:**
  - Phase 0: Created isolated worktree `c:\Users\raman\rooz-app-production-migration` on `feat/unified-production-migration` from `b39841d`. Checked all sibling worktrees (including `feat/google-oauth-public-launch-readiness` at `c598c24` and `origin/feature/seo-launch-readiness` at `8758a02`).
  - Phase 1: Verified Cloudflare account `ab5fe0581d2bc199e6550ddaaef27565` and all 7 D1 databases via read-only `wrangler d1 list`.
  - Phase 2: Completed read-only schema + aggregate count inventory (`changed_db: false`, zero PII) for `rooz`, `rooz-staging`, `rooz-staging-deletion-ledger`, and `rooz-staging-deletion-checkpoint`. Documented complete source-to-target mapping in `PRODUCTION-MIGRATION.md`.
- **In Progress:**
  - Phases 3–10: Designing and implementing deterministic migration tooling (`scripts/production-migration/`) and rehearsal test suite (`tests/production-migration.test.mjs`).
- **Remaining:**
  - Phase 11 & 17: Run rehearsal, unit/integration tests, typecheck, lint, build verification.
  - Phases 12–16: Complete Cloudflare config, Google OAuth reconciliation, final cutover runbook, post-migration isolation, and rollback/DR documentation in `PRODUCTION-MIGRATION.md`.

## 3. Modified Files
- `PRODUCTION-MIGRATION.md` — Persistent phase-by-phase checkpoint, infrastructure/schema inventory, mapping, and launch runbook.
- `HANDOFF.md` — This cross-agent recovery document.

## 4. Key Architecture Decisions & Known Blockers
1. **No Auto-Merge by Display Name:** Legacy `rooz` uses `internal:raman` / `internal:baran` (`raman@users.raman.life`, `baran@users.raman.life`). Reconciliation requires an explicit owner-supplied `identity-map.json` keyed by verified identity; unmapped/ambiguous accounts halt in the owner-review report.
2. **Deletion Tombstones Mandatory:** `rooz-staging` has 9 `mu_account_deletions` rows and 19 checkpoints in both independent ledger DBs. Migration must exclude deleted accounts/tombstones and preserve tombstone records so deleted accounts can never resurrect.
3. **Production Runtime Blocker:** `worker/index.ts` (lines 44, 91, 192, 200) hard-requires `APP_ENV === 'staging'` for multiuser mode; a separate owner-authorized Production Enablement PR is needed before `roozama.ir` can run with `APP_ENV=production`.
4. **Related Branches (Do Not Overlap):**
   - `feat/google-oauth-public-launch-readiness` (`c598c24`) — OAuth verification package + bilingual legal/privacy updates.
   - `origin/feature/seo-launch-readiness` (`8758a02`) — Codex SEO launch readiness (`lib/seo.ts`, `robots.txt`, `sitemap.xml`).

## 5. Exact Resume Commands
```powershell
Set-Location 'c:\Users\raman\rooz-app-production-migration'
git status -sb
git log --oneline -n 5
# Review PRODUCTION-MIGRATION.md and continue from the current "In Progress" phase.
```
