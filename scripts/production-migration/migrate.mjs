#!/usr/bin/env node
/**
 * Roozama Unified Production Migration Tooling
 *
 * Safely merges legitimate user data from BOTH:
 *   1. Legacy Production SQLite snapshot (`rooz` / `raman.life`)
 *   2. Current Staging SQLite snapshot (`rooz-staging` / `therealraman.shop`)
 * into a clean, independent target SQLite database initialized with `staging-migrations/0001..0021.sql`.
 *
 * Safety guarantees:
 *   - Source databases are opened strictly READ-ONLY (never modified).
 *   - Dry-run by default (`--apply` required to write target DB).
 *   - Deterministic IDs + atomic transaction => idempotent & restartable.
 *   - Never auto-merges accounts by display name; requires verified email match or explicit `identityMap`.
 *   - Never resurrects deleted accounts (preserves scrubbed `mu_account_deletions` tombstones).
 *   - Never copies cross-environment sessions, OAuth tokens, admin credentials, or ephemeral delivery logs.
 *   - Zero PII in default JSON reports (hashed identifiers and aggregate counts only).
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../..');
const DEFAULT_MIGRATIONS_DIR = join(REPO_ROOT, 'staging-migrations');

const DEFAULT_SYNTHETIC_DOMAINS = new Set([
 'example.test',
 'example.com',
 'example.org',
 'staging.test',
 'rooz.test',
 'invalid',
]);

const CONFIRMED_SYNTHETIC_PREFIXES = [
 'synthetic',
 'smoke',
 'drill',
 'fixture',
 'e2e',
 'playwright',
 'ci-test',
 'autotest',
];

const AMBIGUOUS_SYNTHETIC_PATTERNS = [/^test\b/i, /\+test/i, /^demo\b/i, /^tmp/i];

const EPHEMERAL_STAGING_RECORD_KINDS = new Set(['offline_key']);

export function sha256Hex(value) {
 return createHash('sha256').update(value).digest('hex');
}

export function sha256File(filePath) {
 return sha256Hex(readFileSync(filePath));
}

export function normalizeEmail(email) {
 return String(email || '').trim().toLowerCase();
}

export function redactId(value) {
 return 'ref:' + sha256Hex(String(value || '')).slice(0, 12);
}

/**
 * Deterministic UUIDv8-compatible identifier (36 chars) matching Roozama's ID format.
 */
export function deterministicId(namespace, key) {
 const h = sha256Hex(JSON.stringify([namespace, key]));
 return [
  h.slice(0, 8),
  h.slice(8, 12),
  '8' + h.slice(13, 16),
  'a' + h.slice(17, 20),
  h.slice(20, 32),
 ].join('-');
}

function tableExists(db, name) {
 const row = db
  .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name=?")
  .get(name);
 return Boolean(row);
}

function safeAll(db, tableName, sql) {
 if (!tableExists(db, tableName)) return [];
 return db.prepare(sql).all();
}

export function initTargetSchema(targetDb, migrationsDir = DEFAULT_MIGRATIONS_DIR) {
 targetDb.exec('PRAGMA foreign_keys = ON;');
 targetDb.exec(
  'CREATE TABLE IF NOT EXISTS d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);'
 );
 const applied = new Set(
  targetDb.prepare('SELECT name FROM d1_migrations').all().map(r => r.name)
 );
 const files = readdirSync(migrationsDir)
  .filter(f => f.endsWith('.sql'))
  .sort((a, b) => a.localeCompare(b, 'en'));
 const markApplied = targetDb.prepare('INSERT OR IGNORE INTO d1_migrations(name) VALUES(?)');
 for (const file of files) {
  if (applied.has(file)) continue;
  const sql = readFileSync(join(migrationsDir, file), 'utf8');
  targetDb.exec(sql);
  markApplied.run(file);
 }
 return files;
}

export function classifySyntheticAccount(email, userId, config = {}) {
 const norm = normalizeEmail(email);
 const preserveEmails = new Set((config.preserveEmails || []).map(normalizeEmail));
 const preserveIds = new Set(config.preserveUserIds || []);
 const excludeEmails = new Set((config.excludeEmails || []).map(normalizeEmail));
 const excludeIds = new Set(config.excludeUserIds || []);

 if (preserveEmails.has(norm) || preserveIds.has(userId)) {
  return { status: 'legitimate', reason: 'explicit_preserve' };
 }
 if (excludeEmails.has(norm) || excludeIds.has(userId)) {
  return { status: 'synthetic', reason: 'explicit_exclude' };
 }
 if (config.excludeSynthetic === false) {
  return { status: 'legitimate', reason: 'synthetic_filter_disabled' };
 }

 const [localPart = '', domain = ''] = norm.split('@');
 if (DEFAULT_SYNTHETIC_DOMAINS.has(domain)) {
  return { status: 'synthetic', reason: `synthetic_domain:${domain}` };
 }
 if (CONFIRMED_SYNTHETIC_PREFIXES.some(p => localPart.startsWith(p))) {
  return { status: 'synthetic', reason: 'synthetic_prefix' };
 }
 if (AMBIGUOUS_SYNTHETIC_PATTERNS.some(re => re.test(localPart))) {
  return { status: 'ambiguous', reason: 'ambiguous_test_like_email' };
 }
 return { status: 'legitimate', reason: 'verified_account' };
}

function canonicalRecordBodyHash(kind, bodyObj) {
 const normalized = { ...bodyObj };
 delete normalized.revision;
 delete normalized.updated;
 return sha256Hex(JSON.stringify([kind, Object.keys(normalized).sort().map(k => [k, normalized[k]])]));
}

function safeJsonParse(raw, fallback = {}) {
 try {
  const parsed = JSON.parse(String(raw || '{}'));
  return parsed && typeof parsed === 'object' ? parsed : fallback;
 } catch {
  return fallback;
 }
}

/**
 * Run the unified migration (dry-run or apply) from two read-only SQLite snapshots
 * into a clean target SQLite database.
 */
export function runUnifiedMigration(options) {
 const {
  legacyDbPath,
  stagingDbPath,
  targetDbPath,
  migrationsDir = DEFAULT_MIGRATIONS_DIR,
  config = {},
  dryRun = true,
  reportDir = null,
 } = options;

 if (!legacyDbPath || !existsSync(legacyDbPath)) {
  throw new Error(`Legacy source database not found: ${legacyDbPath}`);
 }
 if (!stagingDbPath || !existsSync(stagingDbPath)) {
  throw new Error(`Staging source database not found: ${stagingDbPath}`);
 }

 // Verify optional source checksums to detect unexpected source mutations.
 const legacySha256 = sha256File(legacyDbPath);
 const stagingSha256 = sha256File(stagingDbPath);
 if (config.sourceChecksums?.legacy && config.sourceChecksums.legacy !== legacySha256) {
  throw new Error('Legacy source database checksum mismatch — source changed unexpectedly.');
 }
 if (config.sourceChecksums?.staging && config.sourceChecksums.staging !== stagingSha256) {
  throw new Error('Staging source database checksum mismatch — source changed unexpectedly.');
 }

 const legacyDb = new DatabaseSync(legacyDbPath, { readOnly: true });
 const stagingDb = new DatabaseSync(stagingDbPath, { readOnly: true });

 try {
  // 1. Read all source tables (strictly read-only).
  const legacy = {
   members: safeAll(legacyDb, 'members', 'SELECT * FROM members ORDER BY slot, id'),
   events: safeAll(legacyDb, 'events', 'SELECT * FROM events ORDER BY date, start, id'),
   eventColors: safeAll(legacyDb, 'event_colors', 'SELECT * FROM event_colors'),
   tasks: safeAll(legacyDb, 'tasks', 'SELECT * FROM tasks ORDER BY id'),
   personalTasks: safeAll(legacyDb, 'personal_tasks', 'SELECT * FROM personal_tasks ORDER BY id'),
   comments: safeAll(legacyDb, 'comments', 'SELECT * FROM comments ORDER BY created_at, id'),
   milestones: safeAll(legacyDb, 'milestones', 'SELECT * FROM milestones ORDER BY date, id'),
   userMoods: safeAll(legacyDb, 'user_moods', 'SELECT * FROM user_moods ORDER BY user_id'),
   telegramAccounts: safeAll(legacyDb, 'telegram_accounts', 'SELECT * FROM telegram_accounts ORDER BY user_id'),
   telegramDeliveries: safeAll(legacyDb, 'telegram_deliveries', 'SELECT id FROM telegram_deliveries'),
  };

  const staging = {
   users: safeAll(stagingDb, 'mu_users', 'SELECT * FROM mu_users ORDER BY id'),
   spaces: safeAll(stagingDb, 'mu_spaces', 'SELECT * FROM mu_spaces ORDER BY id'),
   members: safeAll(stagingDb, 'mu_members', 'SELECT * FROM mu_members ORDER BY user_id, space_id'),
   records: safeAll(stagingDb, 'mu_records', 'SELECT * FROM mu_records ORDER BY kind, updated, id'),
   goals: safeAll(stagingDb, 'mu_goals', 'SELECT * FROM mu_goals ORDER BY id'),
   goalSessions: safeAll(stagingDb, 'mu_goal_sessions', 'SELECT * FROM mu_goal_sessions ORDER BY id'),
   goalProgress: safeAll(stagingDb, 'mu_goal_progress', 'SELECT * FROM mu_goal_progress ORDER BY id'),
   goalRejections: safeAll(stagingDb, 'mu_goal_rejections', 'SELECT * FROM mu_goal_rejections'),
   privatePrefs: safeAll(stagingDb, 'mu_private_preferences', 'SELECT * FROM mu_private_preferences'),
   periodCycles: safeAll(stagingDb, 'mu_period_cycles', 'SELECT * FROM mu_period_cycles ORDER BY id'),
   cycleDays: safeAll(stagingDb, 'mu_cycle_days', 'SELECT * FROM mu_cycle_days ORDER BY user_id, day'),
   cycleSettings: safeAll(stagingDb, 'mu_cycle_settings', 'SELECT * FROM mu_cycle_settings'),
   gcalConnections: safeAll(stagingDb, 'mu_gcal_connections', 'SELECT * FROM mu_gcal_connections'),
   gcalCalendars: safeAll(stagingDb, 'mu_gcal_calendars', 'SELECT * FROM mu_gcal_calendars'),
   gcalMappings: safeAll(stagingDb, 'mu_gcal_event_mappings', 'SELECT * FROM mu_gcal_event_mappings'),
   telegram: safeAll(stagingDb, 'mu_telegram', 'SELECT * FROM mu_telegram'),
   noticePrefs: safeAll(stagingDb, 'mu_notice_preferences', 'SELECT * FROM mu_notice_preferences'),
   notices: safeAll(stagingDb, 'mu_notices', 'SELECT id FROM mu_notices'),
   pushDevices: safeAll(stagingDb, 'mu_push_devices', 'SELECT id FROM mu_push_devices'),
   feedbackReports: safeAll(stagingDb, 'mu_feedback_reports', 'SELECT * FROM mu_feedback_reports'),
   feedbackAttachments: safeAll(stagingDb, 'mu_feedback_attachments', 'SELECT * FROM mu_feedback_attachments'),
   accountDeletions: safeAll(stagingDb, 'mu_account_deletions', 'SELECT * FROM mu_account_deletions'),
   entitlements: safeAll(stagingDb, 'ops_entitlements', 'SELECT * FROM ops_entitlements'),
  };

  // Report collectors (zero PII — redacted refs & aggregate counts).
  const reports = {
   metadata: {
    dryRun,
    generatedAt: new Date().toISOString(),
    sourceChecksums: { legacy: legacySha256, staging: stagingSha256 },
   },
   sourceInventory: {
    legacy: Object.fromEntries(Object.entries(legacy).map(([k, v]) => [k, v.length])),
    staging: Object.fromEntries(Object.entries(staging).map(([k, v]) => [k, v.length])),
   },
   accountMappings: [],
   ambiguousIdentities: [],
   excludedSynthetic: [],
   excludedDeleted: [],
   recordMappings: [],
   duplicates: [],
   conflicts: [],
   unsupportedFieldMappings: [],
   integrationMigration: {
    googleCalendarReconnectRequired: [],
    telegramRelinkRequired: [],
    skippedEphemeralTables: [
     'legacy:telegram_deliveries',
     'legacy:telegram_links',
     'legacy:telegram_manual_limits',
     'legacy:telegram_state',
     'legacy:login_limits',
     'staging:mu_sessions',
     'staging:mu_tokens',
     'staging:mu_signup_codes',
     'staging:mu_limits',
     'staging:mu_invites',
     'staging:mu_deliveries',
     'staging:mu_telegram_drafts',
     'staging:mu_telegram_updates',
     'staging:mu_gcal_oauth_states',
     'staging:mu_gcal_outbox',
     'staging:mu_gcal_watch_channels',
     'staging:mu_notices',
     'staging:mu_notice_schedule',
     'staging:mu_push_devices',
     'staging:mu_push_jobs',
     'staging:ops_sessions',
     'staging:ops_limits',
     'staging:ops_admins',
    ],
   },
   reconciliation: {},
   verification: {
    applied: false,
    foreignKeyErrors: 0,
    integrityCheck: dryRun ? 'skipped_dry_run' : 'pending',
    unaccountedDiscrepancies: [],
   },
  };

  // Build tombstone sets from Staging `mu_account_deletions` + optional external ledger export.
  const deletedUserIds = new Set(staging.accountDeletions.map(d => d.user_id));
  for (const id of config.deletedUserIds || []) deletedUserIds.add(id);
  const deletedEmails = new Set((config.deletedEmails || []).map(normalizeEmail));

  // 2. Phase 3 — User Identity Reconciliation
  const targetUsers = new Map(); // targetUserId -> user row
  const stagingUserIdToTarget = new Map();
  const legacyMemberIdToTarget = new Map();
  const targetUserByEmail = new Map();
  const excludedStagingUserIds = new Set();
  const syntheticStagingUserIds = new Set();

  for (const u of staging.users) {
   const emailNorm = normalizeEmail(u.email);
   if (deletedUserIds.has(u.id) || deletedEmails.has(emailNorm)) {
    excludedStagingUserIds.add(u.id);
    reports.excludedDeleted.push({ source: 'staging', ref: redactId(u.id), reason: 'deletion_tombstone' });
    continue;
   }
   if (!u.verified) {
    excludedStagingUserIds.add(u.id);
    reports.ambiguousIdentities.push({
     source: 'staging',
     ref: redactId(u.id),
     reason: 'unverified_staging_account',
    });
    continue;
   }
   const synth = classifySyntheticAccount(emailNorm, u.id, config);
   if (synth.status === 'synthetic') {
    excludedStagingUserIds.add(u.id);
    syntheticStagingUserIds.add(u.id);
    reports.excludedSynthetic.push({ source: 'staging', ref: redactId(u.id), reason: synth.reason });
    continue;
   }
   if (synth.status === 'ambiguous') {
    excludedStagingUserIds.add(u.id);
    reports.ambiguousIdentities.push({
     source: 'staging',
     ref: redactId(u.id),
     reason: synth.reason,
     actionRequired: 'Add email to preserveEmails or excludeEmails in migration config.',
    });
    continue;
   }

   const targetId = u.id;
   stagingUserIdToTarget.set(u.id, targetId);
   targetUserByEmail.set(emailNorm, targetId);
   targetUsers.set(targetId, {
    id: targetId,
    email: emailNorm,
    name: u.name,
    password: u.password,
    verified: 1,
    available_start: u.available_start || '06:00',
    available_end: u.available_end || '23:59',
    free_until: u.free_until || '',
    passwordResetRequired: false,
   });
   reports.accountMappings.push({
    source: 'staging',
    sourceRef: redactId(u.id),
    targetRef: redactId(targetId),
    outcome: 'migrated',
   });
  }

  // Reconcile Legacy Production members (NEVER auto-merge by display name).
  const identityMap = config.identityMap || {};
  for (const m of legacy.members) {
   const rawEmail = normalizeEmail(m.email);
   const explicit = identityMap[m.id];

   if (deletedUserIds.has(m.id) || deletedEmails.has(rawEmail) || (explicit?.targetEmail && deletedEmails.has(normalizeEmail(explicit.targetEmail)))) {
    reports.excludedDeleted.push({ source: 'legacy', ref: redactId(m.id), reason: 'deletion_tombstone' });
    continue;
   }

   if (explicit) {
    const mappedEmail = normalizeEmail(explicit.targetEmail);
    const existingTargetId = targetUserByEmail.get(mappedEmail);
    if (existingTargetId) {
     legacyMemberIdToTarget.set(m.id, existingTargetId);
     const existing = targetUsers.get(existingTargetId);
     // Preserve Staging verified credentials & preferences; fill blank availability from legacy if needed.
     if (!existing.free_until && m.free_until) existing.free_until = m.free_until;
     reports.accountMappings.push({
      source: 'legacy',
      sourceRef: redactId(m.id),
      targetRef: redactId(existingTargetId),
      outcome: 'merged_into_staging_account',
      legacySlot: m.slot,
     });
     continue;
    }
    if (explicit.mode === 'create_new' && mappedEmail && !mappedEmail.endsWith('@users.raman.life')) {
     const targetId = deterministicId('legacy-user', mappedEmail);
     legacyMemberIdToTarget.set(m.id, targetId);
     targetUserByEmail.set(mappedEmail, targetId);
     // Legacy PBKDF2 secret is incompatible with scrypt; require password reset on first login.
     targetUsers.set(targetId, {
      id: targetId,
      email: mappedEmail,
      name: m.name,
      password: 'reset-required:' + sha256Hex(targetId + ':' + mappedEmail),
      verified: 1,
      available_start: m.available_start || '09:00',
      available_end: m.available_end || '22:00',
      free_until: m.free_until || '',
      passwordResetRequired: true,
     });
     reports.accountMappings.push({
      source: 'legacy',
      sourceRef: redactId(m.id),
      targetRef: redactId(targetId),
      outcome: 'created_legacy_only_password_reset_required',
      legacySlot: m.slot,
     });
     continue;
    }
    reports.ambiguousIdentities.push({
     source: 'legacy',
     ref: redactId(m.id),
     reason: 'explicit_identity_map_target_not_found',
     legacySlot: m.slot,
    });
    continue;
   }

   // Without explicit identityMap: allow ONLY exact verified non-internal email match.
   if (rawEmail && !rawEmail.endsWith('@users.raman.life') && targetUserByEmail.has(rawEmail)) {
    const existingTargetId = targetUserByEmail.get(rawEmail);
    legacyMemberIdToTarget.set(m.id, existingTargetId);
    reports.accountMappings.push({
     source: 'legacy',
     sourceRef: redactId(m.id),
     targetRef: redactId(existingTargetId),
     outcome: 'matched_by_verified_email',
     legacySlot: m.slot,
    });
   } else {
    reports.ambiguousIdentities.push({
     source: 'legacy',
     ref: redactId(m.id),
     reason: 'unmapped_legacy_internal_identity',
     legacySlot: m.slot,
     actionRequired: 'Provide explicit identityMap entry mapping legacy member ID to verified targetEmail.',
    });
   }
  }

  // 3. Phase 5 — Spaces & Couple Mode Reconciliation
  const targetSpaces = new Map(); // spaceId -> { id, kind, active }
  const targetMembers = []; // { user_id, space_id, kind }
  const userSoloSpace = new Map(); // targetUserId -> soloSpaceId
  const userActiveCoupleSpace = new Map(); // targetUserId -> coupleSpaceId
  const stagingSpaceIdToTarget = new Map();
  const revokedCouplePairs = new Set(); // sorted pair key "uidA|uidB"

  // Map existing Staging spaces & memberships for kept users.
  const stagingSpaceMembers = new Map(); // spaceId -> [userId]
  for (const m of staging.members) {
   const list = stagingSpaceMembers.get(m.space_id) || [];
   list.push(m.user_id);
   stagingSpaceMembers.set(m.space_id, list);
  }

  // Detect any inactive/revoked Staging couple spaces so legacy migration NEVER reactivates them.
  for (const s of staging.spaces) {
   if (s.kind === 'couple' && s.active === 0) {
    // Also inspect mu_records in that archived space to infer involved owners.
    const owners = new Set(
     staging.records
      .filter(r => r.space_id === s.id)
      .map(r => stagingUserIdToTarget.get(r.owner_id))
      .filter(Boolean)
    );
    const arr = Array.from(owners).sort();
    if (arr.length === 2) revokedCouplePairs.add(arr.join('|'));
   }
  }

  for (const s of staging.spaces) {
   if (s.kind === 'solo') {
    const members = stagingSpaceMembers.get(s.id) || [];
    const ownerTarget = members.length === 1 ? stagingUserIdToTarget.get(members[0]) : null;
    if (!ownerTarget) continue;
    targetSpaces.set(s.id, { id: s.id, kind: 'solo', active: s.active });
    stagingSpaceIdToTarget.set(s.id, s.id);
    userSoloSpace.set(ownerTarget, s.id);
    targetMembers.push({ user_id: ownerTarget, space_id: s.id, kind: 'solo' });
   } else if (s.kind === 'couple') {
    const members = (stagingSpaceMembers.get(s.id) || [])
     .map(uid => stagingUserIdToTarget.get(uid))
     .filter(Boolean);
    if (s.active === 1 && members.length === 2) {
     targetSpaces.set(s.id, { id: s.id, kind: 'couple', active: 1 });
     stagingSpaceIdToTarget.set(s.id, s.id);
     for (const uid of members) {
      userActiveCoupleSpace.set(uid, s.id);
      targetMembers.push({ user_id: uid, space_id: s.id, kind: 'couple' });
     }
    } else if (s.active === 0) {
     // Preserve archived couple space if at least one kept user owns records in it (stays active=0!).
     const hasKeptRecords = staging.records.some(
      r => r.space_id === s.id && stagingUserIdToTarget.has(r.owner_id)
     );
     if (hasKeptRecords) {
      targetSpaces.set(s.id, { id: s.id, kind: 'couple', active: 0 });
      stagingSpaceIdToTarget.set(s.id, s.id);
     }
    }
   }
  }

  // Ensure every target user (including legacy-only users) has a solo space.
  for (const uid of targetUsers.keys()) {
   if (!userSoloSpace.has(uid)) {
    const soloId = deterministicId('solo-space', uid);
    targetSpaces.set(soloId, { id: soloId, kind: 'solo', active: 1 });
    userSoloSpace.set(uid, soloId);
    targetMembers.push({ user_id: uid, space_id: soloId, kind: 'solo' });
   }
  }

  // Reconcile Legacy couple relationship (slot 1 & slot 2).
  let legacyCoupleSpaceId = null;
  if (legacy.members.length === 2) {
   const u1 = legacyMemberIdToTarget.get(legacy.members[0].id);
   const u2 = legacyMemberIdToTarget.get(legacy.members[1].id);
   if (u1 && u2 && u1 !== u2) {
    const pairKey = [u1, u2].sort().join('|');
    const existingC1 = userActiveCoupleSpace.get(u1);
    const existingC2 = userActiveCoupleSpace.get(u2);
    if (existingC1 && existingC1 === existingC2) {
     legacyCoupleSpaceId = existingC1;
    } else if (revokedCouplePairs.has(pairKey)) {
     // Never restore revoked partner access! Archive legacy shared items under an inactive couple space.
     const archivedId = deterministicId('legacy-archived-couple', pairKey);
     targetSpaces.set(archivedId, { id: archivedId, kind: 'couple', active: 0 });
     legacyCoupleSpaceId = archivedId;
     reports.conflicts.push({
      kind: 'couple_relationship',
      reason: 'staging_couple_revoked_not_restored',
      resolution: 'preserved_archived_inactive_space',
     });
    } else if (!existingC1 && !existingC2) {
     const coupleId = deterministicId('legacy-couple-space', pairKey);
     targetSpaces.set(coupleId, { id: coupleId, kind: 'couple', active: 1 });
     userActiveCoupleSpace.set(u1, coupleId);
     userActiveCoupleSpace.set(u2, coupleId);
     targetMembers.push({ user_id: u1, space_id: coupleId, kind: 'couple' });
     targetMembers.push({ user_id: u2, space_id: coupleId, kind: 'couple' });
     legacyCoupleSpaceId = coupleId;
    } else {
     reports.conflicts.push({
      kind: 'couple_relationship',
      reason: 'partner_already_in_different_active_couple_space',
      resolution: 'manual_owner_review_required',
     });
    }
   }
  }

  // 4. Phase 4 — Intelligent Record Merge (`mu_records`)
  const targetRecords = new Map(); // recordId -> row
  const stagingRecordOutcome = { migrated: 0, excludedDeleted: 0, excludedSynthetic: 0, excludedEphemeral: 0, excludedAmbiguous: 0 };

  for (const r of staging.records) {
   if (EPHEMERAL_STAGING_RECORD_KINDS.has(r.kind)) {
    stagingRecordOutcome.excludedEphemeral++;
    continue;
   }
   const targetOwner = stagingUserIdToTarget.get(r.owner_id);
   if (!targetOwner) {
    if (deletedUserIds.has(r.owner_id)) stagingRecordOutcome.excludedDeleted++;
    else if (syntheticStagingUserIds.has(r.owner_id)) stagingRecordOutcome.excludedSynthetic++;
    else stagingRecordOutcome.excludedAmbiguous++;
    continue;
   }
   const targetSpace = stagingSpaceIdToTarget.get(r.space_id) || userSoloSpace.get(targetOwner);
   targetRecords.set(r.id, {
    id: r.id,
    space_id: targetSpace,
    owner_id: targetOwner,
    kind: r.kind,
    body: r.body,
    revision: r.revision,
    updated: r.updated,
    _source: 'staging',
   });
   stagingRecordOutcome.migrated++;
  }

  // Helper to merge a legacy record into targetRecords without blind title+date dedupe.
  const legacyEventIdToTarget = new Map();
  const legacyEventIdToSpace = new Map();
  const legacyColorByEvent = new Map(legacy.eventColors.map(c => [c.event_id, c.color]));
  const legacyOutcomes = {
   events: { migrated: 0, deduplicated: 0, conflicts: 0, unresolved: 0 },
   tasks: { migrated: 0, deduplicated: 0, conflicts: 0, unresolved: 0 },
   personalTasks: { migrated: 0, deduplicated: 0, conflicts: 0, unresolved: 0 },
   comments: { migrated: 0, deduplicated: 0, conflicts: 0, unresolved: 0 },
   milestones: { migrated: 0, deduplicated: 0, conflicts: 0, unresolved: 0 },
   userMoods: { migrated: 0, deduplicated: 0, conflicts: 0, unresolved: 0 },
  };

  function mergeLegacyRecord(bucket, rawId, kind, targetOwner, targetSpace, bodyObj, revision, updatedMs) {
   const existing = targetRecords.get(rawId);
   if (!existing) {
    targetRecords.set(rawId, {
     id: rawId,
     space_id: targetSpace,
     owner_id: targetOwner,
     kind,
     body: JSON.stringify(bodyObj),
     revision,
     updated: updatedMs,
     _source: 'legacy',
    });
    legacyOutcomes[bucket].migrated++;
    reports.recordMappings.push({ source: 'legacy', kind, sourceRef: redactId(rawId), targetRef: redactId(rawId), outcome: 'migrated' });
    return rawId;
   }

   // Existing record with SAME id: verify ownership & kind!
   if (existing.owner_id === targetOwner && existing.kind === kind) {
    const existingBody = safeJsonParse(existing.body);
    const sameContent = canonicalRecordBodyHash(kind, existingBody) === canonicalRecordBodyHash(kind, bodyObj);
    if (sameContent) {
     legacyOutcomes[bucket].deduplicated++;
     reports.duplicates.push({ kind, ref: redactId(rawId), reason: 'identical_id_owner_and_content' });
     return rawId;
    }
    // Divergent content with same logical ID: prefer higher revision if strictly ordered, and ALWAYS log conflict!
    const winner = revision > existing.revision ? 'legacy' : 'staging';
    if (winner === 'legacy') {
     targetRecords.set(rawId, {
      id: rawId,
      space_id: targetSpace,
      owner_id: targetOwner,
      kind,
      body: JSON.stringify(bodyObj),
      revision,
      updated: Math.max(updatedMs, existing.updated),
      _source: 'legacy',
     });
    }
    legacyOutcomes[bucket].conflicts++;
    reports.conflicts.push({
     kind,
     ref: redactId(rawId),
     reason: 'same_id_divergent_content',
     stagingRevision: existing.revision,
     legacyRevision: revision,
     autoResolution: winner === 'legacy' ? 'kept_higher_revision_legacy' : 'kept_staging_revision',
     ownerReviewRecommended: revision === existing.revision,
    });
    return rawId;
   }

   // Different owner or different kind collided on rawId -> NEVER overwrite another user's record!
   const replacementId = deterministicId(`legacy-${kind}`, `${targetOwner}:${rawId}`);
   targetRecords.set(replacementId, {
    id: replacementId,
    space_id: targetSpace,
    owner_id: targetOwner,
    kind,
    body: JSON.stringify(bodyObj),
    revision,
    updated: updatedMs,
    _source: 'legacy',
   });
   legacyOutcomes[bucket].migrated++;
   reports.recordMappings.push({
    source: 'legacy',
    kind,
    sourceRef: redactId(rawId),
    targetRef: redactId(replacementId),
    outcome: 'remapped_id_collision',
   });
   return replacementId;
  }

  // Legacy events (+ event_colors)
  const fallbackUpdatedMs = Date.UTC(2026, 10, 18, 0, 0, 0);
  for (const e of legacy.events) {
   const targetOwner = legacyMemberIdToTarget.get(e.owner_id);
   if (!targetOwner) {
    legacyOutcomes.events.unresolved++;
    continue;
   }
   const targetSpace = e.shared && legacyCoupleSpaceId ? legacyCoupleSpaceId : userSoloSpace.get(targetOwner);
   const color = legacyColorByEvent.get(e.id) || '#ACC8B0';
   const proposalByMapped = e.proposal_by ? legacyMemberIdToTarget.get(e.proposal_by) || '' : '';
   const bodyObj = {
    title: e.title,
    date: e.date,
    start: e.start,
    end: e.end,
    category: e.category || 'personal',
    color,
    notes: e.notes || '',
    visibility: e.visibility || 'details',
    shared: Number(e.shared || 0),
    repeat_rule: e.repeat_rule || 'none',
    repeat_until: e.repeat_until || '',
    reminder_minutes: Number(e.reminder_minutes ?? 15),
    invitation_status: e.invitation_status || 'none',
    ...(e.proposed_date ? { proposed_date: e.proposed_date, proposed_start: e.proposed_start || '', proposed_end: e.proposed_end || '', proposal_by: proposalByMapped } : {}),
   };
   if (e.proposed_date) {
    reports.unsupportedFieldMappings.push({
     source: 'legacy:events',
     ref: redactId(e.id),
     fields: ['proposed_date', 'proposed_start', 'proposed_end', 'proposal_by'],
     handling: 'preserved_in_record_body_json',
    });
   }
   const eventUpdated = Date.parse(`${e.date}T${e.start}:00+03:30`) || fallbackUpdatedMs;
   const targetEventId = mergeLegacyRecord('events', e.id, 'events', targetOwner, targetSpace, bodyObj, Number(e.revision || 1), eventUpdated);
   legacyEventIdToTarget.set(e.id, targetEventId);
   legacyEventIdToSpace.set(e.id, targetSpace);
  }

  // Legacy shared tasks
  for (const t of legacy.tasks) {
   const targetOwner = legacyMemberIdToTarget.get(t.created_by);
   const targetAssignee = legacyMemberIdToTarget.get(t.assignee);
   if (!targetOwner || !targetAssignee) {
    legacyOutcomes.tasks.unresolved++;
    continue;
   }
   const targetSpace = legacyCoupleSpaceId || userSoloSpace.get(targetOwner);
   mergeLegacyRecord(
    'tasks',
    t.id,
    'tasks',
    targetOwner,
    targetSpace,
    { title: t.title, assignee: targetAssignee, due: t.due || '', done: Boolean(t.done) },
    Number(t.revision || 1),
    fallbackUpdatedMs
   );
  }

  // Legacy personal tasks
  for (const pt of legacy.personalTasks) {
   const targetOwner = legacyMemberIdToTarget.get(pt.owner_id);
   if (!targetOwner) {
    legacyOutcomes.personalTasks.unresolved++;
    continue;
   }
   mergeLegacyRecord(
    'personalTasks',
    pt.id,
    'personal_tasks',
    targetOwner,
    userSoloSpace.get(targetOwner),
    {
     title: pt.title,
     done: Boolean(pt.done),
     remind_at: pt.remind_at || '',
     reminder_count: Number(pt.reminder_count || 0),
     interval_minutes: Number(pt.interval_minutes || 60),
    },
    Number(pt.revision || 1),
    fallbackUpdatedMs
   );
  }

  // Legacy comments
  for (const c of legacy.comments) {
   const targetOwner = legacyMemberIdToTarget.get(c.owner_id);
   const targetEventId = legacyEventIdToTarget.get(c.event_id);
   if (!targetOwner || !targetEventId) {
    legacyOutcomes.comments.unresolved++;
    continue;
   }
   const targetSpace = legacyEventIdToSpace.get(c.event_id) || userSoloSpace.get(targetOwner);
   const createdMs = Date.parse(c.created_at) || fallbackUpdatedMs;
   mergeLegacyRecord(
    'comments',
    c.id,
    'comments',
    targetOwner,
    targetSpace,
    { event_id: targetEventId, body: c.body, created_at: c.created_at },
    1,
    createdMs
   );
  }

  // Legacy milestones
  for (const ms of legacy.milestones) {
   const targetOwner = legacyMemberIdToTarget.get(ms.owner_id);
   if (!targetOwner) {
    legacyOutcomes.milestones.unresolved++;
    continue;
   }
   const targetSpace = legacyCoupleSpaceId || userSoloSpace.get(targetOwner);
   mergeLegacyRecord(
    'milestones',
    ms.id,
    'milestones',
    targetOwner,
    targetSpace,
    { title: ms.title, date: ms.date, calendar: ms.calendar || 'persian', annual: Boolean(ms.annual) },
    1,
    fallbackUpdatedMs
   );
  }

  // Legacy moods
  for (const md of legacy.userMoods) {
   const targetOwner = legacyMemberIdToTarget.get(md.user_id);
   if (!targetOwner) {
    legacyOutcomes.userMoods.unresolved++;
    continue;
   }
   const targetSpace = legacyCoupleSpaceId || userSoloSpace.get(targetOwner);
   const moodId = `mood:${targetOwner}`;
   const moodMs = Date.parse(md.updated_at) || fallbackUpdatedMs;
   mergeLegacyRecord('userMoods', moodId, 'moods', targetOwner, targetSpace, { mood: md.mood, updated_at: md.updated_at }, 1, moodMs);
  }

  // 5. Smart Goals, Cycle Tracker, Preferences, Entitlements, Feedback (Staging-only tables)
  const keptGoals = staging.goals.filter(g => stagingUserIdToTarget.has(g.owner_id));
  const keptGoalIds = new Set(keptGoals.map(g => g.id));
  const keptGoalSessions = staging.goalSessions.filter(s => keptGoalIds.has(s.goal_id) && stagingUserIdToTarget.has(s.created_by));
  const keptGoalProgress = staging.goalProgress.filter(p => keptGoalIds.has(p.goal_id) && stagingUserIdToTarget.has(p.user_id));
  const keptGoalRejections = staging.goalRejections.filter(r => keptGoalIds.has(r.goal_id) && stagingUserIdToTarget.has(r.user_id));
  const keptPrivatePrefs = staging.privatePrefs.filter(p => stagingUserIdToTarget.has(p.user_id));
  const keptCycles = staging.periodCycles.filter(c => stagingUserIdToTarget.has(c.user_id));
  const keptCycleDays = staging.cycleDays.filter(d => stagingUserIdToTarget.has(d.user_id));
  const keptCycleSettings = staging.cycleSettings.filter(s => stagingUserIdToTarget.has(s.user_id));
  const keptNoticePrefs = staging.noticePrefs.filter(n => stagingUserIdToTarget.has(n.user_id));
  const keptEntitlements = staging.entitlements.filter(e => stagingUserIdToTarget.has(e.user_id));
  const keptFeedbackReports = staging.feedbackReports.filter(f => stagingUserIdToTarget.has(f.user_id));
  const keptFeedbackIds = new Set(keptFeedbackReports.map(f => f.id));
  const keptFeedbackAttachments = staging.feedbackAttachments.filter(a => keptFeedbackIds.has(a.report_id));

  // 6. Phase 6 — Integration Migration Inventory (never copy cross-env OAuth tokens!)
  for (const conn of staging.gcalConnections) {
   if (stagingUserIdToTarget.has(conn.user_id) && conn.status !== 'disconnected') {
    reports.integrationMigration.googleCalendarReconnectRequired.push({
     userRef: redactId(conn.user_id),
     previousSyncMode: conn.sync_mode,
     reason: 'environment_specific_oauth_client_and_encryption_key',
    });
   }
  }
  const telegramUsersSeen = new Set();
  for (const tg of staging.telegram) {
   const targetUid = stagingUserIdToTarget.get(tg.user_id);
   if (targetUid && tg.chat_id && !telegramUsersSeen.has(targetUid)) {
    telegramUsersSeen.add(targetUid);
    reports.integrationMigration.telegramRelinkRequired.push({
     userRef: redactId(targetUid),
     source: 'staging',
     reason: 'dedicated_production_bot_requires_user_start',
    });
   }
  }
  for (const tg of legacy.telegramAccounts) {
   const targetUid = legacyMemberIdToTarget.get(tg.user_id);
   if (targetUid && tg.chat_id && !telegramUsersSeen.has(targetUid)) {
    telegramUsersSeen.add(targetUid);
    reports.integrationMigration.telegramRelinkRequired.push({
     userRef: redactId(targetUid),
     source: 'legacy',
     reason: 'dedicated_production_bot_requires_user_start',
    });
   }
  }

  // 7. Phase 8 — Scrubbed Deletion Tombstones (prevent deleted account resurrection!)
  const scrubbedDeletions = staging.accountDeletions.map(d => ({
   user_id: d.user_id,
   receipt_hash: d.receipt_hash,
   deleted_at: d.deleted_at,
   state: d.state === 'pending' ? 'manual_revoke' : d.state || 'complete',
   access_token_enc: '',
   refresh_token_enc: '',
   channels: '[]',
   attempts: d.attempts ?? 0,
   next_attempt: 0,
   lease_until: 0,
  }));

  // 8. Build Complete Reconciliation Accounting
  const stagingUsersAccounted =
   reports.accountMappings.filter(a => a.source === 'staging').length +
   reports.excludedSynthetic.filter(a => a.source === 'staging').length +
   reports.excludedDeleted.filter(a => a.source === 'staging').length +
   reports.ambiguousIdentities.filter(a => a.source === 'staging').length;

  const legacyMembersAccounted =
   reports.accountMappings.filter(a => a.source === 'legacy').length +
   reports.excludedDeleted.filter(a => a.source === 'legacy').length +
   reports.ambiguousIdentities.filter(a => a.source === 'legacy').length;

  const stagingRecordsAccounted =
   stagingRecordOutcome.migrated +
   stagingRecordOutcome.excludedDeleted +
   stagingRecordOutcome.excludedSynthetic +
   stagingRecordOutcome.excludedEphemeral +
   stagingRecordOutcome.excludedAmbiguous;

  const legacyEventsAccounted =
   legacyOutcomes.events.migrated +
   legacyOutcomes.events.deduplicated +
   legacyOutcomes.events.conflicts +
   legacyOutcomes.events.unresolved;

  reports.reconciliation = {
   stagingUsers: { source: staging.users.length, accounted: stagingUsersAccounted },
   legacyMembers: { source: legacy.members.length, accounted: legacyMembersAccounted },
   stagingRecords: { source: staging.records.length, accounted: stagingRecordsAccounted, ...stagingRecordOutcome },
   legacyEvents: { source: legacy.events.length, accounted: legacyEventsAccounted, ...legacyOutcomes.events },
   legacyTasks: { source: legacy.tasks.length, ...legacyOutcomes.tasks },
   legacyPersonalTasks: { source: legacy.personalTasks.length, ...legacyOutcomes.personalTasks },
   legacyComments: { source: legacy.comments.length, ...legacyOutcomes.comments },
   legacyMilestones: { source: legacy.milestones.length, ...legacyOutcomes.milestones },
   legacyMoods: { source: legacy.userMoods.length, ...legacyOutcomes.userMoods },
   targetTotals: {
    mu_users: targetUsers.size,
    mu_spaces: targetSpaces.size,
    mu_members: targetMembers.length,
    mu_records: targetRecords.size,
    mu_goals: keptGoals.length,
    mu_goal_sessions: keptGoalSessions.length,
    mu_goal_progress: keptGoalProgress.length,
    mu_period_cycles: keptCycles.length,
    mu_cycle_days: keptCycleDays.length,
    mu_cycle_settings: keptCycleSettings.length,
    mu_private_preferences: keptPrivatePrefs.length,
    mu_notice_preferences: keptNoticePrefs.length,
    mu_feedback_reports: keptFeedbackReports.length,
    mu_feedback_attachments: keptFeedbackAttachments.length,
    mu_account_deletions: scrubbedDeletions.length,
    ops_entitlements: keptEntitlements.length,
   },
  };

  for (const [label, check] of [
   ['stagingUsers', reports.reconciliation.stagingUsers],
   ['legacyMembers', reports.reconciliation.legacyMembers],
   ['stagingRecords', reports.reconciliation.stagingRecords],
   ['legacyEvents', reports.reconciliation.legacyEvents],
  ]) {
   if (check.source !== check.accounted) {
    reports.verification.unaccountedDiscrepancies.push({ label, source: check.source, accounted: check.accounted });
   }
  }

  // 9. Apply Transactionally to Target DB (only when dryRun === false)
  if (!dryRun) {
   if (!targetDbPath) throw new Error('targetDbPath is required when dryRun is false.');
   mkdirSync(dirname(targetDbPath), { recursive: true });
   const targetDb = new DatabaseSync(targetDbPath);
   try {
    initTargetSchema(targetDb, migrationsDir);
    targetDb.exec('PRAGMA foreign_keys = ON;');
    targetDb.exec('BEGIN IMMEDIATE;');
    try {
     const insUser = targetDb.prepare(
      'INSERT OR IGNORE INTO mu_users(id,email,name,password,verified,available_start,available_end,free_until) VALUES(?,?,?,?,?,?,?,?)'
     );
     for (const u of targetUsers.values()) {
      insUser.run(u.id, u.email, u.name, u.password, u.verified, u.available_start, u.available_end, u.free_until);
     }

     const insSpace = targetDb.prepare('INSERT OR IGNORE INTO mu_spaces(id,kind,active) VALUES(?,?,?)');
     for (const s of targetSpaces.values()) {
      insSpace.run(s.id, s.kind, s.active);
     }

     const insMember = targetDb.prepare(
      'INSERT INTO mu_members(user_id,space_id,kind) SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM mu_members WHERE user_id=? AND space_id=?)'
     );
     for (const m of targetMembers) {
      insMember.run(m.user_id, m.space_id, m.kind, m.user_id, m.space_id);
     }

     const insRecord = targetDb.prepare(
      'INSERT OR IGNORE INTO mu_records(id,space_id,owner_id,kind,body,revision,updated) VALUES(?,?,?,?,?,?,?)'
     );
     for (const r of targetRecords.values()) {
      insRecord.run(r.id, r.space_id, r.owner_id, r.kind, r.body, r.revision, r.updated);
     }

     const insGoal = targetDb.prepare(
      'INSERT OR IGNORE INTO mu_goals(id,owner_id,space_id,title,icon,color,unit,target,start_date,deadline,period,session_minutes,priority,mode,status,weekdays,preferred_start,preferred_end,excluded_dates,excluded_ranges,daily_limit,break_minutes,reminders,revision,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
     );
     for (const g of keptGoals) {
      const sp = stagingSpaceIdToTarget.get(g.space_id) || userSoloSpace.get(g.owner_id);
      insGoal.run(
       g.id, g.owner_id, sp, g.title, g.icon, g.color, g.unit, g.target, g.start_date, g.deadline, g.period,
       g.session_minutes, g.priority, g.mode, g.status, g.weekdays, g.preferred_start, g.preferred_end,
       g.excluded_dates, g.excluded_ranges ?? '[]', g.daily_limit, g.break_minutes, g.reminders,
       g.revision, g.created_at, g.updated_at
      );
     }

     const insSession = targetDb.prepare(
      'INSERT OR IGNORE INTO mu_goal_sessions(id,goal_id,date,start,end,status,source,created_by,revision,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)'
     );
     for (const s of keptGoalSessions) {
      insSession.run(s.id, s.goal_id, s.date, s.start, s.end, s.status, s.source, s.created_by, s.revision, s.created_at);
     }

     const insProgress = targetDb.prepare(
      'INSERT OR IGNORE INTO mu_goal_progress(id,goal_id,user_id,amount,occurred_at,source,session_id,created_at) VALUES(?,?,?,?,?,?,?,?)'
     );
     for (const p of keptGoalProgress) {
      insProgress.run(p.id, p.goal_id, p.user_id, p.amount, p.occurred_at, p.source, p.session_id, p.created_at);
     }

     const insRej = targetDb.prepare(
      'INSERT OR IGNORE INTO mu_goal_rejections(goal_id,date,start,user_id) VALUES(?,?,?,?)'
     );
     for (const r of keptGoalRejections) {
      insRej.run(r.goal_id, r.date, r.start, r.user_id);
     }

     const insPriv = targetDb.prepare(
      'INSERT OR IGNORE INTO mu_private_preferences(user_id,gender,birth_date,period_tracker) VALUES(?,?,?,?)'
     );
     for (const p of keptPrivatePrefs) {
      insPriv.run(p.user_id, p.gender, p.birth_date, p.period_tracker);
     }

     const insCycle = targetDb.prepare(
      'INSERT OR IGNORE INTO mu_period_cycles(id,user_id,start_date,end_date,flow,symptoms,mood,created_at,note,start_only) VALUES(?,?,?,?,?,?,?,?,?,?)'
     );
     for (const c of keptCycles) {
      insCycle.run(
       c.id, c.user_id, c.start_date, c.end_date, c.flow, c.symptoms, c.mood, c.created_at, c.note ?? '', c.start_only ?? 0
      );
     }

     const insCycleDay = targetDb.prepare(
      'INSERT OR IGNORE INTO mu_cycle_days(user_id,day,symptoms,mood) VALUES(?,?,?,?)'
     );
     for (const d of keptCycleDays) {
      insCycleDay.run(d.user_id, d.day, d.symptoms, d.mood);
     }

     const insCycleSet = targetDb.prepare(
      'INSERT OR IGNORE INTO mu_cycle_settings(user_id,enabled,show_dots,cycle_length,period_length) VALUES(?,?,?,?,?)'
     );
     for (const s of keptCycleSettings) {
      insCycleSet.run(s.user_id, s.enabled, s.show_dots, s.cycle_length, s.period_length);
     }

     const insNoticePref = targetDb.prepare(
      'INSERT OR IGNORE INTO mu_notice_preferences(user_id,settings) VALUES(?,?)'
     );
     for (const n of keptNoticePrefs) {
      insNoticePref.run(n.user_id, n.settings);
     }

     const insEnt = targetDb.prepare(
      'INSERT OR IGNORE INTO ops_entitlements(user_id,entitlement,expires_at) VALUES(?,?,?)'
     );
     for (const e of keptEntitlements) {
      insEnt.run(e.user_id, e.entitlement, e.expires_at);
     }

     const insDel = targetDb.prepare(
      'INSERT OR IGNORE INTO mu_account_deletions(user_id,receipt_hash,deleted_at,state,access_token_enc,refresh_token_enc,channels,attempts,next_attempt,lease_until) VALUES(?,?,?,?,?,?,?,?,?,?)'
     );
     for (const d of scrubbedDeletions) {
      insDel.run(
       d.user_id, d.receipt_hash, d.deleted_at, d.state,
       d.access_token_enc, d.refresh_token_enc, d.channels, d.attempts, d.next_attempt, d.lease_until
      );
     }

     targetDb.exec('COMMIT;');
    } catch (err) {
     targetDb.exec('ROLLBACK;');
     throw err;
    }

    // Post-apply integrity & FK verification
    const fkErrors = targetDb.prepare('PRAGMA foreign_key_check').all();
    const integrity = targetDb.prepare('PRAGMA integrity_check').get();
    reports.verification.applied = true;
    reports.verification.foreignKeyErrors = fkErrors.length;
    reports.verification.integrityCheck = integrity?.integrity_check || 'unknown';
   } finally {
    targetDb.close();
   }
  }

  if (reportDir) {
   mkdirSync(reportDir, { recursive: true });
   writeFileSync(join(reportDir, 'migration-report.json'), JSON.stringify(reports, null, 2) + '\n', 'utf8');
  }

  return reports;
 } finally {
  legacyDb.close();
  stagingDb.close();
 }
}

// CLI entrypoint
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
 const args = process.argv.slice(2);
 const getArg = flag => {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : null;
 };
 const legacyDbPath = getArg('--legacy');
 const stagingDbPath = getArg('--staging');
 const targetDbPath = getArg('--target');
 const configPath = getArg('--config');
 const reportDir = getArg('--report-dir');
 const apply = args.includes('--apply');

 if (!legacyDbPath || !stagingDbPath) {
  console.error('Usage: node scripts/production-migration/migrate.mjs --legacy <rooz.sqlite> --staging <staging.sqlite> [--target <out.sqlite>] [--config <config.json>] [--report-dir <dir>] [--apply]');
  process.exit(1);
 }
 const config = configPath ? JSON.parse(readFileSync(configPath, 'utf8')) : {};
 const report = runUnifiedMigration({
  legacyDbPath,
  stagingDbPath,
  targetDbPath,
  config,
  dryRun: !apply,
  reportDir,
 });
 console.log(JSON.stringify({
  dryRun: report.metadata.dryRun,
  reconciliation: report.reconciliation,
  ambiguousIdentities: report.ambiguousIdentities.length,
  conflicts: report.conflicts.length,
  duplicates: report.duplicates.length,
  verification: report.verification,
 }, null, 2));
 if (report.verification.foreignKeyErrors > 0 || report.verification.unaccountedDiscrepancies.length > 0) {
  process.exit(2);
 }
}
