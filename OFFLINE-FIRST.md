# Roozama offline checkpoint

0. Fetched feature/multiuser-staging at 2ffc495ccc8149a4fc7788b3983ad17079b70315. Isolated codex/offline-first. Read RELIABILITY.md and the protected Staging release procedure. The existing worker never cached the app, calendar retries lived in memory and calendar GET already checks account and partnership across pages. Reuse PR #50 request IDs, create receipts, revisions, membership checks and notification projections.
Plan: ship an isolated Staging MVP for authenticated calendar and task work. Cache only a public static bundle. Encrypt local data separately for each account. Avoid private partner cycle data. Keep sensitive actions online. Validate with synthetic accounts, then require PR checks and exact merge checks before any deployment. Preserve deletion and independent recovery. No Production access.

1. Added a public esbuild entry using CalendarApp and local styles. Only the revisioned worker installs that shell, with a static fallback on missing assets. No API or private HTML in Cache Storage. Activation retires old static caches independently of IndexedDB. Wiring and validation pending.

2a. Added an authenticated same-origin account key endpoint and one private mu_records row per participating account. Exclude from calendar reads. Existing export allowlist excludes the kind and account deletion deletes all owned records. A 24-hour browser wrapping cookie is independent of authentication and cleared on session replacement. No migration.

2b. Version 1 IndexedDB stores an AES-GCM encrypted snapshot and queue per account. A separate encrypted active entry lets only the current browser context reopen it. Web Locks serialize changes. Wait for transaction completion before reporting a local save. Missing APIs fall back to the online client.

3–4. Typed allowlist and optimistic projection use server-compatible record IDs, immutable request identifiers, revision and partnership metadata. Pending state remains separate from confirmed snapshots. No provider mutations, suggestions, rescheduling, account changes or invitation management in the outbox.

5–7. Web Locks separate a single queue processor from short storage transactions. Ordered replay stops on recoverable failures, capped at six attempts. Block related edits on conflict, coalesce already-applied deletes and task states, and keep revisions immutable. Conditional Smart Goal progress also checks goal revision. Revalidate account and partnership from the calendar before replay. Existing server membership checks remain authoritative.

8–9. Integrated offline restore, pending state, retry, review with explicit discard, personal task editing, manual progress and logout warning. Existing foreground refresh handles online, visibility, focus and restart. Queue data stays encrypted on sign-out. No background delivery or closed-app sync. Validation in progress.

10–12. Chrome and Playwright WebKit passed synthetic SQLite stop/reopen and offline replay with lost response, two tabs, repeated reconnects, reminder projection, session expiry and account change. Windows WebKit used the native cached Playwright binary and transport failure at the test server. Physical iOS 16, installed iOS PWA, Android and Safari remain unverified. Requires IndexedDB, Web Crypto, Web Locks and a working service worker to reopen. Browser eviction or clearing site data can lose unsynced edits. No closed-app sync or new polling. Local build and typecheck passed. Fixed lint and preserved welcome-route assertion by initializing local access after onboarding.

12 follow-up. 95 unit and integration tests passed, 1 platform-specific preview symlink test skipped on Windows. Chrome passed 70 responsive Solo/Couple layouts, Settings and Goals. Local built Worker smoke passed. Added service worker upgrade with a pending queue, remote update and deletion conflicts, storage restrictions and account key rotation. Existing dashboard goal fetch now populates the encrypted offline view. No new server poll, migration or delivery settings.

13–14. Expanded Chrome and WebKit tests passed, including quota failure with draft retention, denied IndexedDB, encrypted contents, worker replacement, conflict review and remote deletion. No active release yet. Next check PR CI, migration smoke, SonarCloud and CodeQL, then the exact merge SHA on feature/multiuser-staging. Protected publication must keep account deletion enabled with owner approval for the exact SHA in the staging environment.

PR #51, e1aecfc. Migration smoke, SonarCloud, CodeQL and PR browser suite passed. The parallel push run exposed a WebKit expiry race. A connectivity event during a busy read now requests one follow-up read. Await durable acknowledgement in both tabs and offline readiness before testing expiry. Recheck updated commit before merge.

6eda8b8. Linux WebKit in GitHub Actions exposed fixture races during the simulated sign-in and quota test. Model session replacement via the account route and real cookie reset helper, use no-store responses, require visible offline readiness and check draft contents both before and after quota failure. No assertion removed.
