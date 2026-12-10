ALTER TABLE mu_notice_preferences ADD COLUMN next_digest_check INTEGER NOT NULL DEFAULT 0;
CREATE INDEX mu_notice_digest_due ON mu_notice_preferences(next_digest_check,user_id);
