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

## Phase 2 milestone 3

Migration 0018 adds session-bound encrypted device endpoints and an indexed provider job queue. A source change invalidates pending wake-ups. Deleting a session or account cascades to devices and jobs. Separate NOTIFICATIONS_ENABLED and WEB_PUSH_ENABLED flags default off. Staging requires independent PUSH_ENCRYPTION_KEY, raw URL-safe-base64 P-256 VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY, and a mailto VAPID_SUBJECT. No secrets were configured. The existing Google token envelope domain remains unchanged.

The device setting invokes permission only on explicit registration. The Worker sends a zero-payload VAPID wake-up, disables redirects, checks an exact push-service host allowlist and sends a generic lock-screen preview after a session-bound service-worker lookup. Claims are bounded, 429 retries are limited, stale claims/network uncertainty become ambiguous and 404/410 remove the device. Provider acceptance records a request outcome. Quiet-hour and stale pushes are suppressed.

Focused tests for notification history, signed mocked Web Push, and Google token/calendar compatibility passed (6 tests); typecheck passed. No provider, real device, physical delivery, badge, or production performance was verified. Outstanding: integrate quiet hours/preferences with all existing Telegram reminder paths; finish per-source custom/multiple/at-time configuration and remaining categories; test delayed/concurrent claims and session races; exercise UI and iOS install instructions. Additional provider hosts need verification before extending the allowlist. Once Phase 2 is complete and verified, begin Campaign Center using existing admin routes and ACLs. Phase 3 has not begun.

## Phase 2 milestone 4

The existing Telegram event, task, snooze, goal, digest, anniversary and cycle reminder send paths now consult unified preferences when enabled. The pre-existing cycle opt-in and Telegram channel checks still apply. Cycle previews become generic by default under the new feature. The webhook handler itself is unchanged. Worker Cron passes the independent deletion ledger guard to Telegram. Focused webhook, recovery, multiuser, cycle reminder, dispatch and goal tests passed with synthetic fixtures.

Next implement multiple/custom reminder configurations and the remaining in-app source categories. Verify each independent milestone locally before starting Campaign Center. Known follow-ups include stronger server-side tests for partner disconnection, edits while a claim is held, account switching, expired subscriptions, generic stale wake-ups and privacy-preserving deep links.

## Phase 2 resumed milestone 5

Resumed from clean 857709f in C:/Users/raman/rooz-campaigns. Fetch of feature/multiuser-staging still pointed at the existing baseline. A shared event reminder model now projects selected offsets and one custom Tehran-time instant for in-app, push and Telegram. Legacy event reminder values remain readable. The form uses the shared date/time picker. Unified mode disables legacy foreground banner and system notifications to avoid duplicates. Focused notification, push, Telegram dispatch and webhook suites passed. Next complete remaining category projections and preferences and verify account, edit and delivery races.

## Phase 2 resumed milestone 6

Migration 0019 projects shared task deadlines to the assignee, anniversaries to active space members, and opted-in Smart Goal sessions to their active space. Goal edits or cancellation remove obsolete notices and pending deliveries. Default event reminder settings feed new calendar drafts. Push revalidates the device, session, notice, preferences and active membership after preparing the VAPID header and before calling the provider. Four focused notification and mocked Web Push tests passed, including goal rescheduling and task routing.

Resume with in-app cycle reminders under explicit consent, daily/weekly summaries, and privacy-safe Couple activity sources. Add focused account switching and deletion races, browser verification, and refinements to settings and badge behavior. Then continue Phase 3. Migrations 0017–0019 remain local; flags remain off.

## Phase 2 resumed milestone 7

Migration 0020 adds an indexed digest check cursor. The notification Cron now projects fresh partner invitations, optional summary entries for unread recent activity, and generic cycle notices for users who opt into the category and have an active tracker. The existing Telegram-specific cycle consent still applies to Telegram. Digest and cycle processing use each user's time zone with an 08:00 local window. The Staging notification flag gates processing.

Next add focused synthetic fixtures for partner invitations, cycle opt-in and summary scheduling. Verify delivery races in the local Worker, notification settings in Chromium and WebKit, app badging and deep links. Then proceed with Phase 3. No remote operations were performed.

## Phase 3 milestone 1

Migration 0021 adds campaigns, recipient state and notice attribution. An existing Admin session and capability protect drafts, estimates, publication, cancellation and analytics. Publication uses a fresh MFA session, confirmation, the reviewed draft revision and the estimated audience. Cron processes one ordered 40-account batch after personal notifications. Recipient and notice IDs are idempotent. Runtime flags gate enumeration and publication.

Campaign Center extends the bilingual operations console. Published suggestions appear in the inbox and at the end of the dashboard. Accept uses the ordinary calendar validation, membership, collision and sync path. A single D1 batch writes both the calendar event and acceptance receipt. Existing accepted events survive cancellation. Synthetic fixtures passed for a 45-account audience, suspension, reviewed publication, duplicate publication, batch continuation, explicit acceptance and cancellation.

Next improve campaign composer scheduling time zones, safe images, engagement accounting and provider behavior. Add admin browser tests, campaign lifecycle and acceptance races before the final integrated verification pass. Existing runtime flags remain unset.

## Phase 3 milestone 2

Campaign publication and expiration use application-owned controls with a configurable time zone. The conversion rejects nonexistent or ambiguous wall times. Campaign images currently use the allowlisted Roozama illustration, and the composer uses the existing reauthentication prompt. Cancellation gates unsent push requests without an unbounded update. The Chromium admin route fixture saved and previewed a synthetic draft. The local backend phase tests passed.

## Phase 4 verification plan

Run typecheck, baseline lint, full unit suite, both browser suites, dependency audit, built Worker smoke, local migration validation and targeted review. Confirm the branch is based on current Staging before GitHub delivery. Release actions (flags, secrets, remote migrations, merge and deployment) require explicit owner approval.

## Phase 3 milestone 3 and Phase 4 progress

Campaigns now support bounded push, in-app and Telegram channels. Telegram has a separate default-off flag. Image upload reuses the feedback raster validator, strips metadata, and serves the image through a recipient-authorized route. Aggregate views are recorded for visible or opened cards. Provider outcomes and user actions have separate counts. Added tests for DST folds and gaps, validated cover images, mocked Telegram targeting, and explicit in-app browser permissions.

Release and operator steps are in docs/notification-campaign-release.md. Local isolated migration smoke completed with no foreign-key violations. The dependency audit reported eight moderate findings in unchanged dependencies and passed the high severity gate. Latest fetched Staging remained at 31ec4c5. A consistent minified esbuild measurement of the calendar entry was 339,122 bytes before and 371,498 bytes after, or 76,630 and 85,413 bytes with gzip. Full final reruns and remote gate verification are tracked below.

## Phase 4 local results

- The final full unit run passed 89 tests with one existing skip. The full Chromium run passed all 12 suites. A stale test fixture module list and WebKit's viewport-based geometry measurement caused earlier failures. The missing fixtures were added and WebKit now compares DOM rectangles with the same visual assertions. The focused WebKit reruns passed.
- TypeScript, repository ESLint, production build, isolated workerd smoke and migration smoke passed. The existing lint baseline remains in force. CodeQL flagged a URL substring in a synthetic encrypted-endpoint assertion. The test now verifies the encrypted envelope shape and the signed mock transport verifies the endpoint.
- Targeted fixes include origin and account checks, server-side RBAC, MFA and draft revision checks for broadcasts, same-origin links and image authorization, expiry and cancellation fences, encrypted push destinations, no redirects, ambiguous delivery handling and per-account rate limits. The fixtures checked stale account headers, XSS-safe attachment content, suspended recipients, suggestion replay, goal rescheduling and partner disconnection.
- PR 46 targets feature/multiuser-staging. Resume with gh pr checks 46 --repo ramanrohani/rooz-app. Review any failed CI job logs and update the same branch. Device and provider verification require a dedicated approved Staging account and owner-controlled configuration.
