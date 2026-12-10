CREATE TABLE ops_campaigns(
 id TEXT PRIMARY KEY, name TEXT NOT NULL, content TEXT NOT NULL CHECK(json_valid(content)),
 state TEXT NOT NULL CHECK(state IN ('draft','scheduled','publishing','published','completed','cancelled','expired','failed')),
 revision INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL, updated INTEGER NOT NULL,
 publish_at INTEGER NOT NULL, expires INTEGER NOT NULL, estimate INTEGER NOT NULL DEFAULT 0,
 cursor TEXT NOT NULL DEFAULT '', archived INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX ops_campaign_queue ON ops_campaigns(state,publish_at,id);
CREATE INDEX ops_campaign_recent ON ops_campaigns(archived,created DESC);
CREATE TABLE ops_campaign_recipients(
 campaign TEXT NOT NULL REFERENCES ops_campaigns(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES mu_users(id) ON DELETE CASCADE,
 notice TEXT REFERENCES mu_notices(id) ON DELETE SET NULL,
 state TEXT NOT NULL DEFAULT 'offered' CHECK(state IN ('offered','accepted','dismissed')),
 event_id TEXT, viewed INTEGER,
 PRIMARY KEY(campaign,user_id)
);
CREATE INDEX ops_campaign_recipient_user ON ops_campaign_recipients(user_id,campaign);
CREATE UNIQUE INDEX ops_campaign_recipient_notice ON ops_campaign_recipients(notice);
ALTER TABLE mu_notices ADD COLUMN campaign TEXT REFERENCES ops_campaigns(id) ON DELETE CASCADE;
CREATE INDEX mu_notice_campaign ON mu_notices(campaign);

ALTER TABLE mu_notices ADD COLUMN push_allowed INTEGER NOT NULL DEFAULT 1 CHECK(push_allowed IN (0,1));
DROP TRIGGER mu_push_enqueue;
CREATE TRIGGER mu_push_enqueue AFTER INSERT ON mu_notices WHEN NEW.push_allowed=1 BEGIN
 INSERT INTO mu_push_jobs(notice,device,status,next_attempt)
 SELECT NEW.id,d.id,'pending',NEW.created FROM mu_push_devices d JOIN mu_notice_preferences p ON p.user_id=d.user_id
 WHERE d.user_id=NEW.user_id AND json_extract(p.settings,'$.push')=1;
END;

CREATE TABLE ops_campaign_images(
 campaign TEXT PRIMARY KEY REFERENCES ops_campaigns(id) ON DELETE CASCADE,
 mime TEXT NOT NULL CHECK(mime IN ('image/png','image/jpeg','image/webp')),
 data BLOB NOT NULL CHECK(length(data)<=131072)
);

ALTER TABLE ops_campaign_recipients ADD COLUMN telegram_status TEXT CHECK(telegram_status IN ('pending','claimed','accepted','failed','ambiguous','skipped'));
ALTER TABLE ops_campaign_recipients ADD COLUMN telegram_claimed INTEGER;
CREATE INDEX ops_campaign_telegram_due ON ops_campaign_recipients(telegram_status,telegram_claimed,campaign);
ALTER TABLE mu_push_jobs ADD COLUMN priority INTEGER NOT NULL DEFAULT 0;
CREATE INDEX mu_push_priority_due ON mu_push_jobs(status,priority,next_attempt);
DROP TRIGGER mu_push_enqueue;
CREATE TRIGGER mu_push_enqueue AFTER INSERT ON mu_notices WHEN NEW.push_allowed=1 BEGIN
 INSERT INTO mu_push_jobs(notice,device,status,next_attempt,priority)
 SELECT NEW.id,d.id,'pending',NEW.created,NEW.campaign IS NOT NULL FROM mu_push_devices d JOIN mu_notice_preferences p ON p.user_id=d.user_id
 WHERE d.user_id=NEW.user_id AND json_extract(p.settings,'$.push')=1;
END;
