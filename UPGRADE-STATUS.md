# Rooz Multi-User — staging beta checkpoint
Branch: feature/multiuser-staging
Target: https://rooz-staging.wtframanwtf.workers.dev
Production: no deployment, migration, DNS change, data export/transfer or secret/binding changes performed.

## Implemented
Reused existing calendar UI, date engines, recurrence, pastel palettes, themes, PWA/offline shell, personal tasks and timeline.
Added email/password registration, verification, resend, reset, login/logout and opaque revocable sessions.
Passwords use node:crypto scrypt (N=32768,r=8,p=3), random salts. Session and one-time tokens stored hashed. Secure HttpOnly SameSite cookies, host-only staging name.
Added permanent solo space, optional couple space, unique active couple membership, 24-hour single-use invites, atomic acceptance and capacity constraints.
Archived shared workspace and revoked both memberships on disconnect; personal data retained. No shared records migrate into subsequent relationships.
Replaced exposed calendar/Telegram entry points in multiuser mode with workspace-authorized APIs, optimistic revisions, typed validation, bounded request bodies, keyset pagination.
Added per-account saved theme/calendar preferences and profile names.
Added independent Telegram pairing, personal reminders/repeat count, event/shared accepted reminders, mood and partner reminder.
Account UI includes register/login/reset/verify/invite/accept/disconnect. Existing dashboard preserved. Removed legacy browser-local event import.
Reduced calendar and mood polling from every 12 seconds to every 60 seconds, paused in background.
Images/memories persistence did not exist in baseline and was not added.

## Tests executed locally
PASS tests/multiuser.test.mjs with 3 synthetic accounts, real SQLite, transactional D1 adapter, mocked email/Telegram.
Includes registration/unverified rejection/verification single-use, login/logout/session expiry, password reset/session revocation/replay, Solo isolation and private tasks, IDOR, shared events/acceptance/tasks/milestones, owner update/stale revision, preference isolation, invitation self/expired/replay/concurrent acceptance, disconnect data retention, CSRF, Telegram target privacy/duplicate suppression.
PASS TypeScript noEmit.
PASS production build.
PASS JavaScript syntax for remote test script.
PASS git diff --check.
Compiled output directory sizes approx 644 KiB client / 1.2 MiB server (uncompressed directory sizes, not initial page transfer).

## Not verified
Wrangler local runtime failed before serving with uv_interface_addresses Unknown system error 1. This is an environment limitation, not a passed runtime test.
No remote deploy or three-account test was executed from Work.
Windows PowerShell script not executed here (Linux environment).
Actual email verification/reset, actual Telegram delivery, iPhone browser UI, load tests and Workers CPU/memory limits require staging verification.
No Core Web Vitals measurements; no claim of production performance or zero bugs.
Email provider credentials absent; registration/reset return service-unavailable until MAIL_API_KEY and MAIL_FROM are configured.
Secrets for a dedicated staging Telegram bot must be provided independently.
Cron uses batches of 100 records. Large-account scheduling still requires load testing.
Account/authorization code is security-sensitive and requires further review before public production release.

## Deployment
deployment/INSTALL-STAGING.cmd invokes PowerShell. Reads only existing rooz-staging Worker settings and existing DB binding; checks D1 name rooz-staging. No resource-creation endpoints.
Exports staging D1 before migrations, applies only staging-migrations, deploys only fixed worker name. Sets minute cron and independent vars/secrets.
deployment/TEST-STAGING.cmd tests existing fixed URL with 3 user-controlled fresh test emails.
Remote account tests retain synthetic accounts and data in staging for review.
Resend sender/domain setup, subscription upgrades and production migration are not automated.
