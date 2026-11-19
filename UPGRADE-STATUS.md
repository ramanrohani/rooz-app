# Rooz multi-user staging — checkpoint
## Completed
- Audited existing source. Vinext / React, D1, internal two-account authentication and Telegram scheduled polling.
- Original source preserved separately with SHA256. No live data exported or copied.
- New independent Git repository and feature/multiuser-staging branch.
- Removed inherited Sites project identity and production deployment scripts/configuration from development checkout.
- Staging-only configuration and configuration guard added. No remote resources created.

## Findings
- members.slot has a two-user CHECK and UNIQUE constraint. Auth identities hardcode Raman/Baran.
- Calendar reads scan global events, tasks, milestones, comments. All need workspace-scoped authorization.
- Telegram hardcodes the second user and reads global moods. Requires membership-based recipient resolution.
- Two polling requests every 12 seconds. Replace with scoped incremental sync and visibility-aware polling after authorization changes.
- Photos/memories persistence does not exist in audited source. Offline shell/PWA exists; offline private mutations are not supported.
- Existing production database identifiers/secrets are not available here. Cloudflare CLI reports not authenticated.
- Email verification/reset require a selected sending provider and independent staging credentials. No email provider exists in source.

## Required next work
Auth, verification and reset flows, opaque database sessions, rate limits and CSRF.
New staging schema with users, permanent personal workspace and optional couple memberships.
Tenant-scope every existing API, Telegram operation and storage/cache key.
Atomic invitation acceptance with uniqueness constraints. On disconnect archive couple workspace, revoke both memberships and all pending invites; retain personal data. Shared retention policy must be visible before confirmation.
Preserve UI, add registration/recovery/invitation screens.
Automatic authorization, concurrency, auth, CRUD and migration tests.
Deploy exclusively to an independently provisioned staging D1/Worker after account access exists.
Verify with three synthetic accounts, including actual email and Telegram flows.
No staging URL exists yet. Not ready for production.

## Safety
Do not use production database bindings, routes, secrets, or deployment scripts.
Do not run production migrations or deploy to raman.life.
check-staging.mjs intentionally rejects placeholder D1 identity.
No production deploy, migration, DNS change or real-user transfer was performed.
Source backup contains no node_modules, runtime state or environment-secret files.
