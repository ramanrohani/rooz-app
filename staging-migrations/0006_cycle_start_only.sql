-- Staging only: existing records retain their original meaning and all private data.
ALTER TABLE mu_period_cycles ADD COLUMN start_only INTEGER NOT NULL DEFAULT 0 CHECK(start_only IN (0,1));
DROP INDEX mu_one_open_period;
-- A start-only observation has an estimated duration, not a confirmed end date.
CREATE UNIQUE INDEX mu_one_open_period ON mu_period_cycles(user_id) WHERE end_date='' AND start_only=0;
