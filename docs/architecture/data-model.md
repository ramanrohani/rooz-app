# Data Model (high level)

Source of truth: `db/schema.ts` and migrations in `drizzle/` / `staging-migrations/`.

## Main entities (observed)
- **mu_users / sessions / auth codes**: user identity, verification, password reset/signup codes, sessions.
- **Couple/connection data**: couple membership/invites/permissions for shared features.
- **Calendar/events/tasks/goals**: user-owned and shared items with revision/timestamps (see migrations/tests).
- **Cycle/period data**: private cycle tracking; optional sharing controls.
- **Telegram integration**: chat linkage/state/webhook-related records.
- **Google Calendar integration**: OAuth/token/sync state records (encrypted token material as designed).
- **Account deletion records**: deletion/tombstone/ledger-related migration (`0011_account_deletion.sql`).

## Data integrity rules
- Use migrations for schema changes; never edit applied migrations.
- Enforce ownership/couple authorization in server code before reads/writes.
- Prefer explicit foreign keys/indexes/unique constraints in migrations where supported.
- Treat deletion/export flows as privacy-critical and auditable.

## Verification
- `tests/migrations.test.mjs` / `tests/cycle-migration.test.mjs`
- migration smoke workflow applies `staging-migrations/*.sql` to disposable SQLite.
