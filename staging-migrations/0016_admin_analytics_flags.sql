CREATE TABLE ops_analytics_consent (
 user_id TEXT PRIMARY KEY REFERENCES mu_users(id) ON DELETE CASCADE,
 granted_at INTEGER NOT NULL
);
CREATE TABLE ops_activity (
 day INTEGER NOT NULL,
 user_id TEXT NOT NULL REFERENCES mu_users(id) ON DELETE CASCADE,
 features INTEGER NOT NULL CHECK(features BETWEEN 0 AND 127),
 PRIMARY KEY(day,user_id)
);
CREATE INDEX ops_activity_user ON ops_activity(user_id,day);
CREATE TABLE ops_analytics_daily (
 day INTEGER PRIMARY KEY,
 daily INTEGER NOT NULL,
 weekly INTEGER NOT NULL,
 monthly INTEGER NOT NULL,
 calendar INTEGER NOT NULL,
 personal_tasks INTEGER NOT NULL,
 shared_tasks INTEGER NOT NULL,
 smart_goals INTEGER NOT NULL,
 quick_add INTEGER NOT NULL,
 themes INTEGER NOT NULL,
 pwa INTEGER NOT NULL,
 d7_cohort INTEGER NOT NULL,
 d7_returned INTEGER NOT NULL
);
INSERT INTO ops_collection VALUES('activity',CAST(strftime('%s','now') AS INTEGER)*1000);

CREATE TABLE ops_flags (
 name TEXT NOT NULL,
 scope TEXT NOT NULL CHECK(scope IN ('global','staging')),
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 updated_at INTEGER NOT NULL,
 PRIMARY KEY(name,scope)
);
CREATE TABLE ops_entitlements (
 user_id TEXT NOT NULL REFERENCES mu_users(id) ON DELETE CASCADE,
 entitlement TEXT NOT NULL CHECK(entitlement='premium'),
 expires_at INTEGER,
 PRIMARY KEY(user_id,entitlement)
);
