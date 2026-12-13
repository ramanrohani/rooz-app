# Cross-Agent Handoff — Roozama Unified Production Migration

**Updated:** 2026-12-13  
**Last Agent:** Google Antigravity  
**Target Handoff Agent:** OpenAI Codex (Astra 6.3) or owner operator  
**Branch:** `feat/unified-production-migration`  
**Worktree:** `c:\Users\raman\rooz-app-production-migration`  
**Base Commit:** `b39841d` (`origin/feature/multiuser-staging`, PR #51 `codex/offline-first`)

---

## 1. Objectives & Strict Authorization Boundary
- **Objective:** Merge legitimate user data from both Legacy Production (`raman.life` / D1 `rooz`) and Current Staging (`therealraman.shop` / D1 `rooz-staging`) into a clean, independent Production database for `roozama.ir`, preserving privacy, Couple Mode, Cycle Tracker isolation, offline compatibility, and account-deletion protections.
- **Strictly Forbidden Without Explicit Owner Authorization:** Do not modify live `rooz` or `rooz-staging`, execute the actual Production merge, apply remote Production migrations, change DNS, redirect domains, deploy to Production, disable security/deletion protections, enable ads/bulk notifications, merge branches, or commit secrets/PII.

## 2. Completed Phases (All Authorized Preparation Complete)
- **Phases 0–2:** Isolated worktree created; verified Cloudflare account `ab5fe0581d2bc199e6550ddaaef27565` and read-only schema + aggregate counts (`changed_db: false`, zero PII) for `rooz`, `rooz-staging` (all 21 migrations applied), `rooz-staging-deletion-ledger`, and `rooz-staging-deletion-checkpoint`.
- **Phases 3–10:** Implemented deterministic, idempotent, zero-dependency migration CLI in `scripts/production-migration/migrate.mjs` (read-only sources, dry-run default, `--apply` atomic transaction, `d1_migrations` tracking, explicit `identityMap` without name auto-merge, non-title-based dedupe, conflict logging, synthetic/ambiguous classification, Couple revocation preservation, scrubbed deletion tombstones, zero-PII JSON reports, SHA-256 drift guard).
- **Phases 11 & 17:** Implemented and passed full isolated rehearsal & verification suite in `tests/production-migration.test.mjs` (**7/7 tests passed**, `tsc --noEmit` 0 errors, `eslint` 0 errors / 0 warnings).
- **Phases 12–16:** Documented complete Cloudflare architecture, Google OAuth/SEO branch reconciliation, pre-launch WAF registration gate, offline transition plan, 16-step cutover runbook, post-migration isolation, and rollback/DR procedures in `PRODUCTION-MIGRATION.md`.

## 3. Files in This Branch
- `PRODUCTION-MIGRATION.md` — Master checkpoint, inventory, mapping, cutover, isolation, and rollback runbook.
- `HANDOFF.md` — Cross-agent recovery handoff.
- `scripts/production-migration/migrate.mjs` — Deterministic, idempotent unified migration CLI & library.
- `tests/production-migration.test.mjs` — Isolated rehearsal & verification suite (idempotency, privacy, anti-resurrection, conflicts, FK/integrity checks).

## 4. Related Branches to Coordinate (Do Not Overwrite)
- `feat/google-oauth-public-launch-readiness` (`c598c24`) — Google OAuth verification package (`docs/google-oauth-verification.md`) + updated bilingual legal/privacy pages (`lib/public-pages.ts`).
- `origin/feature/seo-launch-readiness` (`8758a02`, Codex) — `lib/seo.ts`, `robots.txt`, `sitemap.xml`, JSON-LD. Overlaps with OAuth branch only on `lib/public-pages.ts` and `tests/public-pages.test.mjs`.

## 5. Remaining Owner-Authorized Blockers & Exact Next Steps
1. **Production Enablement PR (Genuine Code Blocker):** `worker/index.ts` (lines 44, 91, 192, 200) hard-blocks `APP_ENV=production` in multiuser mode, and `lib/multiuser-auth.ts` line 4 hardcodes `__Host-rooz_staging`. Authorize a small PR to support `APP_ENV=production` in multiuser mode + add `deployment/wrangler.production.json` (keeping legacy `raman.life` untouched).
2. **Owner Review & PR Merges:** Review/merge `feat/google-oauth-public-launch-readiness`, rebase/merge `feature/seo-launch-readiness`, merge `feat/unified-production-migration`, and merge the Production Enablement PR.
3. **Owner Inputs Required Before Real Cutover:**
   - Supply local (never committed) `owner-migration-config.json` with explicit `identityMap` for legacy `internal:raman` and `internal:baran` plus `preserveEmails`/`excludeEmails` for Staging accounts.
   - Approve legal wording (remove draft notices in `/privacy` and `/terms`) and active `SUPPORT_EMAIL`.
   - Provision `roozama-production` Worker, 3 Production D1 DBs, DNS/Search Console/Resend records, and Production Google OAuth Web Client.

## 6. Exact Verification Commands to Resume
```powershell
Set-Location 'c:\Users\raman\rooz-app-production-migration'
git status -sb
node --test tests/production-migration.test.mjs tests/public-pages.test.mjs tests/welcome-page.test.mjs
```
