CREATE TABLE IF NOT EXISTS mu_signup_codes(email TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, resend_after INTEGER NOT NULL, verified_hash TEXT, verified_until INTEGER);
CREATE INDEX IF NOT EXISTS mu_signup_codes_expires ON mu_signup_codes(expires);
CREATE TABLE IF NOT EXISTS mu_private_preferences(user_id TEXT PRIMARY KEY REFERENCES mu_users(id) ON DELETE CASCADE, gender TEXT, birth_date TEXT, period_tracker INTEGER NOT NULL DEFAULT 0 CHECK(period_tracker IN (0,1)));
