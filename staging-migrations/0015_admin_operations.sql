ALTER TABLE mu_feedback_reports ADD COLUMN assigned_admin_id TEXT REFERENCES ops_admins(id) ON DELETE SET NULL;
ALTER TABLE mu_feedback_reports ADD COLUMN support_request INTEGER NOT NULL DEFAULT 0 CHECK(support_request IN (0,1));
CREATE INDEX ops_feedback_newest ON mu_feedback_reports(created_at DESC,id DESC);
CREATE INDEX ops_feedback_status ON mu_feedback_reports(status,created_at DESC,id DESC);
CREATE INDEX ops_feedback_category ON mu_feedback_reports(category,created_at DESC,id DESC);
CREATE INDEX ops_feedback_title ON mu_feedback_reports(title COLLATE NOCASE);
CREATE INDEX ops_feedback_reference ON mu_feedback_reports(reference COLLATE NOCASE);
CREATE INDEX ops_feedback_assigned ON mu_feedback_reports(assigned_admin_id,created_at DESC,id DESC);

CREATE TABLE ops_health_latest (
 service TEXT PRIMARY KEY,
 success_at INTEGER,
 failure_at INTEGER,
 latency_ms INTEGER,
 error_code TEXT
);
CREATE TABLE ops_health_daily (
 day INTEGER NOT NULL,
 service TEXT NOT NULL,
 samples INTEGER NOT NULL,
 failures INTEGER NOT NULL,
 PRIMARY KEY(day,service)
);
CREATE INDEX ops_health_by_service ON ops_health_daily(service,day);
