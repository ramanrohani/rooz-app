-- No foreign key: the receipt and recovery ledger must survive deletion of the account.
CREATE TABLE mu_account_deletions (
 user_id TEXT PRIMARY KEY,
 receipt_hash TEXT NOT NULL UNIQUE,
 deleted_at INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('pending','complete','manual_revoke')),
 access_token_enc TEXT NOT NULL DEFAULT '',
 refresh_token_enc TEXT NOT NULL DEFAULT '',
 channels TEXT NOT NULL DEFAULT '[]',
 attempts INTEGER NOT NULL DEFAULT 0,
 next_attempt INTEGER NOT NULL DEFAULT 0,
 lease_until INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX mu_account_deletions_due ON mu_account_deletions(state,next_attempt,lease_until);
