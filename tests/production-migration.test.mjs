import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
 initTargetSchema,
 runUnifiedMigration,
 sha256File,
} from '../scripts/production-migration/migrate.mjs';

function cleanupDir(dir) {
 try {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
 } catch {
  // Windows may briefly hold a closed SQLite file handle in %TEMP%.
 }
}

function createLegacyFixture(dbPath) {
 const db = new DatabaseSync(dbPath);
 db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE members (
   id TEXT PRIMARY KEY NOT NULL, slot INTEGER NOT NULL UNIQUE, name TEXT NOT NULL,
   email TEXT NOT NULL, available_start TEXT NOT NULL DEFAULT '09:00',
   available_end TEXT NOT NULL DEFAULT '22:00', free_until TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE events (
   id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL REFERENCES members(id),
   title TEXT NOT NULL, date TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL,
   category TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', visibility TEXT NOT NULL DEFAULT 'details',
   shared INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 1,
   repeat_rule TEXT NOT NULL DEFAULT 'none', repeat_until TEXT NOT NULL DEFAULT '',
   reminder_minutes INTEGER NOT NULL DEFAULT 15, invitation_status TEXT NOT NULL DEFAULT 'none',
   proposed_date TEXT NOT NULL DEFAULT '', proposed_start TEXT NOT NULL DEFAULT '',
   proposed_end TEXT NOT NULL DEFAULT '', proposal_by TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE event_colors (event_id TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE, color TEXT NOT NULL);
  CREATE TABLE tasks (
   id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL,
   created_by TEXT NOT NULL REFERENCES members(id), assignee TEXT NOT NULL REFERENCES members(id),
   due TEXT NOT NULL DEFAULT '', done INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE personal_tasks (
   id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, title TEXT NOT NULL,
   remind_at TEXT NOT NULL DEFAULT '', reminder_count INTEGER NOT NULL DEFAULT 0,
   interval_minutes INTEGER NOT NULL DEFAULT 60, done INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE comments (
   id TEXT PRIMARY KEY NOT NULL, event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
   owner_id TEXT NOT NULL REFERENCES members(id), body TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE TABLE milestones (
   id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL, date TEXT NOT NULL,
   calendar TEXT NOT NULL DEFAULT 'persian', annual INTEGER NOT NULL DEFAULT 1,
   owner_id TEXT NOT NULL REFERENCES members(id)
  );
  CREATE TABLE user_moods (user_id TEXT PRIMARY KEY, mood TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE telegram_accounts (user_id TEXT PRIMARY KEY, chat_id TEXT NOT NULL UNIQUE);
  CREATE TABLE telegram_deliveries (id TEXT PRIMARY KEY, sent_at INTEGER NOT NULL);
 `);

 db.prepare("INSERT INTO members VALUES('internal:raman',1,'Alex','raman@users.raman.life','08:30','22:30','')").run();
 db.prepare("INSERT INTO members VALUES('internal:baran',2,'Sara','baran@users.raman.life','09:00','23:00','')").run();

 // Legacy-only event with color + proposal fields
 db.prepare("INSERT INTO events VALUES('leg-ev-1','internal:raman','Legacy Dinner','2026-11-20','19:00','21:00','personal','Secret private note','details',1,2,'none','',15,'proposed','2026-11-21','20:00','22:00','internal:baran')").run();
 db.prepare("INSERT INTO event_colors VALUES('leg-ev-1','#FFAA88')").run();

 // Independent event with SAME title and date as a Staging event (different ID -> MUST NOT be deduplicated!)
 db.prepare("INSERT INTO events VALUES('leg-ev-same-title','internal:raman','Daily Standup','2026-12-01','10:00','10:30','work','','details',0,1,'daily','2026-12-31',10,'none','','','','')").run();

 // Identical logical event (same ID + owner + content as Staging -> deduplicated)
 db.prepare("INSERT INTO events VALUES('shared-ev-dup','internal:raman','Dentist','2026-12-05','14:00','15:00','health','','busy',0,1,'none','',15,'none','','','','')").run();

 // Divergent logical event (same ID + owner, higher revision in legacy -> conflict logged, higher rev wins)
 db.prepare("INSERT INTO events VALUES('shared-ev-conflict','internal:raman','Updated Meeting','2026-12-06','15:00','16:00','work','Newer legacy notes','details',0,4,'none','',15,'none','','','','')").run();

 // Cross-user ID collision (same ID as another user's Staging event -> MUST remap, never overwrite!)
 db.prepare("INSERT INTO events VALUES('collide-ev-id','internal:baran','Baran Private Event','2026-12-07','11:00','12:00','personal','','busy',0,1,'none','',15,'none','','','','')").run();

 db.prepare("INSERT INTO tasks VALUES('leg-task-1','Buy groceries','internal:raman','internal:baran','2026-12-10',0,1)").run();
 db.prepare("INSERT INTO personal_tasks VALUES('leg-pt-1','internal:raman','Call bank','',0,60,0,1)").run();
 db.prepare("INSERT INTO comments VALUES('leg-cmt-1','leg-ev-1','internal:baran','Sounds great!','2026-11-19T10:00:00Z')").run();
 db.prepare("INSERT INTO milestones VALUES('leg-ms-1','Anniversary','2026-05-01','persian',1,'internal:raman')").run();
 db.prepare("INSERT INTO user_moods VALUES('internal:raman','خوشحالم','2026-11-25T10:00:00Z')").run();
 db.prepare("INSERT INTO telegram_accounts VALUES('internal:raman','111222333')").run();
 db.prepare("INSERT INTO telegram_deliveries VALUES('old-delivery-1',1700000000000)").run();

 db.close();
}

function createStagingFixture(dbPath, { coupleRevoked = false } = {}) {
 const db = new DatabaseSync(dbPath);
 initTargetSchema(db);
 const now = Date.UTC(2026, 11, 10, 12, 0, 0);

 // 1. Legitimate verified couple users (matching legacy via identityMap)
 db.prepare("INSERT INTO mu_users VALUES('stg-u1','alex.real@domain.ir','Alex','scrypt:salt1:hash1',1,'07:00','23:00','')").run();
 db.prepare("INSERT INTO mu_users VALUES('stg-u2','sara.real@domain.ir','Sara','scrypt:salt2:hash2',1,'08:00','22:00','')").run();
 // 2. Legitimate solo Staging-only user
 db.prepare("INSERT INTO mu_users VALUES('stg-u3','mina.real@domain.ir','Mina','scrypt:salt3:hash3',1,'06:00','23:59','')").run();
 // 3. Confirmed synthetic user (must be excluded!)
 db.prepare("INSERT INTO mu_users VALUES('stg-synth','smoke-1@example.test','Smoke','scrypt:s:h',1,'06:00','23:59','')").run();
 // 4. Ambiguous test-like user (must be flagged for owner review, not silently dropped!)
 db.prepare("INSERT INTO mu_users VALUES('stg-ambig','test-check@domain.ir','Test','scrypt:s:h',1,'06:00','23:59','')").run();
 // 5. Deleted user tombstone (must NEVER be resurrected!)
 db.prepare("INSERT INTO mu_account_deletions(user_id,receipt_hash,deleted_at,state,access_token_enc,refresh_token_enc,channels,attempts,next_attempt,lease_until) VALUES('stg-deleted','rcpt-hash-1',?,'complete','enc-access','enc-refresh','[{\"id\":\"ch1\"}]',1,0,0)").run(now - 5000);

 // Spaces & Memberships
 db.prepare("INSERT INTO mu_spaces VALUES('solo-u1','solo',1)").run();
 db.prepare("INSERT INTO mu_spaces VALUES('solo-u2','solo',1)").run();
 db.prepare("INSERT INTO mu_spaces VALUES('solo-u3','solo',1)").run();
 db.prepare("INSERT INTO mu_spaces VALUES('solo-synth','solo',1)").run();
 db.prepare("INSERT INTO mu_spaces VALUES('solo-ambig','solo',1)").run();
 db.prepare('INSERT INTO mu_spaces VALUES(?,?,?)').run('couple-12', 'couple', coupleRevoked ? 0 : 1);

 db.prepare("INSERT INTO mu_members VALUES('stg-u1','solo-u1','solo')").run();
 db.prepare("INSERT INTO mu_members VALUES('stg-u2','solo-u2','solo')").run();
 db.prepare("INSERT INTO mu_members VALUES('stg-u3','solo-u3','solo')").run();
 db.prepare("INSERT INTO mu_members VALUES('stg-synth','solo-synth','solo')").run();
 db.prepare("INSERT INTO mu_members VALUES('stg-ambig','solo-ambig','solo')").run();
 if (!coupleRevoked) {
  db.prepare("INSERT INTO mu_members VALUES('stg-u1','couple-12','couple')").run();
  db.prepare("INSERT INTO mu_members VALUES('stg-u2','couple-12','couple')").run();
 } else {
  // Archived shared records by both users inside couple-12 so revoked pair is detectable
  db.prepare("INSERT INTO mu_records VALUES('arch-1','couple-12','stg-u1','events',?,1,?)").run(JSON.stringify({ title: 'Old shared 1', date: '2026-11-01', start: '10:00', end: '11:00' }), now);
  db.prepare("INSERT INTO mu_records VALUES('arch-2','couple-12','stg-u2','events',?,1,?)").run(JSON.stringify({ title: 'Old shared 2', date: '2026-11-02', start: '10:00', end: '11:00' }), now);
 }

 // Staging records
 db.prepare("INSERT INTO mu_records VALUES('stg-ev-same-title','solo-u1','stg-u1','events',?,1,?)").run(
  JSON.stringify({ title: 'Daily Standup', date: '2026-12-01', start: '10:00', end: '10:30', category: 'work', color: '#ACC8B0', notes: '', visibility: 'details', shared: 0, repeat_rule: 'daily', repeat_until: '2026-12-31', reminder_minutes: 10, invitation_status: 'none' }),
  now
 );
 db.prepare("INSERT INTO mu_records VALUES('shared-ev-dup','solo-u1','stg-u1','events',?,1,?)").run(
  JSON.stringify({ title: 'Dentist', date: '2026-12-05', start: '14:00', end: '15:00', category: 'health', color: '#ACC8B0', notes: '', visibility: 'busy', shared: 0, repeat_rule: 'none', repeat_until: '', reminder_minutes: 15, invitation_status: 'none' }),
  now
 );
 db.prepare("INSERT INTO mu_records VALUES('shared-ev-conflict','solo-u1','stg-u1','events',?,2,?)").run(
  JSON.stringify({ title: 'Older Meeting', date: '2026-12-06', start: '15:00', end: '16:00', category: 'work', color: '#ACC8B0', notes: 'Older staging notes', visibility: 'details', shared: 0, repeat_rule: 'none', repeat_until: '', reminder_minutes: 15, invitation_status: 'none' }),
  now
 );
 db.prepare("INSERT INTO mu_records VALUES('collide-ev-id','solo-u3','stg-u3','events',?,1,?)").run(
  JSON.stringify({ title: 'Mina Private Event', date: '2026-12-07', start: '09:00', end: '10:00', category: 'personal' }),
  now
 );
 // Synthetic user's record (must be excluded)
 db.prepare("INSERT INTO mu_records VALUES('synth-ev-1','solo-synth','stg-synth','events',?,1,?)").run(JSON.stringify({ title: 'Synth' }), now);
 // Ephemeral offline_key (must NOT be migrated across domains)
 db.prepare("INSERT INTO mu_records VALUES('offline:stg-u1','solo-u1','stg-u1','offline_key',?,1,?)").run(JSON.stringify({ key: 'secret-offline-key' }), now);

 // Smart Goal + Cycle Tracker + Google Calendar + Session + Telegram
 db.prepare("INSERT INTO mu_goals VALUES('goal-1','stg-u1','solo-u1','Read Book','📚','#ACC8B0','minute',300,'2026-12-01','2026-12-31','weekly',30,'medium','suggested','active','[0,1,2,3,4,5,6]','09:00','21:00','[]',180,15,0,1,?,?,'[]')").run(now, now);
 db.prepare("INSERT INTO mu_goal_sessions VALUES('gs-1','goal-1','2026-12-12','10:00','10:30','scheduled','manual','stg-u1',1,?)").run(now);
 db.prepare("INSERT INTO mu_goal_progress VALUES('gp-1','goal-1','stg-u1',30,?,'manual','gs-1',?)").run(now, now);

 db.prepare("INSERT INTO mu_private_preferences VALUES('stg-u2','female','1996-01-01',1)").run();
 db.prepare("INSERT INTO mu_period_cycles(id,user_id,start_date,end_date,flow,symptoms,mood,created_at,note,start_only) VALUES('cyc-1','stg-u2','2026-12-01','2026-12-05','medium','[]','calm',?,'Sensitive health note',0)").run(now);
 db.prepare("INSERT INTO mu_cycle_settings(user_id,enabled,show_dots,cycle_length,period_length) VALUES('stg-u2',1,1,28,5)").run();

 db.prepare("INSERT INTO mu_sessions VALUES('sess-hash-1','stg-u1',?)").run(now + 86400000);
 db.prepare("INSERT INTO mu_gcal_connections(id,user_id,google_account_email,google_account_label,access_token_enc,refresh_token_enc,token_expires_at,granted_scopes,status,sync_mode,sync_enabled,auto_sync,connected_at,updated_at) VALUES('gc-1','stg-u1','alex@gmail.com','Alex','enc-a','enc-r',?,'scope','connected','two_way',1,1,?,?)").run(now + 3600000, now, now);
 db.prepare("INSERT INTO mu_telegram VALUES('stg-u1','999888777',NULL,NULL)").run();
 db.prepare("INSERT INTO mu_notice_preferences(user_id,settings) VALUES('stg-u1','{\"defaultMinutes\":15}')").run();
 db.prepare("INSERT INTO mu_notices(id,user_id,category,created,expires) VALUES('old-notice-1','stg-u1','event',?,?)").run(now, now + 86400000);

 db.close();
}

test('refuses to auto-merge legacy accounts by display name without explicit identityMap', () => {
 const dir = mkdtempSync(join(tmpdir(), 'rooz-mig-ambig-'));
 try {
  const legacyPath = join(dir, 'legacy.sqlite');
  const stagingPath = join(dir, 'staging.sqlite');
  createLegacyFixture(legacyPath);
  createStagingFixture(stagingPath);

  const report = runUnifiedMigration({ legacyDbPath: legacyPath, stagingDbPath: stagingPath, dryRun: true });
  // Both legacy members (internal:raman, internal:baran) + 1 ambiguous staging user must be flagged
  const legacyAmbig = report.ambiguousIdentities.filter(x => x.source === 'legacy');
  assert.equal(legacyAmbig.length, 2);
  assert.equal(report.accountMappings.filter(x => x.source === 'legacy').length, 0);
  assert.equal(report.verification.unaccountedDiscrepancies.length, 0);
 } finally {
  cleanupDir(dir);
 }
});

test('full rehearsal merges both sources, preserves privacy, scrubs tombstones, is idempotent, and leaks zero PII in reports', () => {
 const dir = mkdtempSync(join(tmpdir(), 'rooz-mig-full-'));
 try {
  const legacyPath = join(dir, 'legacy.sqlite');
  const stagingPath = join(dir, 'staging.sqlite');
  const targetPath = join(dir, 'target.sqlite');
  const reportDir = join(dir, 'reports');
  createLegacyFixture(legacyPath);
  createStagingFixture(stagingPath);

  const config = {
   identityMap: {
    'internal:raman': { targetEmail: 'alex.real@domain.ir', mode: 'merge_into_staging' },
    'internal:baran': { targetEmail: 'sara.real@domain.ir', mode: 'merge_into_staging' },
   },
   sourceChecksums: {
    legacy: sha256File(legacyPath),
    staging: sha256File(stagingPath),
   },
  };

  // 1. Dry-run writes nothing to targetPath
  const dryReport = runUnifiedMigration({ legacyDbPath: legacyPath, stagingDbPath: stagingPath, targetDbPath: targetPath, config, dryRun: true });
  assert.equal(existsSync(targetPath), false);
  assert.equal(dryReport.verification.unaccountedDiscrepancies.length, 0);

  // 2. Apply run
  const report1 = runUnifiedMigration({ legacyDbPath: legacyPath, stagingDbPath: stagingPath, targetDbPath: targetPath, config, dryRun: false, reportDir });
  assert.equal(report1.verification.applied, true);
  assert.equal(report1.verification.foreignKeyErrors, 0);
  assert.equal(report1.verification.integrityCheck, 'ok');
  assert.equal(report1.verification.unaccountedDiscrepancies.length, 0);

  // 3. Re-run (idempotency check) produces exact same counts and 0 errors
  const report2 = runUnifiedMigration({ legacyDbPath: legacyPath, stagingDbPath: stagingPath, targetDbPath: targetPath, config, dryRun: false });
  assert.equal(report2.verification.foreignKeyErrors, 0);
  assert.deepEqual(report2.reconciliation.targetTotals, report1.reconciliation.targetTotals);

  // Inspect target DB directly
  const target = new DatabaseSync(targetPath, { readOnly: true });
  try {
   // 3 legitimate users (alex, sara, mina); synthetic & ambiguous & deleted excluded
   const users = target.prepare('SELECT id,email FROM mu_users ORDER BY id').all();
   assert.deepEqual(users.map(u => u.id), ['stg-u1', 'stg-u2', 'stg-u3']);

   // Independent same-title/same-date events BOTH preserved!
   const standups = target.prepare("SELECT id,owner_id FROM mu_records WHERE kind='events' AND json_extract(body,'$.title')='Daily Standup'").all();
   assert.equal(standups.length, 2);

   // Identical duplicate merged into 1
   const dentists = target.prepare("SELECT id FROM mu_records WHERE id='shared-ev-dup'").all();
   assert.equal(dentists.length, 1);

   // Conflict kept higher revision (legacy rev 4 > staging rev 2) and logged conflict
   const conflictEv = target.prepare("SELECT revision,body FROM mu_records WHERE id='shared-ev-conflict'").get();
   assert.equal(conflictEv.revision, 4);
   assert.equal(JSON.parse(conflictEv.body).title, 'Updated Meeting');
   assert.equal(report1.conflicts.length, 1);

   // Cross-user ID collision preserved Mina's original event AND remapped Sara's legacy event!
   const minaEv = target.prepare("SELECT owner_id,body FROM mu_records WHERE id='collide-ev-id'").get();
   assert.equal(minaEv.owner_id, 'stg-u3');
   assert.equal(JSON.parse(minaEv.body).title, 'Mina Private Event');
   const saraEv = target.prepare("SELECT id,owner_id FROM mu_records WHERE owner_id='stg-u2' AND json_extract(body,'$.title')='Baran Private Event'").get();
   assert.ok(saraEv && saraEv.id !== 'collide-ev-id');

   // Legacy event color + unsupported proposal fields preserved in body JSON
   const dinner = target.prepare("SELECT space_id,body FROM mu_records WHERE id='leg-ev-1'").get();
   assert.equal(dinner.space_id, 'couple-12');
   assert.equal(JSON.parse(dinner.body).color, '#FFAA88');
   assert.equal(JSON.parse(dinner.body).proposed_date, '2026-11-21');
   assert.equal(JSON.parse(dinner.body).proposal_by, 'stg-u2');

   // Goals, Cycle Tracker, Notice Prefs preserved; ephemeral sessions/tokens/notices/offline_key excluded
   assert.equal(target.prepare('SELECT COUNT(*) AS n FROM mu_goals').get().n, 1);
   assert.equal(target.prepare('SELECT COUNT(*) AS n FROM mu_period_cycles WHERE user_id=?').get('stg-u2').n, 1);
   assert.equal(target.prepare('SELECT COUNT(*) AS n FROM mu_notice_preferences').get().n, 1);
   assert.equal(target.prepare('SELECT COUNT(*) AS n FROM mu_sessions').get().n, 0);
   assert.equal(target.prepare('SELECT COUNT(*) AS n FROM mu_gcal_connections').get().n, 0);
   assert.equal(target.prepare('SELECT COUNT(*) AS n FROM mu_telegram').get().n, 0);
   assert.equal(target.prepare('SELECT COUNT(*) AS n FROM mu_notices').get().n, 0);
   assert.equal(target.prepare("SELECT COUNT(*) AS n FROM mu_records WHERE kind='offline_key'").get().n, 0);

   // Deletion tombstone preserved with credentials scrubbed!
   const del = target.prepare("SELECT * FROM mu_account_deletions WHERE user_id='stg-deleted'").get();
   assert.ok(del);
   assert.equal(del.access_token_enc, '');
   assert.equal(del.refresh_token_enc, '');
   assert.equal(del.channels, '[]');
   assert.equal(del.next_attempt, 0);
  } finally {
   target.close();
  }

  // Zero PII in JSON report file!
  const reportText = readFileSync(join(reportDir, 'migration-report.json'), 'utf8');
  for (const forbidden of ['alex.real@domain.ir', 'sara.real@domain.ir', 'Secret private note', 'Sensitive health note', 'enc-access', '999888777']) {
   assert.ok(!reportText.includes(forbidden), `Report leaked sensitive string: ${forbidden}`);
  }
 } finally {
  cleanupDir(dir);
 }
});

test('never restores revoked Staging Couple Mode access when merging legacy shared items', () => {
 const dir = mkdtempSync(join(tmpdir(), 'rooz-mig-revoked-'));
 try {
  const legacyPath = join(dir, 'legacy.sqlite');
  const stagingPath = join(dir, 'staging.sqlite');
  const targetPath = join(dir, 'target.sqlite');
  createLegacyFixture(legacyPath);
  createStagingFixture(stagingPath, { coupleRevoked: true });

  const report = runUnifiedMigration({
   legacyDbPath: legacyPath,
   stagingDbPath: stagingPath,
   targetDbPath: targetPath,
   config: {
    identityMap: {
     'internal:raman': { targetEmail: 'alex.real@domain.ir', mode: 'merge_into_staging' },
     'internal:baran': { targetEmail: 'sara.real@domain.ir', mode: 'merge_into_staging' },
    },
   },
   dryRun: false,
  });

  const target = new DatabaseSync(targetPath, { readOnly: true });
  try {
   assert.equal(target.prepare("SELECT COUNT(*) AS n FROM mu_spaces WHERE kind='couple' AND active=1").get().n, 0);
   assert.equal(target.prepare("SELECT COUNT(*) AS n FROM mu_members WHERE kind='couple'").get().n, 0);
   assert.ok(report.conflicts.some(c => c.reason === 'staging_couple_revoked_not_restored'));
  } finally {
   target.close();
  }
 } finally {
  cleanupDir(dir);
 }
});

test('prevents deleted account resurrection from legacy source and detects source checksum drift', () => {
 const dir = mkdtempSync(join(tmpdir(), 'rooz-mig-del-'));
 try {
  const legacyPath = join(dir, 'legacy.sqlite');
  const stagingPath = join(dir, 'staging.sqlite');
  createLegacyFixture(legacyPath);
  createStagingFixture(stagingPath);

  const report = runUnifiedMigration({
   legacyDbPath: legacyPath,
   stagingDbPath: stagingPath,
   config: {
    deletedEmails: ['alex.real@domain.ir'],
    identityMap: {
     'internal:raman': { targetEmail: 'alex.real@domain.ir', mode: 'merge_into_staging' },
    },
   },
   dryRun: true,
  });
  assert.ok(report.excludedDeleted.some(d => d.source === 'legacy'));
  assert.equal(report.accountMappings.filter(a => a.source === 'legacy').length, 0);

  assert.throws(
   () =>
    runUnifiedMigration({
     legacyDbPath: legacyPath,
     stagingDbPath: stagingPath,
     config: { sourceChecksums: { legacy: '0000000000000000' } },
     dryRun: true,
    }),
   /checksum mismatch/i
  );
 } finally {
  cleanupDir(dir);
 }
});
