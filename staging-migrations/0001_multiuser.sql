PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS mu_users(id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,name TEXT NOT NULL,password TEXT NOT NULL,verified INTEGER NOT NULL DEFAULT 0,available_start TEXT NOT NULL DEFAULT '06:00',available_end TEXT NOT NULL DEFAULT '23:59',free_until TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS mu_sessions(hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES mu_users(id),expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS mu_session_user ON mu_sessions(user_id);
CREATE TABLE IF NOT EXISTS mu_tokens(hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES mu_users(id),kind TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mu_limits(key TEXT PRIMARY KEY,count INTEGER NOT NULL,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mu_spaces(id TEXT PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN ('solo','couple')),active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS mu_members(user_id TEXT NOT NULL REFERENCES mu_users(id),space_id TEXT NOT NULL REFERENCES mu_spaces(id),kind TEXT NOT NULL CHECK(kind IN ('solo','couple')),PRIMARY KEY(user_id,space_id));
CREATE UNIQUE INDEX IF NOT EXISTS mu_one_membership ON mu_members(user_id,kind);
CREATE TABLE IF NOT EXISTS mu_invites(hash TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES mu_users(id),expires INTEGER NOT NULL,accepted_by TEXT,space_id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS mu_records(id TEXT PRIMARY KEY,space_id TEXT NOT NULL REFERENCES mu_spaces(id),owner_id TEXT NOT NULL REFERENCES mu_users(id),kind TEXT NOT NULL,body TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,updated INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS mu_records_scope ON mu_records(space_id,kind,updated,id);
CREATE TABLE IF NOT EXISTS mu_telegram(user_id TEXT PRIMARY KEY REFERENCES mu_users(id),chat_id TEXT UNIQUE,link_hash TEXT UNIQUE,link_expires INTEGER);
CREATE TABLE IF NOT EXISTS mu_deliveries(id TEXT PRIMARY KEY,sent_at INTEGER NOT NULL);
CREATE TRIGGER IF NOT EXISTS mu_couple_capacity BEFORE INSERT ON mu_members WHEN NEW.kind='couple'
BEGIN
 SELECT CASE WHEN (SELECT COUNT(*) FROM mu_members WHERE space_id=NEW.space_id)>=2 THEN RAISE(ABORT,'couple full') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM mu_spaces WHERE id=NEW.space_id AND active=1 AND kind='couple') THEN RAISE(ABORT,'inactive space') END;
END;
