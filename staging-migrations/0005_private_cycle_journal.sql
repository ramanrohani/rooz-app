ALTER TABLE mu_period_cycles ADD COLUMN note TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX mu_one_open_period ON mu_period_cycles(user_id) WHERE end_date='';
CREATE TABLE mu_cycle_days (
 user_id TEXT NOT NULL REFERENCES mu_users(id) ON DELETE CASCADE,
 day TEXT NOT NULL, symptoms TEXT NOT NULL, mood TEXT NOT NULL, PRIMARY KEY(user_id,day)
);
