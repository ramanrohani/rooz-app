CREATE TABLE ops_admins (
 id TEXT PRIMARY KEY,
 handle TEXT NOT NULL UNIQUE,
 role TEXT NOT NULL CHECK(role IN ('super','support','read')),
 password_hash TEXT NOT NULL,
 totp_envelope TEXT NOT NULL,
 last_step INTEGER NOT NULL DEFAULT -1,
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 created_at INTEGER NOT NULL
);
CREATE TABLE ops_sessions (
 hash TEXT PRIMARY KEY,
 admin_id TEXT NOT NULL REFERENCES ops_admins(id) ON DELETE CASCADE,
 authenticated_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 idle_until INTEGER NOT NULL
);
CREATE INDEX ops_sessions_admin ON ops_sessions(admin_id);
CREATE INDEX ops_sessions_expiry ON ops_sessions(expires_at);
CREATE TABLE ops_limits (
 key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX ops_limits_expiry ON ops_limits(expires_at);
CREATE TABLE ops_audit (
 event_id INTEGER PRIMARY KEY AUTOINCREMENT,
 actor_id TEXT,
 action TEXT NOT NULL,
 target_id TEXT,
 happened_at INTEGER NOT NULL,
 outcome TEXT NOT NULL CHECK(outcome IN ('ok','denied','failed','attempted'))
);
CREATE INDEX ops_audit_expiry ON ops_audit(happened_at);
CREATE TRIGGER ops_audit_immutable BEFORE UPDATE ON ops_audit
BEGIN SELECT RAISE(ABORT,'audit is append-only'); END;
CREATE TRIGGER ops_audit_retain BEFORE DELETE ON ops_audit
WHEN OLD.happened_at > (CAST(strftime('%s','now') AS INTEGER)*1000-31536000000)
BEGIN SELECT RAISE(ABORT,'audit retention'); END;
CREATE TRIGGER ops_admin_invalidate AFTER UPDATE OF role,enabled,password_hash,totp_envelope ON ops_admins
BEGIN DELETE FROM ops_sessions WHERE admin_id=NEW.id; END;
CREATE TRIGGER ops_admin_last_super BEFORE UPDATE OF role,enabled ON ops_admins
WHEN OLD.role='super' AND OLD.enabled=1 AND (NEW.role<>'super' OR NEW.enabled=0)
 AND NOT EXISTS(SELECT 1 FROM ops_admins WHERE id<>OLD.id AND role='super' AND enabled=1)
BEGIN SELECT RAISE(ABORT,'last super admin'); END;
