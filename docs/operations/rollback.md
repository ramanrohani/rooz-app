# Rollback Runbook

## Principle
Prefer forward fix first. Roll back only with explicit human approval and when target version is schema-compatible.

## Worker rollback
- Identify last known good SHA/version in Cloudflare deployments.
- Confirm no incompatible DB migration was applied after that version.
- Roll back Worker via approved Cloudflare/GitHub process.
- Verify `/health` revision and critical smoke flows.

## Database
- Do not roll back D1 by rolling back Worker.
- For migration incidents: use pre-recorded Time Travel bookmark / approved recovery procedure.
- If account-deletion ledger coverage cannot be proven, keep restored DB offline (per `deployment/STAGING-RELEASE.md`).

## Evidence to record
- Incident, decision maker, SHA/version, bookmark, commands/actions, verification result, user impact.
