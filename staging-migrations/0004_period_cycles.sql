-- Staging only. Health records are owned by one account and never stored in shared spaces.
CREATE TABLE IF NOT EXISTS mu_period_cycles (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES mu_users(id) ON DELETE CASCADE,
 start_date TEXT NOT NULL,
 end_date TEXT NOT NULL,
 flow TEXT NOT NULL DEFAULT '',
 symptoms TEXT NOT NULL DEFAULT '[]',
 mood TEXT NOT NULL DEFAULT '',
 created_at INTEGER NOT NULL,
 UNIQUE(user_id,start_date)
);
CREATE INDEX IF NOT EXISTS mu_period_cycles_owner_date ON mu_period_cycles(user_id,start_date DESC);
CREATE TABLE IF NOT EXISTS mu_cycle_settings (
 user_id TEXT PRIMARY KEY REFERENCES mu_users(id) ON DELETE CASCADE,
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
 show_dots INTEGER NOT NULL DEFAULT 1 CHECK(show_dots IN (0,1)),
 cycle_length INTEGER NOT NULL DEFAULT 28 CHECK(cycle_length BETWEEN 21 AND 45),
 period_length INTEGER NOT NULL DEFAULT 5 CHECK(period_length BETWEEN 1 AND 10)
);
