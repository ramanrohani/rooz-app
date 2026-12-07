# Privacy Model (Rooz) — evidence-based draft

Date: 2026-12-07.

## Data classes (observed in code/docs)
- Account identifiers: email, name, user IDs, session identifiers.
- Sensitive personal data: period/cycle/journal-related records, private notes/tasks/calendar details (feature-dependent).
- Relationship data: couple/partner linkage and shared visibility rules.
- Integration metadata: Telegram linkage IDs, Google Calendar integration state/tokens metadata.

## Principles applied
- Default-private data; explicit sharing only where feature requires.
- Server-side authorization for all data access/mutations.
- Data minimization in logs/errors/artifacts.
- No real personal data in tests/CI artifacts/docs.

## Boundaries and controls
- Access control: user/session resolved server-side (`lib/multiuser-auth.ts`); data queries scoped by user/couple (`lib/multiuser-data.ts`).
- Secrets: env/Cloudflare/GitHub secrets; never committed (`.gitignore`, workflow secret usage).
- Transport/runtime: Cloudflare Worker HTTPS staging origin (`therealraman.shop`) per deployment config.
- Deletion/export: account-data export/delete flows and tests exist (`tests/account-data*.mjs`, `tests/account-deletion*.mjs`); independent deletion-ledger backup remains an operational requirement per issue #27 follow-up (not verified here).

## Prohibited handling
- No production data in dev/staging/CI without separately authorized sanitized process.
- No secrets/PII/health data in logs, analytics, crash reports, screenshots, or CI artifacts.
- No real external notifications from automated tests.

## Verification expectations
- Allowed+denied tests for partner/private data access.
- Session invalidation on logout/delete.
- Migration tests preserve integrity and do not expose data.
- Manual admin confirmation for backup/retention/deletion-ledger controls before enabling sensitive production flows.
