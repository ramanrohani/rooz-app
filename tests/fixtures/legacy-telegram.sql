-- Test fixture for the legacy API, never part of the staging deployment.
CREATE TABLE telegram_accounts(user_id TEXT PRIMARY KEY,chat_id TEXT NOT NULL UNIQUE);
CREATE TABLE telegram_links(user_id TEXT PRIMARY KEY,token_hash TEXT NOT NULL UNIQUE,expires_at INTEGER NOT NULL);
CREATE TABLE telegram_deliveries(id TEXT PRIMARY KEY,sent_at INTEGER NOT NULL);
CREATE TABLE telegram_state(id INTEGER PRIMARY KEY,update_offset INTEGER NOT NULL DEFAULT 0,lease TEXT NOT NULL DEFAULT '',lease_until INTEGER NOT NULL DEFAULT 0);
INSERT INTO telegram_state(id) VALUES(1);
CREATE TABLE telegram_manual_limits(user_id TEXT PRIMARY KEY,sent_at INTEGER NOT NULL,claim TEXT NOT NULL);
CREATE TABLE user_moods(user_id TEXT PRIMARY KEY,mood TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE personal_tasks(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,title TEXT NOT NULL,remind_at TEXT NOT NULL,reminder_count INTEGER NOT NULL DEFAULT 0,interval_minutes INTEGER NOT NULL DEFAULT 60,done INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 1);
CREATE TABLE event_colors(event_id TEXT PRIMARY KEY,color TEXT NOT NULL);
