# Disaster Recovery (staging-focused)

## Known controls
- D1 Time Travel and migration bookmarks (see `deployment/STAGING-RELEASE.md`, `deployment/staging-migrate-0011.mjs`).
- Staging release/migration scripts record identity/readiness checks.

## Recovery prerequisites
- Fresh bookmark before migration/write.
- Independent encrypted deletion-ledger backup when account deletion is enabled.
- Restore drills only in isolated environment with no live credentials.

## RPO/RTO
Not verified. Define after measured backup/restore drill evidence.

## DR drill checklist
- Restore to isolated DB/snapshot.
- Apply schema/migrations as needed.
- Run scrub/consistency checks.
- Verify no deleted-account resurrection.
- Document timing/results/gaps.
