# Roozama — Unified Database Migration & Production Launch Checkpoint

**Last Updated:** 2026-12-13  
**Branch:** `feat/unified-production-migration`  
**Worktree:** `c:\Users\raman\rooz-app-production-migration`  
**Base Revision:** `origin/feature/multiuser-staging` (`b39841d`, PR #51 `codex/offline-first`)  
**Target Production:** `https://roozama.ir` (dedicated Cloudflare Worker + independent D1 databases)  
**Source Environments (READ-ONLY — NEVER MODIFIED):**
- Legacy Production: `raman.life` — D1 `rooz` (`008488d3-b103-42d9-8721-ef59599b1586`)
- Current Staging: `therealraman.shop` — D1 `rooz-staging` (`025e94e3-8371-4dd3-8d61-b5f32070f355`)

---

## Phase Status Tracker

| Phase | Scope | Status |
| --- | --- | --- |
| Phase 0 | Preparation, worktree, Codex coordination & checkpoints | **Done** |
| Phase 1 | Complete infrastructure inventory (read-only) | **Done** |
| Phase 2 | Database inventory & source-to-target schema mapping | **Done** |
| Phase 3–8 | Identity reconciliation, merge, Couple/Cycle, integrations, offline, deletion rules | **In Progress** |
| Phase 9–10 | Clean target schema & deterministic idempotent migration CLI + reports | **Pending** |
| Phase 11 | Backup & full isolated rehearsal with synthetic/disposable fixtures | **Pending** |
| Phase 12–16 | Cloudflare config, Google OAuth reconciliation, cutover, isolation & rollback | **Pending** |
| Phase 17 | Unit/integration tests, typecheck, lint, commit & push | **Pending** |

---

## Phase 1 — Infrastructure Inventory (Verified Read-Only Facts)

### Cloudflare Account & D1 Databases (Verified via `wrangler d1 list`, Account `ab5fe0581d2bc199e6550ddaaef27565`)
| Database Name | UUID | Size (bytes) | Role |
| --- | --- | ---: | --- |
| `rooz` | `008488d3-b103-42d9-8721-ef59599b1586` | 184,320 | **Legacy Production (`raman.life`)** — WEUR |
| `rooz-staging` | `025e94e3-8371-4dd3-8d61-b5f32070f355` | 897,024 | **Current Staging (`therealraman.shop`)** — EEUR |
| `rooz-staging-deletion-ledger` | `535acfcb-8760-420b-9461-694961d5d39d` | 176,128 | Staging independent deletion ledger — WNAM |
| `rooz-staging-deletion-checkpoint` | `76a6e43e-be4f-4aed-944b-9221cad91c4e` | 114,688 | Staging deletion checkpoint witness — WNAM |
| `rooz-staging-recovery-drill` | `fb530b2a-c555-48d1-8e32-0c7bbd5457e8` | 462,848 | Disposable Staging recovery drill DB |
| `rooz-staging-drill-ledger` | `369b03be-3019-4506-b0d2-4b71ff0da3f6` | 110,592 | Disposable drill ledger |
| `rooz-staging-drill-checkpoint` | `93bd433c-5c74-4ec2-9aae-d271a7764f9e` | 81,920 | Disposable drill checkpoint |

### Environment Models (Verified Against Codebase)
- **Legacy Production (`raman.life`):**
  - Auth: `lib/internal-auth.ts` (`AUTH_MODE` ≠ `multiuser`), 2 hardcoded internal accounts (`internal:raman`, `internal:baran`), PBKDF2-SHA256 password hashes in Worker secrets (`RAMAN_PASSWORD_HASH`, `BARAN_PASSWORD_HASH`), signed cookie `__Host-rooz_session` (`SESSION_SECRET`).
  - Telegram: `lib/telegram.ts` (polling via `getUpdates` + `telegram_state`, romantic mood messages & partner reminder with hardcoded `https://raman.life` links).
  - No Google Calendar, no Smart Goals, no Cycle Tracker, no Web Push, no deletion ledger.
- **Current Staging (`therealraman.shop`):**
  - Worker: `rooz-staging` (`deployment/wrangler.staging.json`), Cron `* * * * *`.
  - Auth: `lib/multiuser-auth.ts` (`AUTH_MODE=multiuser`, `APP_ENV=staging`), salted `scrypt` passwords in `mu_users`, hashed sessions in `mu_sessions`, cookie `__Host-rooz_staging` + offline wrapping cookie `__Host-rooz_local`.
  - Secrets required in `wrangler.staging.json`: `MAIL_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_TOKEN_ENCRYPTION_KEY` (plus deletion/admin/push secrets when enabled).
  - Feature flags (`ops_flags`): `maintenance`, `analytics`, `support_intake`, `premium_preview`.
  - **Production Code Blocker Identified:** `worker/index.ts` lines 44, 91, 192, 200 hard-require `APP_ENV === 'staging'` for multiuser mode, crons, and security headers; `lib/multiuser-auth.ts` line 4 hardcodes `sessionCookie = '__Host-rooz_staging'`.
- **Reused Prior Work (Do Not Duplicate):**
  - Google OAuth & bilingual legal/privacy updates: `feat/google-oauth-public-launch-readiness` (`c598c24`, `docs/google-oauth-verification.md`).
  - SEO launch readiness (Codex): `origin/feature/seo-launch-readiness` (`8758a02`, `lib/seo.ts`, `docs/seo-launch-readiness.md`).

---

## Phase 2 — Verified Aggregate Database Inventory & Schema Mapping (Zero PII)

### A. Legacy Production (`rooz`) Aggregate Counts (2026-12-13, `changed_db: false`)
| Legacy Table | Rows | Target Table / Kind | Migration Action |
| --- | ---: | --- | --- |
| `members` | 2 | `mu_users` + `mu_spaces` (`solo` + `couple`) + `mu_members` | Reconcile via explicit owner-approved `identity-map.json` (never auto-merge by display name). Preserve `available_start`, `available_end`, `free_until`. |
| `events` + `event_colors` | 31 (+28 colors) | `mu_records` (`kind='events'`) | Merge `event_colors.color` into JSON `body.color`. Preserve `date`, `start`, `end`, `category`, `notes`, `visibility`, `shared`, `repeat_rule`, `repeat_until`, `reminder_minutes`, `invitation_status`, `proposed_*`, `revision`. Route `shared=1` to couple space, `shared=0` to owner solo space. |
| `tasks` | 0 | `mu_records` (`kind='tasks'`) | Supported in script: route to couple space with remapped `owner_id` (`created_by`) and `body.assignee`. |
| `personal_tasks` | 0 | `mu_records` (`kind='personal_tasks'`) | Supported in script: route to owner solo space with `title`, `done`, `remind_at`, `reminder_count`, `interval_minutes`. |
| `comments` | 0 | `mu_records` (`kind='comments'`) | Supported in script: route to parent event's space with remapped `body.event_id` and `owner_id`. |
| `milestones` | 5 | `mu_records` (`kind='milestones'`) | Route to couple space (if active couple) or solo space; preserve `title`, `date`, `calendar`, `annual`. |
| `user_moods` | 2 | `mu_records` (`kind='moods'`) | Map `mood` + `updated_at` into couple/solo space (`id='mood:'+userId`). |
| `telegram_accounts` | 2 | `mu_telegram` (report only / relink) | Do **not** blindly activate old bot chat IDs on a new Production Telegram bot (Telegram `chat_id` is user-specific, but bot must be started by user first); record in integration migration report for controlled relink or owner-approved carry-over if same bot. |
| `telegram_deliveries`, `telegram_links`, `telegram_manual_limits`, `telegram_state`, `login_limits` | 100+ | *(ephemeral / obsolete)* | **Excluded** — never migrate ephemeral rate limits, polling offsets, link tokens, or historical delivery logs. |

### B. Current Staging (`rooz-staging`) Aggregate Counts (2026-12-13, `changed_db: false`)
All 21 migrations (`0001_multiuser.sql` – `0021_campaigns.sql`) applied.
- **Users & Spaces:** `mu_users`: 13 (13 verified), `mu_spaces`: 22 solo / 1 active couple / 7 inactive couple, `mu_members`: 15, `mu_invites`: 3.
- **Records (`mu_records`, 69 total):** `events`: 36, `milestones`: 4, `moods`: 5, `onboarding`: 6, `personal_tasks`: 6, `preferences`: 7, `tasks`: 3, `cycle_consent`: 1, `create_receipt`: 1.
- **Smart Goals:** `mu_goals`: 4, `mu_goal_sessions`: 6, `mu_goal_progress`: 8.
- **Cycle Tracker:** `mu_period_cycles`: 7, `mu_cycle_days`: 0, `mu_cycle_settings`: 8, `mu_private_preferences`: 13.
- **Integrations:** `mu_gcal_connections`: 1 (`mu_gcal_calendars`: 2, `mu_gcal_event_mappings`: 7), `mu_telegram`: 5.
- **Notifications / Feedback / Ops:** `mu_notice_preferences`: 0, `mu_notices`: 3, `mu_push_devices`: 0, `mu_feedback_reports`: 0, `mu_feedback_attachments`: 0, `ops_entitlements`: 0, `ops_campaigns`: 0, `ops_admins`: 1.
- **Account Deletions:** `mu_account_deletions`: 9; `rooz-staging-deletion-ledger`: 37 `ledger_objects`, 19 `ledger_checkpoints`; `rooz-staging-deletion-checkpoint`: 18 `ledger_objects`, 19 `ledger_checkpoints`.

### C. Unsupported / Legacy-Only Fields Audit
- Legacy `events` columns `proposed_date`, `proposed_start`, `proposed_end`, `proposal_by` are preserved verbatim in `mu_records.body` JSON so no proposal state is lost.
- Legacy `members.slot` (`1`/`2`) has no column in `mu_users` (multiuser derives slot dynamically per viewer); preserved in audit mapping report only.
- Legacy `RAMAN_PASSWORD_HASH` / `BARAN_PASSWORD_HASH` (PBKDF2) are NOT compatible with `mu_users.password` (`scrypt`); reconciled legacy-only accounts must either inherit their verified Staging `scrypt` credential or be flagged `password_reset_required` (unusable random sentinel hash until reset).
- No `memories` or `images` tables exist in either `rooz` or `rooz-staging` (only `mu_feedback_attachments` and `ops_campaign_images`, both currently 0 rows).

---

## Next Steps (Phases 3–17)
1. Implement deterministic, idempotent, dry-run-capable migration CLI in `scripts/production-migration/` with full reconciliation, conflict, synthetic-exclusion, unsupported-field, and verification reports.
2. Build comprehensive unit + integration + rehearsal test suite (`tests/production-migration.test.mjs`) covering Phases 3–11 & 16 (identity reconciliation, Couple/Cycle privacy, duplicate/conflict handling, synthetic filtering, deletion tombstone exclusion, idempotency, foreign-key integrity, and rollback safety).
3. Complete Phases 12–16 documentation in `PRODUCTION-MIGRATION.md` and update `HANDOFF.md`.
