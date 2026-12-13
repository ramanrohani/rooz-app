# Roozama — Unified Database Migration & Production Launch Runbook

**Last Updated:** 2026-12-13  
**Branch:** `feat/unified-production-migration`  
**Worktree:** `c:\Users\raman\rooz-app-production-migration`  
**Base Revision:** `origin/feature/multiuser-staging` (`b39841d`, PR #51 `codex/offline-first`)  
**Target Production:** `https://roozama.ir` (dedicated Cloudflare Worker `roozama-production` + 3 independent Production D1 databases)  
**Source Environments (READ-ONLY — NEVER MODIFIED):**
- Legacy Production: `raman.life` — D1 `rooz` (`008488d3-b103-42d9-8721-ef59599b1586`)
- Current Staging: `therealraman.shop` — D1 `rooz-staging` (`025e94e3-8371-4dd3-8d61-b5f32070f355`)

---

## Phase Status Tracker

| Phase | Scope | Status |
| --- | --- | --- |
| Phase 0 | Preparation, isolated worktree, Codex coordination & checkpoints | **Done** |
| Phase 1 | Complete infrastructure inventory (read-only) | **Done** |
| Phase 2 | Database inventory & source-to-target schema mapping (zero PII) | **Done** |
| Phase 3 | User identity reconciliation rules & tooling | **Done** |
| Phase 4 | Intelligent data merge, conflict & synthetic data rules | **Done** |
| Phase 5 | Couple Mode & sensitive Cycle Tracker privacy preservation | **Done** |
| Phase 6 | Google Calendar, Telegram & notification continuity plan | **Done** |
| Phase 7 | Offline-first (PR #51) cross-domain transition plan | **Done** |
| Phase 8 | Account deletion tombstones & independent recovery ledger protection | **Done** |
| Phase 9–10 | Clean target schema & deterministic idempotent migration CLI (`scripts/production-migration/migrate.mjs`) | **Done** |
| Phase 11 & 17 | Isolated rehearsal, unit/integration tests, typecheck & lint | **Done** |
| Phase 12–16 | Production Cloudflare config, Google OAuth/SEO reconciliation, cutover & rollback runbook | **Done (Awaiting Owner Approval)** |

---

## Phase 1 & 2 — Verified Infrastructure & Database Inventory (Read-Only, Zero PII)

### Cloudflare Account `ab5fe0581d2bc199e6550ddaaef27565` — D1 Databases
| Database Name | UUID | Size (bytes) | Role |
| --- | --- | ---: | --- |
| `rooz` | `008488d3-b103-42d9-8721-ef59599b1586` | 184,320 | Legacy Production (`raman.life`, WEUR) |
| `rooz-staging` | `025e94e3-8371-4dd3-8d61-b5f32070f355` | 897,024 | Current Staging (`therealraman.shop`, EEUR) |
| `rooz-staging-deletion-ledger` | `535acfcb-8760-420b-9461-694961d5d39d` | 176,128 | Staging deletion ledger (WNAM — 37 objects, 19 checkpoints) |
| `rooz-staging-deletion-checkpoint` | `76a6e43e-be4f-4aed-944b-9221cad91c4e` | 114,688 | Staging checkpoint witness (WNAM — 18 objects, 19 checkpoints) |
| `rooz-staging-recovery-drill` + drill ledgers | `fb530b2a...`, `369b03be...`, `93bd433c...` | — | Disposable Staging recovery drill DBs |

### Verified Aggregate Source Counts (`changed_db: false`, 2026-12-13)
- **Legacy `rooz` (15 tables):** `members`: 2 (`internal:raman`, `internal:baran`), `events`: 31 (`event_colors`: 28), `tasks`: 0, `personal_tasks`: 0, `comments`: 0, `milestones`: 5, `user_moods`: 2, `telegram_accounts`: 2, `telegram_deliveries`: 100 (ephemeral — excluded). Auth uses PBKDF2 Worker secrets (`RAMAN_PASSWORD_HASH`, `BARAN_PASSWORD_HASH`, `SESSION_SECRET`).
- **Staging `rooz-staging` (all 21 migrations `0001`–`0021` applied):** `mu_users`: 13 (13 verified), `mu_spaces`: 22 solo / 1 active couple / 7 archived couple, `mu_members`: 15, `mu_invites`: 3, `mu_records`: 69 (`events`: 36, `milestones`: 4, `moods`: 5, `onboarding`: 6, `personal_tasks`: 6, `preferences`: 7, `tasks`: 3, `cycle_consent`: 1, `create_receipt`: 1), `mu_goals`: 4 (`mu_goal_sessions`: 6, `mu_goal_progress`: 8), `mu_period_cycles`: 7, `mu_cycle_days`: 0, `mu_cycle_settings`: 8, `mu_private_preferences`: 13, `mu_gcal_connections`: 1 (`mu_gcal_calendars`: 2, `mu_gcal_event_mappings`: 7), `mu_telegram`: 5, `mu_notice_preferences`: 0, `mu_notices`: 3, `mu_push_devices`: 0, `mu_feedback_reports`: 0, `mu_account_deletions`: 9, `ops_entitlements`: 0, `ops_campaigns`: 0, `ops_admins`: 1.
- **Unsupported / Legacy-Only Fields:** Legacy `events.proposed_date/start/end/proposal_by` are preserved inside `mu_records.body` JSON and logged in `unsupportedFieldMappings`. Legacy `members.slot` is logged in audit mappings. No `memories` or `images` tables exist in either source DB.

---

## Phases 3–5 — Reconciliation, Merge & Privacy Rules (Implemented in `migrate.mjs`)

1. **Identity Reconciliation:**
   - Emails normalized via `email.trim().toLowerCase()`.
   - **Never auto-merges by display name.** Legacy `internal:raman` / `internal:baran` (`@users.raman.life`) require an explicit owner-approved `identityMap` entry; unmapped accounts halt in `ambiguousIdentities`.
   - Merged accounts inherit verified Staging `scrypt` credentials; legacy-only accounts created with `mode: 'create_new'` receive an unusable `reset-required:...` sentinel hash requiring password reset on first sign-in.
2. **Intelligent Record Merge & Conflict Rules:**
   - Preserves valid records from **both** sources; preserves independent records even when titles and dates match.
   - Only deduplicates when `id`, `owner_id`, `kind`, and canonical content hash match.
   - Same logical ID with divergent content keeps strictly higher verified `revision` and records full conflict metadata in `conflicts` for owner review.
   - Cross-user ID collisions generate a deterministic UUIDv8 replacement ID so one user's record can never overwrite another user's record.
3. **Synthetic & Ambiguous Accounts:**
   - Confirmed synthetic domains (`@example.test`, `@example.com`, `@staging.test`, etc.) and prefixes (`synthetic`, `smoke`, `drill`, `fixture`, `e2e`) are excluded unless listed in `preserveEmails`/`preserveUserIds`.
   - Ambiguous test-like emails (`test*`, `*+test*`, `demo*`) are flagged in `ambiguousIdentities` — never silently discarded.
4. **Couple Mode & Sensitive Cycle Data:**
   - Active Staging couples and `cycle_consent` are preserved; inactive/revoked Staging couples (`active=0`) are **never** reactivated even if legacy `rooz` had those users paired.
   - Cycle Tracker tables (`mu_period_cycles`, `mu_cycle_days`, `mu_cycle_settings`, `mu_private_preferences`) remain strictly owner-scoped and redacted from all reports/logs.

---

## Phase 6 — Integrations & Notification Continuity

- **Google Calendar:** Do **not** copy `mu_gcal_connections` encrypted tokens, `mu_gcal_oauth_states`, `mu_gcal_outbox`, or `mu_gcal_watch_channels` across environments (different `GOOGLE_CLIENT_ID`, `GOOGLE_REDIRECT_URI`, and `GOOGLE_TOKEN_ENCRYPTION_KEY`). Affected users are recorded in `integrationMigration.googleCalendarReconnectRequired` so they reconnect cleanly on `https://roozama.ir`. Imported Roozama event copies (`external_source='google'`) remain intact in `mu_records`.
- **Telegram (including romantic mood & partner reminder messaging):** `roozama.ir` should use a dedicated Production Telegram bot (`TELEGRAM_BOT_TOKEN` + `TELEGRAM_WEBHOOK_SECRET`), separate from Staging (`therealraman.shop`) and Legacy (`raman.life`). Users relink in Settings (`integrationMigration.telegramRelinkRequired`). Historical `telegram_deliveries` and `mu_deliveries` are excluded so old reminders never replay. Multiuser romantic mood/partner Telegram handlers in `lib/multiuser-telegram.ts` remain intact.
- **Notifications, Push & Campaigns:** Preserve `mu_notice_preferences`; exclude historical `mu_notices`, `mu_notice_schedule`, `mu_push_devices`, `mu_push_jobs`, `ops_campaigns`. Keep `WEB_PUSH_ENABLED=false` and `CAMPAIGNS_ENABLED=false` until separately verified and approved.
- **Sessions & Admin:** Never migrate `mu_sessions`, `mu_tokens`, `mu_signup_codes`, `ops_sessions`, `ops_admins`, or MFA credentials. Provision fresh Production admin accounts via `deployment/admin-provision.mjs`.

---

## Phase 7 — Offline-First (PR #51) Migration Transition Plan

Because browser IndexedDB, Cache Storage, Service Workers, and `__Host-rooz_local` cookies are strictly **origin-scoped**, local browser data on `therealraman.shop` will **not** automatically transfer to `roozama.ir`:
1. **Pre-Cutover User Sync Window (24–48 hours before freeze):** Notify active Staging users to open `therealraman.shop` while online so foreground replay flushes any pending offline IndexedDB queue before the write freeze.
2. **Safe Export Option:** Users with unsynced offline items who cannot sync in time can export JSON from Settings or review pending items before cutover.
3. **Zero Cross-Domain Stale-Write Risk:**
   - `offline_key` records in `mu_records` are **excluded** by `migrate.mjs`; `roozama.ir` generates a fresh account offline key and fresh `__Host-rooz_local` cookie on first sign-in.
   - Existing `create_receipt` rows in `mu_records` are preserved so idempotent request IDs never recreate deleted records.
   - Any lingering browser tab on `therealraman.shop` cannot write to `roozama.ir` (strict same-origin + separate cookie + separate Worker/D1).

---

## Phase 8 — Account Deletion & Recovery Ledger Protection

- Staging currently has **9** `mu_account_deletions` rows and **19** checkpoints in `rooz-staging-deletion-ledger` and `rooz-staging-deletion-checkpoint`.
- `migrate.mjs` excludes every tombstoned user ID / deleted email from **both** sources and migrates scrubbed tombstone rows into Production `mu_account_deletions` (`access_token_enc=''`, `refresh_token_enc=''`, `channels='[]'`, `next_attempt=0`) so Production never attempts Staging provider calls while permanently blocking account resurrection.
- Provision **two dedicated Production deletion ledger D1 databases** (`roozama-production-deletion-ledger` and `roozama-production-deletion-checkpoint`), apply `deletion-ledger-migrations/0001_deletion_ledger.sql`, escrow `DELETION_LEDGER_ENCRYPTION_KEY` + `DELETION_LEDGER_DATA_KEYS` + initial manifest SHA-256 externally, and keep `ACCOUNT_DELETION_ENABLED=false` until an isolated Production restore drill passes (never reuse Staging's `ROOZ_DELETION_RECOVERY_APPROVED_SHA`).

---

## Phases 9–11 & 17 — Migration Tooling & Rehearsal Verification Results

**Tooling:** `scripts/production-migration/migrate.mjs` (zero-dependency Node `node:sqlite`, read-only source handles, dry-run default, `--apply` atomic transaction, `d1_migrations` tracking, SHA-256 source drift guard, redacted zero-PII JSON report).

```bash
# Dry-run reconciliation (writes nothing to target DB)
node scripts/production-migration/migrate.mjs \
  --legacy ./snapshots/rooz-legacy.sqlite \
  --staging ./snapshots/rooz-staging.sqlite \
  --config ./owner-migration-config.json \
  --report-dir ./migration-reports

# Apply to clean local target SQLite DB (only after reviewing dry-run report)
node scripts/production-migration/migrate.mjs \
  --legacy ./snapshots/rooz-legacy.sqlite \
  --staging ./snapshots/rooz-staging.sqlite \
  --target ./snapshots/roozama-production.sqlite \
  --config ./owner-migration-config.json \
  --report-dir ./migration-reports \
  --apply
```

**Automated Verification Results (`feat/unified-production-migration`):**
- `node --test tests/production-migration.test.mjs tests/public-pages.test.mjs tests/welcome-page.test.mjs`: **7/7 passed** (0 failed) — verified:
  - Refusal to auto-merge legacy accounts by display name without explicit `identityMap`.
  - Full dual-source merge (legacy events + colors + proposals + tasks + personal tasks + comments + milestones + moods + Staging events + goals + sessions + progress + cycles + settings + notice preferences).
  - Independent preservation of same-title/same-date events; exact logical deduplication; revision-ordered conflict logging; cross-user ID collision remapping.
  - Synthetic exclusion & ambiguous account flagging; revoked Couple Mode non-restoration; deleted-account anti-resurrection & scrubbed tombstones; zero PII in JSON reports; source checksum drift detection; **2× apply idempotency** with `foreignKeyErrors === 0` and `integrityCheck === 'ok'`.
- `npm run typecheck` (`tsc --noEmit`): **Passed** (0 errors).
- `eslint scripts/production-migration/migrate.mjs tests/production-migration.test.mjs`: **Passed** (0 errors, 0 warnings).

---

## Phases 12–13 — Production Cloudflare & Google OAuth Architecture (`roozama.ir`)

- **Worker:** Dedicated `roozama-production` (new `deployment/wrangler.production.json`, Cron `* * * * *`), completely isolated from `rooz-staging` and legacy `raman.life`.
- **D1 Bindings:** `DB` (`roozama-production`), `DELETION_LEDGER_DB` (`roozama-production-deletion-ledger`), `DELETION_CHECKPOINT_DB` (`roozama-production-deletion-checkpoint`).
- **Required Vars:** `AUTH_MODE=multiuser`, `APP_ENV=production` *(requires Production Enablement PR)*, `APP_ORIGIN=https://roozama.ir`, `PUBLIC_ORIGIN=https://roozama.ir`, `GOOGLE_REDIRECT_URI=https://roozama.ir/api/google-calendar/callback`, `MAIL_FROM=Roozama <no-reply@roozama.ir>`, `SUPPORT_EMAIL=<owner-approved>`, `SEO_INDEXING=disabled` (pre-launch) → `enabled` (launch), `ACCOUNT_DELETION_ENABLED=false` (pre-drill) → `true` (post-drill), `WEB_PUSH_ENABLED=false`, `CAMPAIGNS_ENABLED=false`.
- **Required Secrets (never reuse Staging secrets):** `MAIL_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_TOKEN_ENCRYPTION_KEY`, `DELETION_LEDGER_ENCRYPTION_KEY`, `DELETION_LEDGER_DATA_KEYS`, `ADMIN_TOTP_KEY`.
- **DNS:** Custom Domain `roozama.ir` → `roozama-production`; `www.roozama.ir` → 301 redirect to `https://roozama.ir/*`; Search Console TXT `google-site-verification=...` at `@`; Resend SPF + DKIM + `_dmarc`; Support MX.
- **Branch Reconciliation:** Merge `feat/google-oauth-public-launch-readiness` (`c598c24`) → rebase & merge `origin/feature/seo-launch-readiness` (`8758a02`, reconciling only `lib/public-pages.ts` & `tests/public-pages.test.mjs`) → merge Production Enablement PR (`worker/index.ts` `APP_ENV=production` multiuser support + production session cookie).
- **Pre-Launch Restricted Verification Mode:** Use a Cloudflare WAF Custom Rule blocking `/account?mode=register` and `/api/auth/register*` for non-owner IPs while leaving `/`, `/privacy`, `/terms`, `/support`, `/data-deletion`, `/account?mode=login`, and `/api/google-calendar/callback` publicly reachable for Google OAuth verification.

---

## Phases 14–16 — Final Cutover, Post-Migration Isolation & Rollback Runbook

### Expected Downtime Window
- **Write-freeze window:** **10–20 minutes** (export both small D1 snapshots — 184 KB + 897 KB — run local merge + verification, upload SQL to new `roozama-production` D1, smoke-test `/health` and authenticated read/write).

### 16-Step Final Cutover Sequence (Owner-Authorized Only)
1. Confirm final verified Git SHA (with OAuth, SEO, and `APP_ENV=production` PRs merged and CI/SonarCloud green).
2. Resolve all `ambiguousIdentities` and `conflicts` in `owner-migration-config.json` from a dry-run against fresh snapshots.
3. Notify active Staging users 24–48h prior to open `therealraman.shop` online and flush pending offline edits.
4. Confirm offline queues are synced or exported.
5. **Freeze writes on both sources:** Set `MAINTENANCE_MODE=true` on `rooz-staging` (and pause legacy `raman.life` writes / announce maintenance).
6. **Capture final consistent backups:** Record D1 Time Travel bookmarks for both `rooz` and `rooz-staging`, then export both to encrypted local storage and compute SHA-256 checksums.
7. Run `migrate.mjs` in `--dry-run` with `--config` (including `sourceChecksums`) and confirm 0 unaccounted discrepancies and 0 unresolved ambiguities.
8. Run `migrate.mjs --apply` to produce `roozama-production.sqlite`; verify `foreignKeyErrors === 0`, `integrityCheck === 'ok'`, and record-count reconciliation.
9. Import verified SQL into the clean `roozama-production` Cloudflare D1 database; initialize `roozama-production-deletion-ledger` and `roozama-production-deletion-checkpoint` and escrow manifest SHA-256.
10. Deploy `roozama-production` Worker with all Production vars/secrets and pre-launch WAF registration gate enabled.
11. Run isolated Production account-deletion recovery drill before enabling `ACCOUNT_DELETION_ENABLED=true`.
12. Attach Custom Domain `https://roozama.ir` and verify `/health` returns HTTP 200 with exact SHA and `googleCalendar: true`.
13. Perform authenticated smoke tests (login, Solo/Couple calendar, Cycle privacy, Smart Goals, Google Calendar OAuth flow, Telegram relink).
14. After Google OAuth verification approval & owner sign-off, remove the WAF registration rule and set `SEO_INDEXING=enabled`.
15. Monitor `/health` probes and Cloudflare Workers Observability (`roozama-production`) continuously for 48h.
16. After sustained stability and explicit owner approval, configure `https://raman.life` → `301` redirect to `https://roozama.ir`.

### Post-Migration Environment Isolation (Phase 15)
- `roozama.ir` is the sole authoritative Production environment.
- `therealraman.shop` remains isolated for testing/development (reset to synthetic-only fixtures; never copy real Production user data back to Staging; keep `noindex, nofollow` permanently).
- Retain final `rooz` and `rooz-staging` cutover backups as encrypted read-only recovery archives per owner retention policy.

### Rollback & Disaster Recovery (Phase 16)
- **Pre-Public-Traffic Rollback (migration/verification failure):** Keep `roozama.ir` detached/gated, lift `MAINTENANCE_MODE` on `therealraman.shop` and `raman.life` — zero data loss because neither source DB was modified.
- **Post-Public-Traffic Rollback (after `roozama.ir` accepts new writes):**
  1. Set `MAINTENANCE_MODE=true` on `roozama-production` immediately to stop divergent writes.
  2. Export `roozama-production` D1 before any Worker rollback so **no legitimate post-cutover writes are silently discarded**.
  3. Roll back Worker code version only to a schema-compatible audited version (never drop additive migrations; never roll back `DELETION_LEDGER_DB` or `DELETION_CHECKPOINT_DB`).
  4. If D1 restore is required, scrub the restored snapshot offline against the independent deletion ledger (`scrub-restored-staging-accounts.mjs` pattern) to guarantee zero resurrected deleted accounts before restoring traffic.
