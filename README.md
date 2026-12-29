# Rooz Together

For the multi-user Roozama Staging environment, start with the [Staging beta guide](STAGING-README.md), [CI/CD operations](docs/ci-cd-workflows.md), and the [protected release runbook](deployment/STAGING-RELEASE.md). The original two-person Sites version is described below for historical context, not as release instructions.

A private, Persian-first calendar for exactly two ChatGPT-authenticated people. Mobile dark UI, Persian/Gregorian calendar modes, per-person event ownership, shared events, busy-only privacy, and overlapping free-time suggestions.

## Data and identity

Events and profiles are stored in the Sites-provisioned D1 `DB` binding. The Sites access policy must contain only the owner and the invited partner. Authentication is supplied by the hosting platform; the application does not implement an alternative login. The owner email assigns slot 1 at first entry; an invited non-owner takes slot 2. Unique and CHECK constraints prevent a third membership. Existing members are identified by their stable site-scoped user ID.

API requests authorize the signed-in member. Writes are restricted to the event creator and revision-checked to reject stale edits. Busy-only title, note and category are redacted on the server for the other member. All calendar times are entered and interpreted as Asia/Tehran. Common availability is calculated from both daily availability windows, minus either person's registered events. No events is not proof of actual availability; the UI states the calculation's basis.

Clients refresh from the server every 12 seconds while visible and when the window gains focus. Writes are acknowledged before the interface reports success. Network errors preserve the last received data with an error banner. The application does not sync to Google Calendar, send notifications, or work offline. Calendar preferences remain device-local. A settings action imports non-sample events from the prior local-only app with explicit disclosure of partner visibility.

## Original Sites development (historical)

Use the Sites build and preview helpers. Run `npm run db:generate` after schema changes, inspect new SQL, build to generate the local Wrangler config, then apply pending migrations locally as described in the Sites starter documentation. Hosted migrations are applied during publication. Never apply test records to production.

Checks:

- `npx tsc --noEmit`
- `node tests/calendar.test.mjs` uses a disposable SQLite database and injected test identity/DB dependencies to exercise the actual API handlers. It covers authentication, membership cap, ownership, visibility redaction, cross-user reads, conflicts, date/time validation and common-free-time/calendar calculations. It does not replace a final two-account hosted sign-in test.

The current deployment preserves owner-only access until the owner provides the partner's email and the hosting allowlist is updated. The UI shows a waiting state until the partner signs in.

## Together features (v3)

- Explicit Solo/Two-person choice; new events default to Solo. Shared invitations are pending until the other member accepts. Time changes request a fresh confirmation; counter-proposals require the other participant to accept. Recurring invitations are approved for the whole series.
- Daily, weekly and Gregorian-monthly recurrence, with an explicit end date at most 366 days after the first date. Monthly dates missing from a month are skipped. Editing/deleting applies to the whole series. Availability and collision detection use expanded occurrences.
- Shared task list with assignee, optional deadline, completion and revision checks. Event comments obey the event's privacy setting and the author's deletion rights.
- Annual Persian or Gregorian milestones with upcoming-date countdowns; explicit manual free-now status with expiry.
- Rule-based Persian quick entry fills an editable form, never saves without confirmation. The planner parses duration/week/evening preferences and searches registered availability; it is not a generative AI integration.
- PWA manifest, maskable/app icons, safe offline page and installation guidance. The install button uses the browser prompt where available; iPhone/iPad instructions explain Safari Share > Add to Home Screen and require the user's own confirmation. No private HTML/API data is cached by the service worker.
- Foreground reminder checks while the application is visible, in-app banners and system notifications where permission and browser support allow. No background push scheduler exists; ICS exports include VALARM and recurrence for importing to the phone's calendar for closed-app reminders. Imported copies do not continuously sync back to this app.
- iOS form changes: no input autofocus, dialog initially focuses the close control, all input/select/textarea text is at least 16px, body scroll is locked while the sheet is open, and pinch-to-zoom remains allowed. Browser QA verifies the form at mobile width; physical iPhone/Safari behavior has not been device-tested.

Migration 0000 remains immutable. Migration 0001 adds the new tables and constant-default columns without modifying existing records. Tests use both migrations and cover invitation responses/counter-proposals, comment permissions, task conflicts, recurrence boundaries, Persian parsing, and milestones in addition to the prior security and availability checks. Local UI QA used temporary fixture data only; it was removed before the production build.

## Continuous integration and delivery

GitHub checks a candidate; it does not publish on push or on merge. See
[CI/CD operations](docs/ci-cd-workflows.md) for workflow triggers, required checks and
configuration. To publish to `rooz-staging`, use the manual **Deploy Cloudflare Worker**
workflow on `feature/multiuser-staging` and follow the
[release runbook](deployment/STAGING-RELEASE.md). **Publish** defaults to unchecked;
that run checks credentials and schema but does not deploy.

## Reproduce the local checks

Use Node.js 22.22.0 (the CI version) on a clean checkout of the revision under review.
The [reusable CI checks](.github/workflows/checks.yml) run typechecking, lint, unit tests, audit, build, and both browser engines in parallel. The existing `verify` status waits for every required check; CodeQL then runs once in the main verification workflow. The managed-release and exact-SHA eligibility checks remain separate. For local checks:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
npm run lint
npm test
npm run build
npx --no-install playwright install --with-deps chromium webkit
npm run test:browser
npm run test:browser:webkit
```

`esbuild` and `playwright` are exact, direct development dependencies in the lockfile. Browser tests bundle the real React components, use synthetic API responses and run locally; Telegram tests use in-memory SQLite and mocked transport. No credentials, deployed database, real message or migration is required. `CHROMIUM_PATH` can select an installed Chromium browser; `PLAYWRIGHT_BROWSERS_PATH` can select a writable browser cache. WebKit mobile emulation does not replace a physical iPhone Safari smoke test.

`npm run lint` rejects new errors above the explicit per-file/rule allowances in `eslint-baseline.json`, taken from PR #2 commit `ccc9199` (189 existing errors). It does not claim the inherited source is lint-clean. `npm run lint:strict` displays all existing debt. The unrelated nested `rooz-app/` checkout and generated files are excluded from checks. The Verify Rooz `verify` job runs these checks without deployment credentials. The subsequent CodeQL job can write code-scanning results. Neither job deploys.

Reminder delivery is at-most-once dispatch: event/task, snooze, daily-summary, anniversary and cycle paths claim an occurrence before transport. An ambiguous response or a crash after the claim is never automatically resent, so a reminder can be lost. Existing delivery rows remain valid fences; dispatch fences are retained rather than aged out. No database schema migration is introduced. Cycle sharing defaults off and explicit grants are bound to the current pair; disconnect revokes server access in the existing transaction. Open partner views refresh every 10 seconds and clear on revocation/error; the disconnecting client clears immediately after acknowledgement.
