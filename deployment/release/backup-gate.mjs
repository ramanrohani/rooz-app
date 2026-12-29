// Offline gate only. No Cloudflare, network, SQL execution, signing, writes or backup keys here.
import { createHash, createPublicKey, verify } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const ACCOUNT = 'ab5fe0581d2bc199e6550ddaaef27565';
export const REPO = 'ramanrohani/rooz-app';
export const TARGET = 'rooz-staging';
export const DBS = Object.freeze([
  ['DB', TARGET, '025e94e3-8371-4dd3-8d61-b5f32070f355', 'staging-migrations'],
  ['DELETION_LEDGER_DB', 'rooz-staging-deletion-ledger', '535acfcb-8760-420b-9461-694961d5d39d', 'deletion-ledger-migrations'],
  ['DELETION_CHECKPOINT_DB', 'rooz-staging-deletion-checkpoint', '76a6e43e-be4f-4aed-944b-9221cad91c4e', 'deletion-ledger-migrations'],
].map(Object.freeze));
const WINDOW = 15 * 60 * 1000;
const SHA = /^[0-9a-f]{40}$/;
const HASH = /^[0-9a-f]{64}$/;
const FILENAME = /^\d{4}_[a-z][a-z0-9_]*\.sql$/;
const BOOKMARK = /^[a-f0-9]{1,64}(?:-[a-f0-9]{1,64}){1,10}$/i;
const ALLOW = new Map([
  ['0011_account_deletion.sql', '766c1dba373eec22277af90469bd78e0a131e004afaae7f77569c4b5929e19d0'],
  ['0012_feedback_system.sql', '2c6ed84ff33e2db6a43b8533b63105c82823933506a0478d5b47e639a9e1fd82'],
]);
export function demand(ok, field) { if (!ok) throw new Error('Backup gate refused: ' + field); }
export const digest = value => createHash('sha256').update(value).digest('hex');
const exact = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const keys = (o, ...allowed) => o && typeof o === 'object' && !Array.isArray(o) &&
  exact(Object.keys(o).sort(), allowed.sort());
const str = (r, x) => typeof x === 'string' && r.test(x);
const hash = x => str(HASH, x);
const timestamp = x => typeof x === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x) &&
  Number.isFinite(Date.parse(x)) && new Date(x).toISOString() === x;
const list = (x, max) => Array.isArray(x) && x.length <= max;
export const planDigest = names => digest(JSON.stringify([DBS[0][2], names.map(n => [n, ALLOW.get(n)])]));
function git(...args) {
  return execFileSync('git', args, {cwd: root, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 2 ** 23});
}
export function checkout(sha) {
  demand(str(SHA, sha) && git('rev-parse', 'HEAD').toString().trim() === sha, 'candidate is not HEAD');
  const blob = p => git('show', sha + ':' + p);
  const path = 'deployment/wrangler.staging.json';
  const trusted = blob(path);
  demand(trusted.equals(readFileSync(root + path)), 'working config is not the candidate config');
  const cfg = JSON.parse(trusted);
  demand(cfg.name === TARGET && cfg.vars?.APP_ENV === 'staging' &&
    cfg.vars.APP_ORIGIN === 'https://therealraman.shop' &&
    exact(cfg.d1_databases.map(d => [d.binding, d.database_name, d.database_id, d.migrations_dir]),
      DBS.map(([b, n, id, dir]) => [b, n, id, '../' + dir])), 'candidate D1 bindings');
  const result = {};
  for (const dir of new Set(DBS.map(d => d[3]))) {
    const files = git('ls-tree', '-z', sha, dir + '/').toString().split('\0').filter(Boolean).map(entry => {
      const [metadata, p] = entry.split('\t');
      const name = p?.slice(dir.length + 1);
      demand(metadata.startsWith('100644 blob ') && p === dir + '/' + name && str(FILENAME, name), 'migration tree');
      demand(lstatSync(root + p).isFile() && blob(p).equals(readFileSync(root + p)), 'migration differs from revision');
      return [name, digest(blob(p))];
    });
    demand(files.length > 0 && files.every(([n], i) => Number(n.slice(0, 4)) === i + 1), 'migration catalog');
    result[dir] = Object.fromEntries(files);
  }
  return result;
}

// The receipt is a closed schema. The signature covers original payload bytes, not a reserialization.
export function verifyReceipt(envelope, expected, catalog, now = Date.now()) {
  demand(expected.repo === REPO && expected.target === TARGET && str(SHA, expected.sha) &&
    str(/^[1-9]\d{0,19}:[1-9]\d{0,5}$/, expected.run) && hash(expected.planSha256), 'protected release context');
  demand(keys(envelope, 'payload', 'signature') && str(/^[A-Za-z0-9_-]{1,50000}$/, envelope.payload) &&
    str(/^[A-Za-z0-9_-]{86}$/, envelope.signature), 'receipt envelope');
  demand(str(/^-----BEGIN PUBLIC KEY-----\r?\n/, expected.publicKey), 'protected public key');
  const key = createPublicKey(expected.publicKey);
  const bytes = Buffer.from(envelope.payload, 'base64url');
  const signature = Buffer.from(envelope.signature, 'base64url');
  demand(bytes.toString('base64url') === envelope.payload && signature.toString('base64url') === envelope.signature &&
    key.asymmetricKeyType === 'ed25519' && verify(null, bytes, key, signature), 'receipt signature');
  const r = JSON.parse(bytes);
  demand(keys(r, 'kind', 'repository', 'worker', 'account', 'sha', 'run', 'startedAt', 'verifiedAt', 'expiresAt',
    'plan', 'planSha256', 'databases', 'escrow', 'maintenance'), 'receipt schema');
  demand(r.kind === 'rooz.d1.pre-migration.v1' && r.repository === REPO && r.worker === TARGET && r.account === ACCOUNT &&
    r.sha === expected.sha && r.run === expected.run && r.planSha256 === expected.planSha256, 'receipt release identity');
  demand([r.startedAt, r.verifiedAt, r.expiresAt].every(timestamp) && Date.parse(r.startedAt) <= Date.parse(r.verifiedAt) &&
    Date.parse(r.verifiedAt) <= now && now < Date.parse(r.expiresAt) &&
    Date.parse(r.expiresAt) - Date.parse(r.startedAt) <= WINDOW, 'fresh uninterrupted backup window');
  demand(r.maintenance === 'all-writers-and-crons-quiesced-until-migration' &&
    keys(r.escrow, 'encryptedExportKeyRecovered', 'deletionKeysRecovered', 'checkpointSha256', 'scrubProofSha256') &&
    r.escrow.encryptedExportKeyRecovered === true && r.escrow.deletionKeysRecovered === true &&
    hash(r.escrow.checkpointSha256) && hash(r.escrow.scrubProofSha256), 'independent key and deletion recovery');
  demand(list(r.plan, ALLOW.size) && r.plan.length > 0 && r.plan.every(n => ALLOW.has(n) &&
    ALLOW.get(n) === catalog[DBS[0][3]][n]) && planDigest(r.plan) === r.planSha256, 'approved forward SQL bytes');
  demand(Array.isArray(r.databases) && r.databases.length === DBS.length, 'three exact databases');
  const cipherDigests = new Set();
  for (let i = 0; i < DBS.length; ++i) {
    const [binding, name, id, dir] = DBS[i], d = r.databases[i];
    demand(keys(d, 'binding', 'name', 'id', 'timeTravelBookmark', 'capturedAt', 'cipherSha256', 'retainedVersionSha256',
      'restore', 'applied') && d.binding === binding && d.name === name && d.id === id, 'backup DB identity/order');
    demand(str(BOOKMARK, d.timeTravelBookmark) && timestamp(d.capturedAt) && d.capturedAt >= r.startedAt &&
      d.capturedAt <= r.verifiedAt && hash(d.cipherSha256) && hash(d.retainedVersionSha256) &&
      !cipherDigests.has(d.cipherSha256), 'provider bookmark and distinct retained ciphertext');
    cipherDigests.add(d.cipherSha256);
    demand(keys(d.restore, 'method', 'recoveredCipherSha256', 'integrity', 'foreignKeys', 'sourceInventorySha256', 'restoredInventorySha256') &&
      d.restore.method === 'off-provider-immutable-reread-age-decrypt-offline-sqlite' &&
      d.restore.recoveredCipherSha256 === d.cipherSha256 && d.restore.integrity === 'ok' && d.restore.foreignKeys === 0 &&
      hash(d.restore.sourceInventorySha256) && d.restore.sourceInventorySha256 === d.restore.restoredInventorySha256, 'verified isolated restore');
    let names = Object.keys(catalog[dir]);
    // The older deployment deliberately may have deferred Telegram 0009. It cannot be applied by this gate.
    if (i === 0 && Array.isArray(d.applied) && !d.applied.includes('0009_telegram_webhook_updates.sql')) {
      names = names.filter(n => n !== '0009_telegram_webhook_updates.sql');
    }
    demand(list(d.applied, names.length) && d.applied.length > 0 && exact(d.applied, names.slice(0, d.applied.length)), 'restored migration prefix');
    if (i === 0) demand(exact(r.plan, names.slice(d.applied.length, d.applied.length + r.plan.length)), 'migration is not the immediate forward suffix');
    else demand(exact(names, d.applied), 'ledger or checkpoint migration not current');
  }
  return {plan: r.plan, planSha256: r.planSha256, receiptSha256: digest(bytes), applied: r.databases.map(d => [...d.applied]), expiresAt: r.expiresAt};
}

export function verifyFromEnvironment(env = process.env) {
  const file = env.ROOZ_BACKUP_RECEIPT;
  demand(typeof file === 'string' && lstatSync(file).isFile() && lstatSync(file).size <= 65536, 'receipt file');
  const expected = {repo: env.GITHUB_REPOSITORY, target: env.ROOZ_RELEASE_TARGET, sha: env.ROOZ_RELEASE_SHA,
    run: env.ROOZ_RELEASE_RUN_ID, planSha256: env.ROOZ_MIGRATION_PLAN_SHA256, publicKey: env.ROOZ_BACKUP_VERIFY_KEY};
  return verifyReceipt(JSON.parse(readFileSync(file, 'utf8')), expected, checkout(expected.sha));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    demand(process.argv.length === 3 && process.argv[2] === 'verify', 'only offline verify supported');
    const r = verifyFromEnvironment();
    console.log('Authenticated pre-migration backup evidence verified. No migration was run. Receipt SHA-256: ' + r.receiptSha256);
  } catch { console.error('Pre-migration backup gate blocked. No migration was run.'); process.exitCode = 1; }
}
