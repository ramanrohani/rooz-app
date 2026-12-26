# Privacy enforcement audit — 16 December 2026

Read-only source inspection of feature/multiuser-staging, recorded on draft PR #58. No authenticated live testing, D1 access, provider requests, or runtime enforcement changes. Branch line references below refer to the reviewed source, not a guarantee about future revisions.

## P0 — launch blockers

| Finding | Source evidence | Required change and acceptance |
|---|---|---|
| Adult-only signup is not enforced | lib/multiuser-auth.ts: 165–198: signup-complete accepts missing birthDate and only validates calendar date, future date and year; legacy register creates preferences without birth date. | Implement server-side 18+ eligibility consistently across both routes; design minimal data collection, Tehran date boundary, exact birthday and leap-date tests. Provide non-destructive re-verification for existing users of unknown eligibility, and preserve lawful access/export/deletion routes. Never auto-delete existing accounts. |
| Cycle feature activation is not a versioned explicit processing consent | lib/onboarding.ts: 40–73: cycle boolean and onboarding complete can enable tracker; lib/multiuser-cycle.ts: 13–42 permits processing based on preference or legacy enabled settings. | Add separately versioned affirmative health consent with timestamp and withdrawal; gate all setup/start/save/day/reads/derived processing on active consent, not legacy flag. Keep partner sharing independently opt-in. Review UI in both languages and direct API bypass tests. |
| Withdrawal is incomplete as a distinct operation | lib/multiuser-cycle.ts: 81 has full erase; lib/onboarding.ts: 48–50 disables feature/sharing, without a separate consent record; GET can return stored logs even without optedIn for a female profile. | Define withdrawal versus deletion explicitly; stop processing, summaries, reminders, and new writes on withdrawal, preserve access/deletion rights and avoid automatic destruction. Review cycle-sharing.ts and cycle-reminders.ts in same change; test concurrent withdrawal, cron and partner disconnect. |
| Google event titles can enter external reminders | lib/google-calendar-events.ts normalizeGoogleEventToRooz initializes reminder_minutes=0; lib/multiuser-data.ts: 158–160 permits event reminder edits; lib/multiuser-telegram.ts: 262–295 sends event titles/date/time to connected Telegram without a source-specific check in the inspected loop. | Audit all notification paths (including web push, drafts/snooze, retained copies, exports and shared views). Default to no Google-derived details sent externally unless policy permits the transfer and explicit purpose-specific consent is verified. Do not infer consent from linking Telegram. Prove with synthetic tests; no real messages. |
| Suspension currently does not stop all background actions | docs/admin-panel.md: 37 states automated reminders/sync continue; lib/notice-schedule.ts: 51 filters suspended recipient; lib/admin/users.ts: 86–88 audits suspension. | Define full suspension semantics across HTTP, sessions, Telegram, Google cron/outbox and notification jobs while preserving required privacy requests and safe account restoration. Test race/retry, no accidental remote deletion, no data loss. |

## Existing controls (partial evidence, not a full audit)

- lib/admin/auth.ts defines read/support/super roles and audit primitives; lib/admin/routes.ts gates routes by capability; docs/admin-panel.md describes MFA, support attachments, and separate privileged Cloudflare/D1 trust boundary. The panel controls are not evidence that no operator can read user data. Audit read events, feedback/export handling, storage roles and provider access before claiming strict human-access controls.
- lib/multiuser-data.ts: 75–85 replaces a partner's busy event title and notes with a limited busy representation, strips selected Google metadata on details view. Explicit details visibility can still share event content. Verify all derivative paths and offline snapshots.
- lib/cycle-sharing.ts records partner-specific consent, separate from activation; full cycle erase deletes logs, sharing and reminder metadata. These are useful controls but do not establish explicit consent for collecting health information.
- No dedicated legal-version notification and consent workflow was verified in this pass. Existing campaign and notification infrastructure may be reusable after review; do not claim it already meets the requirement.
- Support mailbox and provider eligibility are operational checks, not code claims.

## Implementation sequence (separate application PRs)

1. Eligibility and legal version foundation: adult signup and legacy route coverage, safe existing-account transition; versioned policy notice, effective date, in-app and email delivery and required consent. Test both languages and all entry points.
2. Sensitive health consent: database design reviewed, distinct consent/withdrawal, partner/cron gates and safe legacy data handling; no destructive migration or deployment without separate approval.
3. Google data flow and admin/suspension hardening: source-aware notification safeguards (including retained copies), least privilege, audit of exceptional access, suspension enforcement, data request pathway, and provider review. Use synthetic fixtures only.
4. Full CI, CodeQL, Sonar, migration smoke, exact revision staging deployment review and physical-device verification. Keep public policy draft until implementation, operator identity/legal review, mailbox and external verification are complete.

Do not merge PR #58 solely on text changes. No Production, deployment, migrations, user suspensions, Google consent changes or outbound deliveries authorized by this audit.

## Isolated remediation branch

This change is for review and tests, not an authorization to launch or submit OAuth verification.

- New registrations must declare a valid Gregorian birth date meeting the 18+ threshold on the Tehran calendar day. Both account creation endpoints enforce it; the new account does not retain the date. Existing accounts and their data are untouched. Self-declared age is not age or identity verification. February 29 is treated as March 1 for non-leap anniversaries; check the desired release policy before launch.
- Cycle processing is inactive without a current, timestamped affirmative receipt. A legacy preference or partner-sharing consent does not count. Withdrawing hides cycle data from feature reads, stops new derived notices/reminders and revokes partner sharing. It does not delete observations: the owner can separately export or erase them. Re-consent must not restore sharing or reminder opt-ins. This branch adds no database migration; the receipt lives in the existing private record store. It does not recall a reminder or notification that already reached a provider.
- Telegram hides Google-origin event details from list/search/preview, direct buttons, partner reminders, summaries, scheduled notifications and snoozes. Google Calendar and in-app display are independent of this filter. A retained local copy keeps an origin marker without its Google mapping, and legacy copies still carrying the Google-specific time zone are recognized. A previously retained copy that was subsequently edited by an older build may have lost all origin metadata, and cannot be reliably distinguished from an ordinary local event. Nothing here deletes existing Telegram messages.
- Automated tests use synthetic fixtures and substitute the Telegram transport. A public release still needs a working support mailbox, an accurate final policy and owner/legal decision, a release review of historic retained copies, and the appropriate GitHub/Google verification checks.
