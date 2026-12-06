-- Staging only. Additive schema for Google Calendar OAuth, encrypted tokens,
-- calendar selection, durable event mappings, outbox, and push watch channels.
CREATE TABLE IF NOT EXISTS mu_gcal_oauth_states (
 state_hash TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES mu_users(id) ON DELETE CASCADE,
 session_hash TEXT NOT NULL,
 code_verifier_enc TEXT NOT NULL,
 redirect_uri TEXT NOT NULL,
 reconnect INTEGER NOT NULL DEFAULT 0,
 expires_at INTEGER NOT NULL,
 created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS mu_gcal_oauth_states_user ON mu_gcal_oauth_states(user_id, expires_at);

CREATE TABLE IF NOT EXISTS mu_gcal_connections (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL UNIQUE REFERENCES mu_users(id) ON DELETE CASCADE,
 google_account_email TEXT NOT NULL DEFAULT '',
 google_account_label TEXT NOT NULL DEFAULT '',
 access_token_enc TEXT NOT NULL,
 refresh_token_enc TEXT NOT NULL,
 token_expires_at INTEGER NOT NULL,
 granted_scopes TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'connected' CHECK(status IN ('connected','reauth_required','error','disconnected')),
 status_reason TEXT NOT NULL DEFAULT '',
 sync_mode TEXT NOT NULL DEFAULT 'import_only' CHECK(sync_mode IN ('import_only','export_only','two_way')),
 sync_enabled INTEGER NOT NULL DEFAULT 0,
 auto_sync INTEGER NOT NULL DEFAULT 0,
 export_calendar_id TEXT,
 export_goal_sessions INTEGER NOT NULL DEFAULT 0,
 refresh_lock_owner TEXT,
 refresh_lock_until INTEGER NOT NULL DEFAULT 0,
 sync_lock_owner TEXT,
 sync_lock_until INTEGER NOT NULL DEFAULT 0,
 last_sync_at INTEGER,
 last_error_code TEXT NOT NULL DEFAULT '',
 last_error_message TEXT NOT NULL DEFAULT '',
 last_error_at INTEGER,
 connected_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS mu_gcal_connections_auto ON mu_gcal_connections(status, auto_sync, sync_enabled);

CREATE TABLE IF NOT EXISTS mu_gcal_calendars (
 connection_id TEXT NOT NULL REFERENCES mu_gcal_connections(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES mu_users(id) ON DELETE CASCADE,
 calendar_id TEXT NOT NULL,
 summary TEXT NOT NULL,
 time_zone TEXT NOT NULL DEFAULT 'Asia/Tehran',
 access_role TEXT NOT NULL,
 is_primary INTEGER NOT NULL DEFAULT 0,
 is_writable INTEGER NOT NULL DEFAULT 0,
 background_color TEXT NOT NULL DEFAULT '#AFCBE6',
 selected_import INTEGER NOT NULL DEFAULT 0,
 sync_token TEXT,
 last_synced_at INTEGER,
 remote_deleted INTEGER NOT NULL DEFAULT 0,
 updated_at INTEGER NOT NULL,
 PRIMARY KEY (connection_id, calendar_id)
);
CREATE INDEX IF NOT EXISTS mu_gcal_calendars_user ON mu_gcal_calendars(user_id, selected_import);

CREATE TABLE IF NOT EXISTS mu_gcal_event_mappings (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES mu_users(id) ON DELETE CASCADE,
 connection_id TEXT NOT NULL REFERENCES mu_gcal_connections(id) ON DELETE CASCADE,
 rooz_record_kind TEXT NOT NULL DEFAULT 'events' CHECK(rooz_record_kind IN ('events','goal_session')),
 rooz_event_id TEXT NOT NULL,
 google_calendar_id TEXT NOT NULL,
 google_event_id TEXT NOT NULL,
 recurring_event_id TEXT NOT NULL DEFAULT '',
 original_start_time TEXT NOT NULL DEFAULT '',
 source_provider TEXT NOT NULL CHECK(source_provider IN ('google','roozama')),
 etag TEXT NOT NULL DEFAULT '',
 google_updated TEXT NOT NULL DEFAULT '',
 last_synced_rooz_revision INTEGER NOT NULL DEFAULT 0,
 last_synced_hash TEXT NOT NULL DEFAULT '',
 sync_state TEXT NOT NULL DEFAULT 'synced' CHECK(sync_state IN ('synced','pending_export','pending_delete','conflict','error','deleted')),
 deletion_state TEXT NOT NULL DEFAULT 'active' CHECK(deletion_state IN ('active','deleted_local','deleted_remote','deleted_both')),
 conflict_data TEXT,
 last_synced_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 UNIQUE(connection_id, google_calendar_id, google_event_id),
 UNIQUE(connection_id, rooz_record_kind, rooz_event_id)
);
CREATE INDEX IF NOT EXISTS mu_gcal_mappings_user ON mu_gcal_event_mappings(user_id, sync_state);
CREATE INDEX IF NOT EXISTS mu_gcal_mappings_rooz ON mu_gcal_event_mappings(rooz_record_kind, rooz_event_id);

CREATE TABLE IF NOT EXISTS mu_gcal_outbox (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES mu_users(id) ON DELETE CASCADE,
 connection_id TEXT NOT NULL REFERENCES mu_gcal_connections(id) ON DELETE CASCADE,
 rooz_record_kind TEXT NOT NULL CHECK(rooz_record_kind IN ('events','goal_session')),
 rooz_event_id TEXT NOT NULL,
 operation TEXT NOT NULL CHECK(operation IN ('upsert','delete')),
 target_calendar_id TEXT NOT NULL,
 payload TEXT NOT NULL,
 idempotency_key TEXT NOT NULL UNIQUE,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','done','failed','cancelled')),
 attempts INTEGER NOT NULL DEFAULT 0,
 next_attempt_at INTEGER NOT NULL,
 lease_owner TEXT,
 lease_until INTEGER NOT NULL DEFAULT 0,
 last_error TEXT NOT NULL DEFAULT '',
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS mu_gcal_outbox_due ON mu_gcal_outbox(status, next_attempt_at);
CREATE INDEX IF NOT EXISTS mu_gcal_outbox_conn ON mu_gcal_outbox(connection_id, status);

CREATE TABLE IF NOT EXISTS mu_gcal_watch_channels (
 channel_id TEXT PRIMARY KEY,
 connection_id TEXT NOT NULL REFERENCES mu_gcal_connections(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES mu_users(id) ON DELETE CASCADE,
 calendar_id TEXT NOT NULL,
 resource_id TEXT NOT NULL DEFAULT '',
 token_hash TEXT NOT NULL,
 expiration INTEGER NOT NULL,
 last_message_number INTEGER NOT NULL DEFAULT 0,
 dirty INTEGER NOT NULL DEFAULT 0,
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','stopped','expired','error')),
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 UNIQUE(connection_id, calendar_id)
);
CREATE INDEX IF NOT EXISTS mu_gcal_watch_exp ON mu_gcal_watch_channels(status, expiration);
