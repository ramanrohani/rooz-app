-- Additive Staging migration for Roozama bug reporting, feature requests, and admin triage.
-- All user-owned feedback rows cascade on user deletion so account deletion and D1 restore scrub them cleanly.

CREATE TABLE mu_feedback_reports (
 id TEXT PRIMARY KEY,
 reference TEXT NOT NULL UNIQUE,
 idempotency_key TEXT NOT NULL,
 user_id TEXT NOT NULL REFERENCES mu_users(id) ON DELETE CASCADE,
 category TEXT NOT NULL CHECK(category IN ('bug','visual','performance','feature','other')),
 title TEXT NOT NULL,
 description TEXT NOT NULL,
 reproduction_steps TEXT NOT NULL DEFAULT '',
 diagnostics_json TEXT,
 diagnostics_consent INTEGER NOT NULL DEFAULT 0 CHECK(diagnostics_consent IN (0,1)),
 status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','in_review','needs_info','in_progress','resolved','closed')),
 priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('low','medium','high','critical')),
 duplicate_of TEXT REFERENCES mu_feedback_reports(id) ON DELETE SET NULL,
 admin_response TEXT NOT NULL DEFAULT '',
 internal_notes TEXT NOT NULL DEFAULT '',
 github_issue_number INTEGER,
 github_issue_claimed_at INTEGER,
 github_issue_url TEXT NOT NULL DEFAULT '',
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 UNIQUE(user_id, idempotency_key)
);

CREATE INDEX mu_feedback_reports_user ON mu_feedback_reports(user_id, created_at DESC);
CREATE INDEX mu_feedback_reports_triage ON mu_feedback_reports(status, priority, created_at DESC);
CREATE INDEX mu_feedback_reports_expiry ON mu_feedback_reports(expires_at);

CREATE TABLE mu_feedback_attachments (
 id TEXT PRIMARY KEY,
 report_id TEXT NOT NULL REFERENCES mu_feedback_reports(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES mu_users(id) ON DELETE CASCADE,
 mime_type TEXT NOT NULL CHECK(mime_type IN ('image/png','image/jpeg','image/webp')),
 byte_size INTEGER NOT NULL CHECK(byte_size BETWEEN 1 AND 524288),
 sha256 TEXT NOT NULL,
 storage_key TEXT NOT NULL UNIQUE,
 blob_data BLOB NOT NULL CHECK(length(blob_data)=byte_size),
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL
);

CREATE INDEX mu_feedback_attachments_report ON mu_feedback_attachments(report_id);
CREATE INDEX mu_feedback_attachments_user ON mu_feedback_attachments(user_id);
CREATE INDEX mu_feedback_attachments_expiry ON mu_feedback_attachments(expires_at);

CREATE TABLE mu_feedback_audit_log (
 id TEXT PRIMARY KEY,
 report_id TEXT NOT NULL REFERENCES mu_feedback_reports(id) ON DELETE CASCADE,
 actor_hash TEXT NOT NULL,
 action TEXT NOT NULL,
 detail_json TEXT NOT NULL DEFAULT '{}',
 created_at INTEGER NOT NULL
);

CREATE INDEX mu_feedback_audit_log_report ON mu_feedback_audit_log(report_id, created_at DESC);

-- Reserve room for the rest of the application in the free-tier D1 database.
CREATE TABLE mu_feedback_attachment_budget (
 id INTEGER PRIMARY KEY CHECK(id=1),
 bytes_used INTEGER NOT NULL CHECK(bytes_used BETWEEN 0 AND 100663296)
);
INSERT INTO mu_feedback_attachment_budget VALUES(1,0);

CREATE TRIGGER mu_feedback_attachment_reserve
BEFORE INSERT ON mu_feedback_attachments
BEGIN
 SELECT CASE WHEN NOT EXISTS(
  SELECT 1 FROM mu_feedback_attachment_budget WHERE id=1 AND bytes_used+NEW.byte_size<=100663296
 ) THEN RAISE(ABORT, 'feedback attachment quota exceeded') END;
 UPDATE mu_feedback_attachment_budget SET bytes_used=bytes_used+NEW.byte_size WHERE id=1;
END;

CREATE TRIGGER mu_feedback_attachment_release
AFTER DELETE ON mu_feedback_attachments
BEGIN
 UPDATE mu_feedback_attachment_budget SET bytes_used=bytes_used-OLD.byte_size WHERE id=1;
END;
