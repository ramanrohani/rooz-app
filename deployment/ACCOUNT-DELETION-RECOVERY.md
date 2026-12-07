# Roozama staging account-deletion recovery

Account deletion defaults to disabled. This procedure applies to an isolated staging restore with migration 0011. Keep staging traffic and scheduled jobs quiesced throughout a restore.

## Commit and retry behavior

Password and session validation, confirmation, receipt reservation, session and reset-token invalidation, Couple Mode suspension, and pausing Telegram and Google Calendar share one D1 batch. A pending receipt with next_attempt=-1 identifies a confirmed request awaiting purge. Cron retries that work independently of the user's session. The D1 purge and transfer of encrypted Google cleanup material run together after the independent ledger accepts the tombstone. Pending Google cleanup is bounded. Terminal outcomes awaiting confirmation in the ledger have lease_until=-1 and are retried without repeating a provider action.

The Worker writes a new ciphertext object under versions/ and conditionally publishes manifest.json using the ETag read with the manifest. A later writer can retry against the new ETag. An object written during an interrupted or losing write is outside the published manifest. Retain it under the same immutable prefix. Existing authenticated entries under tombstones/ remain readable.

## Storage and key custody

Before activation, verify these controls in staging:

- Keep the ledger bucket private and outside the D1 backup and rollback scope. Apply prefix retention locks to versions/ and any legacy tombstones/. Choose retention at least as long as the oldest D1 backup or export that could be restored. Keep manifest.json writable for conditional updates. Restrict bucket administration and access to lock and lifecycle rules. [Cloudflare R2 bucket locks](https://developers.cloudflare.com/r2/buckets/bucket-locks/)
- Back up authenticated manifests and all referenced encrypted objects to a separately administered, write-protected destination. Keep a monotonic, authenticated record of the accepted manifest's exact SHA-256 digest outside both D1 and the source bucket. Coverage must extend through the last accepted deletion before any restore. Compare against that independent checkpoint before trusting a primary-bucket export. A periodic backup alone can leave a gap, and a manifest MAC proves integrity but cannot establish freshness.
- Escrow DELETION_LEDGER_ENCRYPTION_KEY and all retained DELETION_LEDGER_DATA_KEYS under separate access controls from the bucket and D1 backups. Verify an escrow recovery by decrypting a copy of the ledger with provider traffic disabled.
- DELETION_LEDGER_ENCRYPTION_KEY is the stable identity and manifest authentication root. To rotate data encryption, prepend a fresh, distinct 32-byte key to the comma-separated DELETION_LEDGER_DATA_KEYS Worker secret. Existing ciphertext keeps its original key ID. Retain previous keys for all current records and retained backups that reference them. Deploy readers with the full key ring before resuming writes. Changing the root changes account tokens, so root replacement requires a separately reviewed migration with the original root available.
- If any required key is lost, recover the exact key from escrow and reverify the independent checkpoint and ciphertext. Keep the snapshot offline if escrow recovery fails. The ciphertext and pseudonymous account tokens cannot be recovered with replacement keys.

## Offline restore

1. Quiesce all staging writers and provider jobs. Keep the restored database offline. Apply the expected schema to the isolated copy, including 0011.
2. Select the latest trusted independent checkpoint covering every accepted deletion. Export manifest.json and its referenced versions/ and tombstones/ objects to a private local directory. Preserve the original bytes. Obtain the SHA-256 digest from the independent checkpoint record.
3. Load the escrowed ledger keys into the recovery process's environment and run:

~~~bash
node deployment/scrub-restored-staging-accounts.mjs \
  --isolated-staging-snapshot ./restored-staging.sqlite \
  --encrypted-ledger-dir ./ledger-snapshot \
  --checkpoint-sha256 "$TRUSTED_MANIFEST_SHA256"
~~~

4. Require zero resurrected accounts, zero remaining sessions, and a passing SQLite foreign-key check. Verify the preserved active-user count. The scrubber replays each match in a D1-compatible transaction, strips pending provider cleanup credentials, and makes no Google or Telegram calls. If verification fails at any point, keep the snapshot offline. Resolve any legacy unindexed tombstones against the source ledger before trusting a checkpoint.
5. Promote a verified snapshot only through the separately authorized staging release procedure.

The legacy JSON export path is available for pre-ledger records. It requires an independently established SHA-256 digest of the exact export and the same completeness verification. An empty or unauthenticated primary bucket listing cannot establish a restore checkpoint.
