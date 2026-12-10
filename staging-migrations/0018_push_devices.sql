CREATE TABLE mu_push_devices(
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES mu_users(id) ON DELETE CASCADE,
 session_hash TEXT NOT NULL REFERENCES mu_sessions(hash) ON DELETE CASCADE,
 endpoint_hash TEXT NOT NULL UNIQUE, endpoint_enc TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX mu_push_owner ON mu_push_devices(user_id,created);
CREATE INDEX mu_push_session ON mu_push_devices(session_hash);
CREATE TABLE mu_push_jobs(
 notice TEXT NOT NULL REFERENCES mu_notices(id) ON DELETE CASCADE,
 device TEXT NOT NULL REFERENCES mu_push_devices(id) ON DELETE CASCADE,
 status TEXT NOT NULL CHECK(status IN ('pending','claimed','accepted','failed','ambiguous','skipped')),
 attempts INTEGER NOT NULL DEFAULT 0, next_attempt INTEGER NOT NULL,
 PRIMARY KEY(notice,device)
);
CREATE INDEX mu_push_due ON mu_push_jobs(status,next_attempt);
CREATE INDEX mu_push_device ON mu_push_jobs(device);
CREATE TRIGGER mu_push_enqueue AFTER INSERT ON mu_notices BEGIN
 INSERT INTO mu_push_jobs(notice,device,status,next_attempt)
 SELECT NEW.id,d.id,'pending',NEW.created FROM mu_push_devices d JOIN mu_notice_preferences p ON p.user_id=d.user_id
 WHERE d.user_id=NEW.user_id AND json_extract(p.settings,'$.push')=1;
END;

CREATE TRIGGER mu_push_source_changed AFTER UPDATE OF body,revision,space_id ON mu_records
BEGIN
 UPDATE mu_push_jobs SET status='skipped' WHERE status IN ('pending','claimed','accepted','ambiguous')
 AND notice IN (SELECT id FROM mu_notices WHERE source=NEW.id);
END;
