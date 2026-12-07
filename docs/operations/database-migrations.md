# Database Migrations Runbook

## Scope
Rooz uses D1/SQLite migrations in `drizzle/` and `staging-migrations/` (current staging sequence includes `0011_account_deletion.sql`). Schema source: `db/schema.ts` (`drizzle.config.ts`).

## Safe lifecycle
1. Schema change + migration generation/review (SQL reviewed in PR).
2. Local/disposable DB migration test (`tests/migrations.test.mjs`, relevant scripts).
3. Staging preflight/readiness check (no write) with authorized credentials.
4. Fresh recovery bookmark before any remote write.
5. Apply migration to staging only via approved workflow/operator path.
6. Post-migration verification (`/health` flags, targeted smoke tests).
7. Production migration only with explicit human approval, backup/recovery evidence, and rollback plan.

## Commands/evidence
```sh
npm run db:generate   # after schema changes; inspect generated SQL
npm run test -- tests/migrations.test.mjs
node deployment/staging-migrate-0011.mjs --check
```

## Rules
- No destructive migration without explicit approval and tested recovery.
- Do not assume Worker rollback rolls back D1.
- Use expand/contract for risky changes.
- Never run unreviewed SQL against production.
- Keep migration evidence (SHA, bookmark, operator, result) in protected release log/issue.
