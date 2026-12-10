-- Backfill and project deadline and anniversary sources through the indexed schedule.
INSERT INTO mu_notice_schedule(source,revision) SELECT id,revision FROM mu_records WHERE kind IN ('tasks','milestones');
CREATE TRIGGER mu_notice_planner_insert AFTER INSERT ON mu_records WHEN NEW.kind IN ('tasks','milestones')
BEGIN INSERT INTO mu_notice_schedule(source,revision) VALUES(NEW.id,NEW.revision); END;
CREATE TRIGGER mu_notice_planner_update AFTER UPDATE OF body,revision,space_id ON mu_records WHEN NEW.kind IN ('tasks','milestones')
BEGIN UPDATE mu_notice_schedule SET revision=NEW.revision,next_check=0 WHERE source=NEW.id; END;

ALTER TABLE mu_notices ADD COLUMN goal_session TEXT REFERENCES mu_goal_sessions(id) ON DELETE CASCADE;
CREATE INDEX mu_notice_goal_session ON mu_notices(goal_session);
CREATE TRIGGER mu_notice_goal_rescheduled AFTER UPDATE OF date,start,status ON mu_goal_sessions
WHEN OLD.date<>NEW.date OR OLD.start<>NEW.start OR NEW.status<>'scheduled'
BEGIN DELETE FROM mu_notices WHERE goal_session=NEW.id; END;
CREATE INDEX mu_sessions_expiry ON mu_sessions(expires);

CREATE TRIGGER mu_notice_goal_inactive AFTER UPDATE OF status,reminders,space_id ON mu_goals
WHEN NEW.status<>'active' OR NEW.reminders=0 OR NEW.space_id<>OLD.space_id
BEGIN DELETE FROM mu_notices WHERE goal_session IN (SELECT id FROM mu_goal_sessions WHERE goal_id=NEW.id); END;
