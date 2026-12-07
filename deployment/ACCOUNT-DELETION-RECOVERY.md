# Roozama staging account-deletion recovery

Account deletion defaults to disabled. This procedure applies to an isolated staging restore with migration 0011. Keep staging traffic and scheduled jobs quiesced throughout a restore.

## Commit and retry behavior

Password and session validation, confirmation, receipt reservation, session and reset-token invalidation, Couple Mode suspension, and pausing Telegram and Google Calendar share one D1 batch. A pending receipt with next_attempt=-1 identifies a confirmed request awaiting purge. Cron retries that work independently of the user's session. The D1 purge and transfer of encrypted Google cleanup material run together after the independent ledger accepts the tombstone. Pending Google cleanup is bounded. Terminal outcomes awaiting confirmation in the ledger have lease_until=-1 and are retried without repeating a provider action.

Staging uses `DELETION_LEDGER_DB` and `DELETION_CHECKPOINT_DB`, distinct from each other and from `DB`. The Worker writes immutable encrypted versions to both databases, stages a verified snapshot in the ledger database, and appends the next authenticated checkpoint with a single conditional SQL write in the checkpoint database. The primary ledger records the highest witnessed checkpoint. Recovery may advance a lagging witness with verified history. An older or divergent checkpoint fails closed. D1 triggers reject ordinary object and checkpoint updates and deletes.

## Storage and key custody

Before activation, verify these controls in staging:

- Keep both D1 databases private and outside application D1 backup and rollback scope. Apply only `deletion-ledger-migrations/0001_deletion_ledger.sql` to either dedicated database. Restrict write access to the Staging Worker and the approved provisioning operator. Do not Time Travel either ledger database during an application restore.
- The checkpoint database contains its own encrypted object copies and append-only authenticated manifest history. Keep an external, access-controlled record of the last accepted manifest SHA-256 for disaster recovery. Back up both databases separately from the app and use retention at least as long as the oldest app backup. One backend, one Cloudflare account, and one local DPAPI profile cannot independently cover account compromise or operator/workstation loss.
- D1 Free has per-database and daily read/write limits. The adapter fails closed once a manifest would exceed 512 KiB. Monitor storage growth and D1 errors. Immutable historical snapshots consume storage as deletions accumulate. Review capacity and retain every checkpoint needed by the recovery policy before any archival change.
- Escrow DELETION_LEDGER_ENCRYPTION_KEY and all retained DELETION_LEDGER_DATA_KEYS under separate access controls from the bucket and D1 backups. Verify an escrow recovery by decrypting a copy of the ledger with provider traffic disabled.
- DELETION_LEDGER_ENCRYPTION_KEY is the stable identity and manifest authentication root. To rotate data encryption, prepend a fresh, distinct 32-byte key to the comma-separated DELETION_LEDGER_DATA_KEYS Worker secret. Existing ciphertext keeps its original key ID. Retain previous keys for all current records and retained backups that reference them. Deploy readers with the full key ring before resuming writes. Changing the root changes account tokens, so root replacement requires a separately reviewed migration with the original root available.
- If any required key is lost, recover the exact key from escrow and reverify the independent checkpoint and ciphertext. Keep the snapshot offline if escrow recovery fails. The ciphertext and pseudonymous account tokens cannot be recovered with replacement keys.

## Offline restore

1. Quiesce all staging writers and provider jobs. Keep the restored database offline. Apply the expected schema to the isolated copy, including 0011.
2. Select the latest trusted independent checkpoint covering every accepted deletion. Export the authenticated checkpoint as manifest.json and its referenced versions/ and tombstones/ rows from the independent D1 backup to a protected local directory. Preserve the original bytes. Obtain the SHA-256 digest from the independent checkpoint record.
3. Load the escrowed ledger keys into the recovery process's environment and run:

~~~bash
node deployment/scrub-restored-staging-accounts.mjs \
  --isolated-staging-snapshot ./restored-staging.sqlite \
  --encrypted-ledger-dir ./ledger-snapshot \
  --checkpoint-sha256 "$TRUSTED_MANIFEST_SHA256"
~~~

4. Require zero resurrected accounts, zero remaining sessions, and a passing SQLite foreign-key check. Verify the preserved active-user count. The scrubber replays each match in a D1-compatible transaction, strips pending provider cleanup credentials, and makes no Google or Telegram calls. If verification fails at any point, keep the snapshot offline. Resolve any legacy unindexed tombstones against the source ledger before trusting a checkpoint. Confirm no deleted feedback attachment bytes or account rows remain in the restored database.
5. Promote a verified snapshot only through the separately authorized staging release procedure.

The legacy JSON export path is available for pre-ledger records. It requires an independently established SHA-256 digest of the exact export and the same completeness verification. An empty or unauthenticated source-ledger listing cannot establish a restore checkpoint.

The operator-only `node deployment/drill-staging-d1.mjs --authorized-disposable-cloudflare-drill` uses three pinned disposable databases. It executes application routes with real Cloudflare bindings and invokes D1 Time Travel on the disposable application database only.
