CREATE TABLE IF NOT EXISTS mu_telegram_drafts(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES mu_users(id), chat_id TEXT NOT NULL, body TEXT NOT NULL, shared INTEGER NOT NULL DEFAULT 0 CHECK(shared IN (0,1)), expires INTEGER NOT NULL, editing INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS mu_telegram_drafts_expiry ON mu_telegram_drafts(expires);
