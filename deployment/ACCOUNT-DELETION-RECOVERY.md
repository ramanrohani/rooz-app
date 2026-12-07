# Roozama Staging — Account Deletion Recovery & Independent Ledger Runbook

This runbook documents the fail-closed D1 backup restoration procedure and the Cloudflare infrastructure required before enabling account deletion in Staging (`rooz-staging`).

## Safety invariants

- **Account deletion remains disabled by default** (`ACCOUNT_DELETION_ENABLED` must be omitted or `"false"` until the owner explicitly approves activation).
- **Ledger-first commit**: `/api/account/delete` refuses to run unless `ACCOUNT_DELETION_ENABLED === "true"`, the independent encrypted ledger store (`DELETION_LEDGER_BUCKET`) is bound, and `DELETION_LEDGER_ENCRYPTION_KEY` is valid and distinct from `GOOGLE_TOKEN_ENCRYPTION_KEY`. If persisting the encrypted tombstone fails, D1 deletion does not proceed.
- **No PII in the ledger**: tombstones use a non-reversible `accountToken = HMAC-SHA256(hkdf(masterKey, "account-token"), userId)` and AES-256-GCM encrypted minimal recovery metadata. No passwords, emails, OAuth tokens, or raw user IDs are stored in the ledger.
- **Fail closed on restore**: if the ledger is unavailable, the key is wrong, a tombstone is missing, or the manifest/ciphertext fails authentication, restoration aborts and the database must stay offline.

---

## Required Cloudflare Infrastructure (Not Yet Provisioned)

Do not assume these resources exist. Provision them in the Staging Cloudflare account only with owner approval:

### 1. Independent R2 Bucket for the Deletion Ledger

Create a dedicated R2 bucket outside D1 and outside D1 backup/Time Travel rollback scope:

```bash
npx wrangler r2 bucket create rooz-staging-deletion-ledger
```

Recommended bucket controls:
- Keep the bucket private (no public access / no custom domain).
- Restrict Worker IAM / API token permissions so normal application code only reads/writes tombstones and never deletes objects.
- Enable R2 Object Lock / retention or periodic cross-account backup of the encrypted bucket if supported on the Cloudflare plan.

### 2. Dedicated Encryption Key Secret

Generate a 32-byte (256-bit) cryptographically random key **separate from `GOOGLE_TOKEN_ENCRYPTION_KEY`** and store it as a Cloudflare Worker secret (and in the owner's offline password manager / KMS for disaster recovery):

```bash
# Generate 32-byte hex key locally (do not commit or log):
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"

# Set as Staging Worker secret:
npx wrangler secret put DELETION_LEDGER_ENCRYPTION_KEY --config deployment/wrangler.staging.json
```

### 3. Wrangler Staging Configuration (After Bucket Provisioning & Owner Approval)

Add the R2 binding to `deployment/wrangler.staging.json`:

```json
"r2_buckets": [
  {
    "binding": "DELETION_LEDGER_BUCKET",
    "bucket_name": "rooz-staging-deletion-ledger"
  }
]
```

And add `"DELETION_LEDGER_ENCRYPTION_KEY"` to `secrets.required` in `deployment/wrangler.staging.json`, updating `deployment/check-staging.mjs` to require that exact bucket binding and secret.

Keep `"ACCOUNT_DELETION_ENABLED": "false"` (or unset) until:
1. Migration `0011_account_deletion.sql` has been explicitly approved and applied to `rooz-staging`.
2. `rooz-staging-deletion-ledger` and `DELETION_LEDGER_ENCRYPTION_KEY` are provisioned and verified via `/health` (`deletionLedgerReady: true`).
3. An isolated backup-and-restore drill has passed.
4. The owner explicitly approves setting `ACCOUNT_DELETION_ENABLED = "true"`.

---

## Documented D1 Backup Restoration Procedure (Fail-Closed)

Never restore an older D1 backup directly onto a live Worker serving normal users.

### Step 1: Keep the application unavailable to normal users

Set `MAINTENANCE_MODE=true` on `rooz-staging` (which returns `503` with `Retry-After: 300` for all user/API routes, returns `503 STAGING_MAINTENANCE_MODE` on `/health`, and pauses all Cron jobs).

### Step 2: Restore the selected D1 backup to an isolated offline copy

Restore the chosen D1 Time Travel bookmark or SQLite backup into an isolated offline SQLite file (e.g. `restored-staging.sqlite`) without exposing it to live traffic. Ensure schema migration `0011_account_deletion.sql` is present on the restored snapshot.

### Step 3: Load the independent encrypted deletion ledger

Download the `manifest.json` and `tombstones/*.json` objects from `rooz-staging-deletion-ledger` into a local read-only directory (e.g. `./ledger-snapshot/`).

### Step 4: Authenticate the ledger, reapply tombstones, and invalidate all sessions

Run the recovery scrubber with `DELETION_LEDGER_ENCRYPTION_KEY` in the environment (never as a CLI argument):

```bash
DELETION_LEDGER_ENCRYPTION_KEY="<secret-from-kms>" \
node deployment/scrub-restored-staging-accounts.mjs \
  --isolated-staging-snapshot ./restored-staging.sqlite \
  --encrypted-ledger-dir ./ledger-snapshot
```

What the scrubber enforces:
1. Authenticates `manifest.json` HMAC-SHA256 using HKDF-derived `macKey`.
2. Verifies every indexed tombstone exists, matches its SHA-256 digest, and decrypts with AES-256-GCM + AAD (`roozama-deletion-ledger:v1:<accountToken>:<objectKey>`).
3. Recovers any validly encrypted & AAD-bound crash-orphaned tombstones; fails closed on any tampered, forged, corrupted, or missing object.
4. Matches non-reversible `accountToken`s against all candidate user IDs in the restored database and replays full atomic account deletion (without calling Google or Telegram).
5. **Invalidates all restored sessions** (`DELETE FROM mu_sessions`).
6. Verifies `resurrectedAccounts === 0`, `remainingSessions === 0`, and `PRAGMA foreign_key_check === ok`.

### Step 5: Verify before re-enabling access

Before removing maintenance mode, confirm all of the following on the scrubbed snapshot:
- Deleted accounts have zero rows in `mu_users`, `mu_sessions`, `mu_members`, `mu_records`, `mu_gcal_connections`, `mu_telegram` and cannot authenticate.
- All restored sessions are invalidated (`SELECT count(*) FROM mu_sessions` = `0`).
- Deleted accounts cannot access old personal data or Couple Mode data.
- Active users and their independent/valid data remain intact (`preservedActiveUsers` matches expected count).
- `PRAGMA foreign_key_check` returns zero violations.

### Step 6: Re-enable application access

Only after every verification above succeeds:
1. Promote/import the verified scrubbed database into `rooz-staging`.
2. Disable `MAINTENANCE_MODE` (`MAINTENANCE_MODE=false`).
3. Verify `/health` returns `200`.

If any step fails or the ledger cannot be verified, **abort and keep `MAINTENANCE_MODE=true`**.
