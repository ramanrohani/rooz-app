# Backup before a Staging schema change

**Publishing or rolling back Worker code never applies a D1 migration or restores a database.** The apex calendar, Production auth Worker and isolated fresh holder are not migration targets. This procedure accepts only the three existing IDs in `deployment/wrangler.staging.json`. A receipt is necessary evidence, **not** a migration authorization or an assertion that any hosted backup has been performed.

## Required separation

1. Get explicit approval for the exact target and SQL plan; separately obtain approval for a bounded maintenance window before a real export (D1 export can temporarily block queries). Disable **all** Staging writers including cron, bot/provider jobs and other maintenance tools for the entire window. If exclusive access cannot be verified, do not start. Code-release runners must never receive a D1 Write token. There is no unattended migration workflow.
2. On the designated protected workstation, use a short-lived Cloudflare export token scoped as narrowly as available. Official D1 `/export` requires **D1 Write**, even though this tool never modifies user tables. Never reuse a production/deployment token. Set `ROOZ_D1_EXPORT_TOKEN` using the workstation's credential manager, never on a command line or in an artifact.
3. Supply the owner's **existing** approved `age` public recipient via `ROOZ_BACKUP_AGE_RECIPIENT`. Independently recover its associated identity from protected escrow for the drill. Keep the identity, application key ring, Ed25519 signing key and ciphertext under separate access controls. No helper creates, resets, rotates or changes any owner key. The fresh holder escrow cannot be used as proof for these three DBs.
4. Use a private operator parent directory (`0700`, outside all repository/cache/artifact roots) and trusted, pinned installations of Node, Git, Python 3 with SQLite and the [official age CLI](https://github.com/FiloSottile/age). Use encrypted storage and encrypted/disabled swap, a sanitized environment and a non-shared host. The helper only accepts built-in age recipients and probes CLI acceptance before contacting Cloudflare. Use the pinned protected repository revision; do not run code from an untrusted PR with any credentials.
5. Protect `ROOZ_BACKUP_VERIFY_KEY` (Ed25519 public SPKI PEM) and `ROOZ_MIGRATION_PLAN_SHA256` via an independently owner-controlled approval context. Do not trust a SHA/key/approval submitted with a receipt, from a dispatch input, or from the candidate checkout itself. Obtain the candidate 40-hex SHA, repository and unique `<run_id>:<attempt>` from the authorized release controller and bind them to the approval. The gate does not mint one-time authorizations. The issuer/controlled runner must maintain an atomic consumed-state log if a write path is separately commissioned.

## Capture (only after authorization, not on GitHub Actions)

Set `GITHUB_REPOSITORY=ramanrohani/rooz-app`, `ROOZ_RELEASE_TARGET=rooz-staging`, `ROOZ_RELEASE_SHA`, `ROOZ_RELEASE_RUN_ID`, `ROOZ_PRIVATE_BACKUP_PARENT` and `ROOZ_EXCLUSIVE_MAINTENANCE=CONFIRMED-ALL-WRITERS-QUIESCED` after the operator has actually established maintenance. Do not print other environment variables.

~~~sh
node deployment/release/backup-producer.mjs --owner-authorized-staging-export
~~~

The collector checks the candidate config and all three live database names/UUIDs, obtains a distinct **Time Travel bookmark** for each via the bookmark endpoint, and uses Cloudflare's asynchronous [D1 export protocol](https://developers.cloudflare.com/api/d1/methods/export/) with continuous polling. The presigned URL stays in memory. It never receives the API bearer header, and redirects are refused. Only full schema-and-data downloads through a recognized HTTPS Cloudflare R2 hostname are accepted. A change to that contract must be reviewed; do not bypass the check. Logical SQL streams directly into age. Before/after checks compare the migration ledger and the user schema/row-count inventory. These checks alone do **not** guarantee the absence of writes; maintain the exclusive freeze. The default hard limit is 128 MiB of SQL per DB; larger or unsupported schemas fail closed.

It creates `DB.sql.age`, `DELETION_LEDGER_DB.sql.age`, `DELETION_CHECKPOINT_DB.sql.age` and (only upon full success) private `capture.json` in a new subdirectory. A partial directory is never a backup receipt. Keep all outputs private; none belong in Git, GitHub Actions, ordinary logs, or the release summary.

## Immutable custody and actual offline recovery

1. The owner deposits the three ciphertexts in an **independent off-provider, versioned, retention-locked store**. Keep app/witness backup histories distinct. Retain both witnesses at least as long as the oldest app snapshot. Record exact immutable version identifiers in protected custody records, not names such as “latest.” Copy the SHA-256 of each custody record and the capture manifest into the independently controlled audit log. This repository deliberately does not pick, configure or upload data to a third-party store.
2. On a clean isolated verifier with no network, reread the exact immutable versions into a new `0700` directory, with the expected fixed filenames and `0600` modes. Do not use the collector's original local copies. Set `ROOZ_OFFLINE_RESTORED_PARENT`, `ROOZ_EXPECTED_CAPTURE_SHA256` (from the independent log) and `ROOZ_OFFLINE_AGE_IDENTITY` (path to the previously escrowed identity). Then run:
   ~~~sh
   python3 -B deployment/release/backup-restore.py --verify-immutable-reread
   ~~~
   The helper checks every ciphertext hash, requires successful authenticated age decryption, matches the exact original SQL bytes, rebuilds each DB in separate in-memory SQLite, checks integrity and foreign keys, and compares all user-schema definitions, table counts and ordered applied migration names with the source capture. It writes only private `restore.json`. The helper does not itself verify the remote store's access/retention policy: the independent verifier must check and attest to those facts.
3. Separately rehearse protected application-key recovery and deletion privacy on a **disposable offline copy** as required by [ACCOUNT-DELETION-RECOVERY.md](../ACCOUNT-DELETION-RECOVERY.md). Verify the independent last accepted manifest/checkpoint, full retained application key ring, replay/scrub outcomes including sessions and deleted private rows. Never restore either live witness to a prior state. If a rehearsal needs schema 0011, prepare only the sandbox copy. Bind the redacted successful evidence to this capture in `deletion-recovery-proof.json`, `0600`; retain it outside CI. Its contract is `kind: "rooz.d1.deletion-recovery.v1"`, `worker`, `account`, `sha`, `run`, `captureSha256`, `checkpointSha256`, `databaseIds` and `cipherSha256` (both arrays in DB/ledger/checkpoint order), `completedAt` (UTC ISO timestamp inside the window), `privateDrillAuditSha256` (the retained private audit hash), `networkDisabled`, `originalKeyRingVerified`, `authenticatedManifestAndAllVersionsVerified` and `activeAccountCountPreserved` (all true), plus numerical zero for `resurrectedAccounts`, `remainingSessions`, `deletedPrivateRowsRemaining`, `foreignKeyViolations`. These are operator-verified results, not a template to sign without performing the drill. If the old environment lacks verifiable escrow/checkpoint, stop; a bookmark, signed unchecked assertion or an unrelated fresh database is not a substitute.
4. The protected independent verifier builds `custody.json` (`0600`) with these exact fields:
   - `kind: "rooz.d1.owner-custody.v1"`, `captureSha256`, `repository`, `sha`, `worker`, `run`, `plan` (ordered filenames only).
   - `immutableVersions`: three objects ordered DB, ledger, checkpoint, each with `binding`, `id`, `cipherSha256`, `versionRecordSha256` from verified immutable custody records.
   - `unchangedExclusiveMaintenance`, `recoveredOriginalAgeIdentityFromEscrow`, `recoveredAllOriginalApplicationKeysFromEscrow`: true only for operations actually witnessed.
   - `independentAuthenticatedCheckpointSha256`, `completedDeletionScrubProofSha256`: independently verified checkpoint and exact private scrub evidence hashes.
5. The protected verifier sets the approved `ROOZ_MIGRATION_PLAN_SHA256`, `ROOZ_BACKUP_VERIFY_KEY` and release context. Calculate the plan digest for review with `planDigest(orderedNames)` exported by `backup-gate.mjs`: SHA-256 of UTF-8 compact JSON `[exactCoreUUID, [[filename, reviewedSqlSha256], ...]]`. Do not derive approval from an incoming signed receipt.
   ~~~sh
   node deployment/release/backup-attest.mjs prepare
   ~~~
   Review private evidence before signing. Sign the **exact raw bytes** of `receipt.payload` with the pre-enrolled offline Ed25519 signer and save the raw 64-byte signature to `receipt.sig` with mode `0600`. The private signing key never enters these scripts or CI. Then:
   ~~~sh
   node deployment/release/backup-attest.mjs seal
   ~~~
6. A protected verifier with no D1 credentials can verify the sealed `receipt.json` by setting `ROOZ_BACKUP_RECEIPT` to its private file path, in addition to the above protected release context:
   ~~~sh
   node deployment/release/backup-gate.mjs verify
   ~~~
   It rejects edited/missing config or SQL, incorrect IDs, mismatched or replayed-run identity, stale/future receipts, noncontiguous or backward history, missing immutable storage/escrow/restore evidence and altered SQL/plan. The entire capture → verification → execution window is **15 minutes**. If exceeded, require a new complete capture and proof; do not extend receipt dates or change the clock. Signing is an assertion by the trusted independent verifier, not cryptographic proof of physical custody by itself.

## Boundary on actual migrations

The initial reviewed allowlist is the original core-only 0011 and 0012 SQL digests. They are acceptable only as the next unapplied prefix; no reapplication, witness schema change, arbitrary path, 0009 catch-up, 0022, or database downgrade is supported. Historical Staging may have intentionally deferred Telegram migration 0009. New migrations require an explicit reviewed extension. If the three source DBs are already ahead of these legacy files, this gate **does not offer a dummy writable plan**.

**No helper above applies a migration.** If a future explicitly approved controlled executor is added, it must hold the continuous all-writer freeze, atomically consume the exact run/attempt, freshly compare all three target IDs/ledger prefixes to the signed capture, revalidate the SQL **bytes** and expiry just before the first write, isolate the exact forward plan, verify post-state, and retain a bounded, private audit record. Do not fall back to a broad `wrangler d1 migrations apply`. A failed migration never authorizes automatic Time Travel or witness restores. A code rollback must prove compatibility with the live schema and does not use this procedure to reverse data.

[Provider Time Travel semantics](https://developers.cloudflare.com/d1/reference/time-travel/) · [D1 import/export restrictions](https://developers.cloudflare.com/d1/best-practices/import-export-data/)

The legacy PowerShell cycle-apply entry point refuses immediately without reading credentials or contacting Cloudflare. The 0011/0012 planner still supports `node deployment/staging-migrate-0011.mjs --check` with a read-only token: it uses explicit SELECTs rather than Wrangler's migration list (which can initialize a table). The optional `--verify-backup-for-plan` also compares the signed proof against **all three** freshly read migration ledgers, exact plan and expiry. The former apply switch fails before any provider call. These launchers cannot verify a durable reservation across concurrent app/cron writers, so neither is allowed to write; supplying even a valid receipt does not unlock them.

For a reproducible no-provider rehearsal on a disposable workstation with official `age` and `age-keygen` on PATH, run `node deployment/release/backup-smoke.mjs --synthetic`. It generates temporary fixture-only keys, mocks all D1 transport, runs the actual age binary and SQLite restores, and exercises receipt preparation, signing/verification, sealing and the public CLI gate. Its retention and deletion-scrub attestations are synthetic; it is **not** proof of live storage, escrow or privacy recovery.
