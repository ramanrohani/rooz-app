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
