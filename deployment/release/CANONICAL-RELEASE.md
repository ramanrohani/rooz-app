# Established canonical Staging: code-only limited release

The manual operation `canonical-staging-release` is separate from old Staging,
Production, and the pre/post-cutover evidence in CANONICAL-DEFERRED-STAGING.md.
It is independently disabled unless repository opt-in
`ROOZ_CANONICAL_RELEASES` equals `enabled`. Leave it disabled until the
prerequisites below are independently verified. A push never selects this operation.
Do not enable the legacy `ROOZ_MANAGED_RELEASES` switch for canonical releases;
legacy Staging release/rollback and the old manual deploy-cloudflare publisher
are blocked whenever canonical mode is enabled. The legacy read-only credential
and schema check remains available.
Production retains its own existing legacy guard.

The canonical operation uses the separate protected `staging-canonical` GitHub
Environment (exact protected source branch only, owner review, no admin bypass).
The policy job does not get environment credentials. The environment must contain
a distinct exact-Worker Editor token `ROOZ_CANONICAL_CF_TOKEN`, separate read-only
provider metadata `ROOZ_CANONICAL_CF_READ_TOKEN` and `ROOZ_CANONICAL_D1_READ_TOKEN`,
and a read-only private records token `RECORDS_READ_TOKEN`. The writer must have
no routes, D1, legacy Worker or Production authority; read credentials must have
no deployment/migration authority. Existing old Staging credentials must not be
repurposed. Repository metadata access `ROOZ_POLICY_METADATA_READ` is also required.

In the default `private-repository` custody mode, a **new, private, protected operational records repository** named
`ramanrohani/roozama-staging-release-records` must be provisioned and reviewed,
with a trusted non-bypassable independent reviewer and pinned numeric repository
identity. The environment sets `RELEASE_CONTROL_REPO_ID`,
`RELEASE_CONTROL_BRANCH`, and `RELEASE_APPROVAL_PUBLIC_KEY` (trusted Ed25519
public key). Existing synthetic-only release-checks records cannot authorize this
operation. Signer private keys and actual receipts are never committed here.

For each exact reviewed source/build, the private repository must hold
`approvals/staging/canonical-deferred-release/<source-sha>.json`, a canonical
JSON record plus Ed25519 signature, using the separate
`rooz-release/canonical-deferred/v1` format. The validator in
canonical-release-policy.mjs defines required fields. In particular:

* The private record contains the exact Worker and three DB identities that match
  the immutable public SHA-256 identity pin, previous active deployment/version,
  exact source and artifact (archive, tree, lockfile), signed live schema
  fingerprint, exact route and active binding fingerprints. It also binds the
  prior version and code-only rollback plan, old Worker/bot and production
  preservation evidence, exclusive writer evidence, terminal deletion witness,
  checkpoint and keyring/escrow scrub proofs. Digests bind real reviewed evidence
  in the private record store; do not sign placeholder digests or synthetic claims.
* Every DB has distinct immutable off-provider ciphertext and retention evidence,
  a provider bookmark, and an independently reread, decrypted offline SQLite
  restore with matching source/restored inventory, integrity and FK checks.
  The old migration backup producer is pinned to old Staging and does **not**
  produce valid canonical evidence. A bookmark alone is insufficient. No
  canonical backup producer is provisioned by this change.
* Canonical record lifetime is at most one hour. The encrypted backup must have
  been captured within 24 hours of signing and restored before signing. The
  independent reviewer must confirm no intervening unsafe schema/data or
  deletion drift, a preserved keyring and exclusive deployment writer. The
  controller does not export, read or modify user data to manufacture proof.
* Upload only a verified immutable CI build; preserve all runtime binding
  settings except the three coupled source SHA fields. No route or scheduler
  changes, no migration, no new key, no credential change. Verify old Worker and
  Production metadata and exact DB schemas before/after activation. Ambiguous
  writes are not retried.
* Full `/health` must remain HTTP 503, specifically
  `STAGING_INTEGRATION_NOT_CONFIGURED`, with all non-Google readiness flags true.
  The limited endpoint must independently report the exact reviewed revision,
  intentional deferred status, both integrations disabled, dedicated deletion
  proof ready, and no-store/noindex. A generic 503 or full 200 fails.
  Before and after activation, GET only `/api/telegram/webhook` must still
  return 405 from the old literal route, and GET only `/api/telegram/status`
  must return the exact configured=false/connected=false deferred 503 with
  no-store/noindex. No Telegram credential or actual message is sent.
  A successful result is **limited-runtime-verified**, not full health, provider
  readiness, actual mail delivery, or new terminal deletion witness.
* A failed activation/readiness stops the workflow and requires a separately
  reviewed code-only rollback to the signed prior version. Never restore a
  database or rotate a key as automatic rollback. This operation does not
  authorize automatic rollback or a cutover.

Canonical release also requires a successful exact protected-branch Actionlint
push run (including code-only commits); ordinary Staging and Production release
gates remain unchanged.

The selected operational record custody, reviews, exact scoped credentials, independent
encrypted restore and witness evidence must exist before enabling the new path.
Run the local synthetic suite with
`node --test tests/cicd-*.test.mjs`; its passing results cannot replace provider
or independent review evidence.


## Plan and review dependency

GitHub private protected branches are not available on an individual Free plan;
this strict operational record store therefore remains closed until the account
has the required protection capability (for example Pro, or Team for an
organization) and a trusted independent reviewer. The public source's required
CODEOWNER approval may not be replaced by self-review or by a mutable record.

The separate `protected-environment-secret` custody mode is supported by the
same controller but is **deliberately not armed**:

1. In an independently reviewed protected source PR, enroll the owner's
   Ed25519 SPKI DER SHA-256 fingerprint in `ENV_RECEIPT_SIGNER_SHA256`.
   It is currently `null`, which refuses the profile at the policy step before
   any Environment approval request or receipt access. Do not
   generate or store the signing private key in GitHub or this repository.
2. Set `ROOZ_CANONICAL_RECORD_MODE` only in the protected
   `staging-canonical` Environment to `protected-environment-secret`,
   with the corresponding public PEM in `RELEASE_APPROVAL_PUBLIC_KEY`.
   The separate read-only metadata token must be able to verify that exact
   Environment variable and secret metadata (not secret values). The default
   private-repository profile and its strict existing gate remain unchanged.
3. Privately assemble and sign the same canonical record with every required
   backup, witness, keyring, exact artifact/scope and prior active-version field,
   plus `recordMode: "protected-environment-secret"`,
   `releaseRunNumber` (the expected next monotonic run number of this exact
   workflow), and `releaseRunAttempt: 1`. Predict the next run number from the
   protected workflow's latest run; if another run consumes it, the receipt
   cannot be reused or edited: sign a fresh record for a new run and review it.
   The source and predecessor pins, one-hour lifetime, exact run number and
   first-attempt requirement prevent replay even if no upload took place.
4. Supply the exact signed JSON bytes (under 48 KB) only through protected
   Environment secret `ROOZ_CANONICAL_SIGNED_RECEIPT`. Dispatch
   `canonical-staging-release` with record mode
   `protected-environment-secret` and `canonical_receipt_digest` equal
   to SHA-256 of those exact UTF-8 bytes. The digest is non-secret; never
   publish the envelope or private backup evidence. Owner review is required
   before each environment job receives any injected secret.
5. The controller checks live Environment variable and secret metadata, live
   workflow run identity/number/attempt, enrolled signer fingerprint and
   exact dispatch digest at prepare, apply, and every release fence. The
   immutable anchor binds protected source SHA, digest, mode, exact run and
   secret revision metadata; changing either profile or secret requires a
   newly reviewed run. No receipts or key values appear in outputs/reports.

Free-plan profile still requires independent source reviewer, actual recovery
evidence, exact scoped tokens, and explicit owner approval. It is not a bypass
for missing private protection, health or any other gate. No real key,
fingerprint, secret or release authorization is supplied by this patch.

Cloudflare writer permissions remain individual-Worker Editor for the exact
canonical Worker only; metadata reads are separate, including individual
Workers Content Read-Only for the canonical version endpoint. Verify the
restricted Writer can access the asset upload session endpoint before any real
publication. If it cannot, stop and review; never broaden to account-wide
Workers Scripts Write just to get publication working.
