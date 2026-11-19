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
