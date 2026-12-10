-- The projection stores source IDs only. Updating or deleting a record invalidates its schedule.
CREATE TABLE mu_notice_schedule(
 source TEXT PRIMARY KEY REFERENCES mu_records(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL,
 next_check INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX mu_notice_due ON mu_notice_schedule(next_check,source);
INSERT INTO mu_notice_schedule(source,revision) SELECT id,revision FROM mu_records WHERE kind IN ('events','personal_tasks');
CREATE TRIGGER mu_notice_source_insert AFTER INSERT ON mu_records WHEN NEW.kind IN ('events','personal_tasks')
BEGIN INSERT INTO mu_notice_schedule(source,revision) VALUES(NEW.id,NEW.revision); END;
CREATE TRIGGER mu_notice_source_update AFTER UPDATE OF body,revision,space_id ON mu_records WHEN NEW.kind IN ('events','personal_tasks')
BEGIN UPDATE mu_notice_schedule SET revision=NEW.revision,next_check=0 WHERE source=NEW.id; END;

CREATE TABLE mu_notice_preferences(
 user_id TEXT PRIMARY KEY REFERENCES mu_users(id) ON DELETE CASCADE,
 settings TEXT NOT NULL CHECK(json_valid(settings))
);
CREATE TABLE mu_notices(
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES mu_users(id) ON DELETE CASCADE,
 category TEXT NOT NULL,
 source TEXT REFERENCES mu_records(id) ON DELETE CASCADE,
 space TEXT REFERENCES mu_spaces(id) ON DELETE CASCADE,
 created INTEGER NOT NULL,
 seen INTEGER,
 expires INTEGER NOT NULL,
 in_app INTEGER NOT NULL DEFAULT 1 CHECK(in_app IN (0,1)),
 hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0,1))
);
CREATE INDEX mu_notice_history ON mu_notices(user_id,hidden,created DESC,id);
CREATE INDEX mu_notice_unread ON mu_notices(user_id,hidden,seen);
CREATE INDEX mu_notice_retention ON mu_notices(expires);
CREATE INDEX mu_notice_source ON mu_notices(source);
