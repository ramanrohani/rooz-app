-- Retain update IDs indefinitely: Telegram may retry an acknowledged update and
-- a replay must not create another calendar record after the draft is consumed.
CREATE TABLE IF NOT EXISTS mu_telegram_updates (
 update_id INTEGER PRIMARY KEY,
 status TEXT NOT NULL CHECK(status IN ('processing','retry','done')),
 owner TEXT NOT NULL,
 lease_until INTEGER NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 1,
 received_at INTEGER NOT NULL,
 completed_at INTEGER
);
