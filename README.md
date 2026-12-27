# Rooz Together

A private, Persian-first calendar for exactly two ChatGPT-authenticated people. Mobile dark UI, Persian/Gregorian calendar modes, per-person event ownership, shared events, busy-only privacy, and overlapping free-time suggestions.

## Data and identity

Events and profiles are stored in the Sites-provisioned D1 `DB` binding. The Sites access policy must contain only the owner and the invited partner. Authentication is supplied by the hosting platform; the application does not implement an alternative login. The owner email assigns slot 1 at first entry; an invited non-owner takes slot 2. Unique and CHECK constraints prevent a third membership. Existing members are identified by their stable site-scoped user ID.

API requests authorize the signed-in member. Writes are restricted to the event creator and revision-checked to reject stale edits. Busy-only title, note and category are redacted on the server for the other member. All calendar times are entered and interpreted as Asia/Tehran. Common availability is calculated from both daily availability windows, minus either person's registered events. No events is not proof of actual availability; the UI states the calculation's basis.

Clients refresh from the server every 12 seconds while visible and when the window gains focus. Writes are acknowledged before the interface reports success. Network errors preserve the last received data with an error banner. The application does not sync to Google Calendar, send notifications, or work offline. Calendar preferences remain device-local. A settings action imports non-sample events from the prior local-only app with explicit disclosure of partner visibility.

## Development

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

## Staging deployment check

This branch targets only the existing `rooz-staging` Worker and its independent D1 database. See `STAGING-README.md` for the multi-user beta and verification steps. This documentation update tests the connected Cloudflare automatic build.

Staging build retry: use the explicit `deployment/wrangler.staging.json` deployment configuration. Application source is unchanged by this documentation-only retry.

## Continuous integration and delivery

On pull requests and configured branch pushes, Verify Rooz starts type checking,
lint, unit/integration tests, npm audit, a production build, Chromium, and WebKit
in parallel. Each browser uploads its own screenshots. On `fix/**` and `codex/**`
pushes, Verify Rooz also runs the coverage suite and saves the LCOV artifact.
The `verify` status requires all applicable checks to pass. CodeQL runs independently.
SonarCloud collects coverage and enforces the quality gate on same-repository pull
requests and pushes to `feature/multiuser-staging`, `main` and `master`.

Both CI and the manual staging workflow scan Git history for secrets, smoke-test
the built Worker and run a Wrangler dry run. Publishing is opt-in and requires
successful CI and SonarCloud runs on the exact `feature/multiuser-staging` revision.

Repository configuration required for the hosted workflows:

- Add `SONAR_TOKEN` as a repository or environment secret. Set the optional repository
  variables `SONAR_ORGANIZATION` and `SONAR_PROJECT_KEY` if the SonarCloud identifiers
  differ from the GitHub owner/repository defaults.
- Add `CLOUDFLARE_API_TOKEN` to the `staging` environment. The token needs permission to
  deploy Workers and access the configured D1 database.
- Keep `MAIL_API_KEY` and `TELEGRAM_BOT_TOKEN` configured as Cloudflare Worker secrets;
  they are not placed in GitHub or workflow files.

Dependabot checks npm packages and GitHub Actions weekly. Minor and patch updates are
grouped by dependency type, while major updates remain isolated for review.

Use the Node version in `.node-version` and run the following commands from a clean checkout.

```sh
npm ci --no-audit --no-fund
npm run typecheck
npm run lint
npm test
npm run build
npm audit --audit-level=high
npx --no-install playwright install --with-deps chromium webkit
npm run test:browser
npm run test:browser:webkit
```

Node runs up to four unit test files or two browser/coverage files at a time,
bounded by available CPUs. Set `ROOZ_TEST_CONCURRENCY=1` for serial debugging.
Set `ROOZ_SCREENSHOT_DIR` to keep screenshots after a run. Use a different
directory for each browser when running both commands concurrently. The
registration test uses OpenSSL (also available with Git for Windows) to create
a temporary localhost certificate for the secure session cookie.

`esbuild` and `playwright` are exact, direct development dependencies in the lockfile. Browser tests bundle the real React components, use synthetic API responses and run locally; Telegram tests use in-memory SQLite and mocked transport. No credentials, deployed database, real message or migration is required. `CHROMIUM_PATH` can select an installed Chromium browser; `PLAYWRIGHT_BROWSERS_PATH` can select a writable browser cache. WebKit mobile emulation does not replace a physical iPhone Safari smoke test.

`npm run lint` rejects new errors above the explicit per-file/rule allowances in `eslint-baseline.json`, originally taken from PR #2 commit `ccc9199` and reduced from 189 to 178 allowances. It does not claim the inherited source is lint-clean. `npm run lint:strict` displays all existing debt. The unrelated nested `rooz-app/` checkout and generated files are excluded from checks. The shared verification jobs have read-only repository permissions and receive no deployment credentials.

Reminder delivery is at-most-once dispatch: event/task, snooze, daily-summary, anniversary and cycle paths claim an occurrence before transport. An ambiguous response or a crash after the claim is never automatically resent, so a reminder can be lost. Existing delivery rows remain valid fences; dispatch fences are retained rather than aged out. No database schema migration is introduced. Cycle sharing defaults off and explicit grants are bound to the current pair; disconnect revokes server access in the existing transaction. Open partner views refresh every 10 seconds and clear on revocation/error; the disconnecting client clears immediately after acknowledgement.
