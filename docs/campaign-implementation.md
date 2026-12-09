# Staging implementation checklist

Base 31ec4c5 includes the admin console, goal clock fix, and deletion ledger. Deployment is manual.

- [x] Fetch staging and isolate worktree.
- [x] Inventory literal native controls. Calendar app has five (partner date, event date, start, end, repeat until), feature panels five (proposal date/start/end, task due date, milestone date), goals six (session date/start/end, deadline, preferred start/end), and personal tasks two (first reminder date/time).
- [ ] Phase 1. Shared pickers, migrate native and legacy callers, range and timezone validation, browser regression, baseline size.
- [ ] Phase 2. Notification storage, claims, consent, subscription lifecycle, center, settings, channels, synthetic delivery tests.
- [ ] Phase 3. Admin capabilities, drafts, publication, eligibility, bounded fanout, explicit event acceptance, analytics and tests.
- [ ] Phase 4. Local migrations, regression suites, responsive screenshots, security review, bundle comparison, operations guide, CI, CodeQL, SonarCloud.
- [ ] Reconcile staging, publish completed branch and open one PR. Remote migrations, provisioning, deployment and merge require owner approval.

The admin dashboard also constructs two native date fields in JavaScript. The total inventory is 20. Both now use the shared date-range component. The admin bridge loads on custom-range selection.

Picker checkpoint: shared date, time, paired date/time and range controls integrated. Calendar regression, picker Chromium and WebKit harnesses, SSR fixtures and admin integration exercised locally. The two PNGs are emulated picker fixtures. Physical-device touch and virtual keyboard behavior remain unverified. Existing event times retain Tehran semantics and the admin dashboard retains UTC.

## Phase 1 checkpoint a4ef659

- Five picker components are in app/pickers.tsx. The authenticated application provides its calendar preference through context. Admin uses a lazy same-origin bundle and UTC. Existing date-only and HH:mm storage contracts are preserved.
- Chromium picker matrix and WebKit picker matrix passed at 320, 375, 390, 393, 402, 430, 768, 1024 and 1440 in Persian and English. WebKit required explicit trigger focus. Nested Escape was verified in both admin browser engines.
- Chromium regression run: 11 of 11 browser suites passed. Unit run: 80 passed, one skipped. Added focused Esfand and Gregorian leap tests passed separately. Typecheck and production build succeeded. Repository lint reported zero new errors.
- Windows commands: Chromium uses CHROMIUM_PATH pointing to installed Chrome and ROOZ_ADMIN_BROWSER_CHANNEL=chrome. Local WebKit ran with PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1 because the dependency inspection utility was unavailable. No iOS hardware has been tested.
- Screenshots under docs/picker-screenshots show the Persian dark mobile sheet and English light Liquid Glass desktop fixture. Phase 4 must cover touch momentum, keyboard resizing, device/account persistence, actual integrated form screenshots and final bundle sizes.

## Phase 2 milestone 1

- Migration 0017 adds account-owned notices and preferences and an indexed next-check projection. Source changes reset pending evaluation. Foreign keys remove records with their source or account.
- The staging-only NOTIFICATIONS_ENABLED binding gates both the authenticated inbox and the minute Cron addition. Leave unset until migration and release approval. Existing Telegram and Google jobs retain their paths.
- Event and personal-task jobs revalidate source revision, active membership, suspension, local deletion tombstones and channel/category preferences in SQL. Silent inbox history expires after 30 days. Late jobs skip reminders older than 15 minutes. Job batches are limited to 24 sources. Icons and text for automatic reminders must avoid sensitive details.
- Focused verification: node --test tests/notifications.test.mjs passed against an isolated SQLite D1 adapter. Covers repeated jobs, stale account header, CSRF, read/clear, completed source, cascade removal and overnight DST quiet-hour calculation. Genuine concurrent D1, independent deletion-ledger fencing and provider behavior remain unverified.
- Next: connect the header and notification settings to the inbox API; add per-device subscription lifecycle, VAPID transport and channel claims; wire additional reminder categories and custom schedules. Do not mark Phase 2 complete until those behaviors and tests pass. Phase 3 and Phase 4 remain pending. No remote migrations, delivery, credentials, deployments or PR.

## Phase 2 milestone 2

The application header now mounts an account-keyed bell only when the server enables notifications. The bilingual inbox groups generic entries by local date/category, handles read/delete/clear and account preferences, and refreshes on open, tab focus, reconnect and same-account cross-tab messages. Test notifications are in-app only. Typecheck, focused inbox tests and Solo page-render fixtures passed. Next implement device registration and delivery before exposing push settings. Keep the whole feature off until the tests and safeguards in the original specification pass.
