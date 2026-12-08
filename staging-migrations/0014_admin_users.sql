CREATE TABLE ops_user_state (
 user_id TEXT PRIMARY KEY REFERENCES mu_users(id) ON DELETE CASCADE,
 registered_at INTEGER,
 last_active_at INTEGER,
 suspended INTEGER NOT NULL DEFAULT 0 CHECK(suspended IN (0,1))
);
INSERT INTO ops_user_state(user_id) SELECT id FROM mu_users;
CREATE INDEX ops_user_registered ON ops_user_state(COALESCE(registered_at,0),user_id);
CREATE INDEX ops_user_activity ON ops_user_state(COALESCE(last_active_at,0),user_id);
CREATE INDEX ops_user_status ON ops_user_state(suspended,user_id);
CREATE INDEX ops_user_id_prefix ON mu_users(id COLLATE NOCASE);
CREATE INDEX ops_user_name ON mu_users(name COLLATE NOCASE,id);
CREATE INDEX ops_user_email ON mu_users(email COLLATE NOCASE,id);

CREATE TABLE ops_registrations (
 day INTEGER PRIMARY KEY,
 registrations INTEGER NOT NULL
);
CREATE TABLE ops_population (
 id INTEGER PRIMARY KEY CHECK(id=1),
 measured_at INTEGER NOT NULL,
 total INTEGER NOT NULL,
 verified INTEGER NOT NULL,
 couple INTEGER NOT NULL,
 telegram INTEGER NOT NULL,
 google INTEGER NOT NULL
);
CREATE TABLE ops_collection (
 name TEXT PRIMARY KEY,
 started_at INTEGER NOT NULL
);
INSERT INTO ops_collection VALUES('registrations',CAST(strftime('%s','now') AS INTEGER)*1000);
CREATE TRIGGER ops_registration AFTER INSERT ON mu_users
BEGIN
 INSERT INTO ops_user_state(user_id,registered_at) VALUES(NEW.id,CAST(strftime('%s','now') AS INTEGER)*1000);
 INSERT INTO ops_registrations VALUES(CAST(strftime('%s','now') AS INTEGER)/86400,1)
 ON CONFLICT(day) DO UPDATE SET registrations=registrations+1;
END;
CREATE TRIGGER ops_suspended_sessions BEFORE INSERT ON mu_sessions
WHEN EXISTS(SELECT 1 FROM ops_user_state WHERE user_id=NEW.user_id AND suspended=1)
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER ops_suspend_revoke AFTER UPDATE OF suspended ON ops_user_state
WHEN NEW.suspended=1
BEGIN
 DELETE FROM mu_sessions WHERE user_id=NEW.user_id;
 UPDATE mu_telegram SET link_hash=NULL,link_expires=NULL WHERE user_id=NEW.user_id;
END;
