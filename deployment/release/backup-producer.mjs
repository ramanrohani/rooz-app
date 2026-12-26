// Isolated operator workstation only. Does not sign, migrate, upload, restore, or alter any DB/key.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { ACCOUNT, DBS, TARGET, checkout, demand, digest } from './backup-gate.mjs';

const api = 'https://api.cloudflare.com/client/v4/accounts/' + ACCOUNT;
const mark = x => typeof x === 'string' && x.length <= 320 && /^[0-9a-f]+(?:-[0-9a-f]+)+$/i.test(x);
const root = fileURLToPath(new URL('../../', import.meta.url));
const maxBytes = 128 * 1024 * 1024; // fail closed; larger DBs need a reviewed streaming restore
const headers = token => ({ Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' });
async function ask(url, token, body, request = fetch) {
  const res = await request(url, {method: body ? 'POST' : 'GET', headers: headers(token), redirect: 'error',
    signal: AbortSignal.timeout(12000), ...(body ? {body: JSON.stringify(body)} : {})});
  demand(res.ok, 'provider response');
  const payload = await res.json();
  demand(payload.success === true && payload.result != null, 'provider operation');
  return payload.result;
}
export async function downloadExport(id, token, request = fetch, sleep = delay) {
  demand(DBS.some(d => d[2] === id), 'export identity');
  const url = api + '/d1/database/' + id + '/export';
  let bookmark;
  for (let i = 0; i < 120; ++i) {
    const body = {output_format: 'polling', ...(bookmark ? {current_bookmark: bookmark} : {})};
    const r = await ask(url, token, body, request);
    demand(r.type === 'export' && r.success === true && mark(r.at_bookmark) &&
      (!bookmark || bookmark === r.at_bookmark), 'export identity or bookmark changed');
    bookmark = r.at_bookmark;
    if (r.status === 'complete') {
      const signed = new URL(r.result?.signed_url);
      demand(signed.protocol === 'https:' && !signed.username && !signed.password && !signed.port && !signed.hash &&
        signed.hostname.endsWith('.r2.cloudflarestorage.com'), 'expected provider object host');
      // Never forward the bearer header to a presigned URL. Never log that URL.
      const res = await request(signed, {method: 'GET', redirect: 'error', signal: AbortSignal.timeout(65000)});
      demand(res.ok && res.body && !res.headers.get('content-type')?.includes('text/html') &&
        Number(res.headers.get('content-length') || 0) <= maxBytes, 'export download');
      return res.body;
    }
    demand(r.status === 'active', 'export not active');
    await sleep(1000);
  }
  throw Error('Timed out polling export');
}
export const schemaQuery = "SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' AND tbl_name NOT GLOB '_cf_*' AND sql IS NOT NULL ORDER BY type COLLATE BINARY,name COLLATE BINARY";
export function inventoryDigest(schema, counts) {
  return digest(JSON.stringify([schema.map(o => [o.type,o.name,o.tbl_name,o.sql]), counts]));
}
async function inventory(id, token) {
  const url = api + '/d1/database/' + id + '/query';
  async function query(sql) {
    const a = await ask(url, token, {sql});
    demand(a.length === 1 && a[0].success === true && Array.isArray(a[0].results), 'read-only inventory query');
    return a[0].results;
  }
  const schema = await query(schemaQuery);
  const tables = schema.filter(o => o.type === 'table').map(o => o.name);
  demand(tables.length > 0 && tables.length <= 100 && tables.includes('d1_migrations') &&
    tables.every(n => /^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(n)), 'inventory user tables');
  const rows = await query('SELECT ' + tables.map((n,i) => '(SELECT COUNT(*) FROM "' + n + '") AS "t' + i + '"').join(','));
  const counts = tables.map((_,i) => rows[0]?.['t' + i]);
  demand(counts.every(n => Number.isSafeInteger(n) && n >= 0), 'inventory counts');
  const applied = (await query('SELECT name FROM d1_migrations ORDER BY id')).map(r => r.name);
  demand(applied.length > 0 && applied.every(n => /^\d{4}_[a-z0-9_]+\.sql$/.test(n)), 'migration receipts');
  return {sourceInventorySha256: inventoryDigest(schema, counts), applied};
}
async function encrypted(body, recipient, path) {
  const h = createHash('sha256'), plain = createHash('sha256');
  let size = 0;
  const enc = spawn('age', ['-e','-r',recipient], {stdio:['pipe','pipe','ignore'], env:{PATH:process.env.PATH, LANG:'C'}});
  const done = new Promise((ok,fail) => { enc.once('error', fail); enc.once('exit',(n) => n === 0 ? ok() : fail(Error('encryption failed'))); });
  const bound = new Transform({transform(chunk, _, cb) { size += chunk.length; if (size > maxBytes) return cb(Error('export cap')); plain.update(chunk); cb(null, chunk); }});
  const hashStream = new Transform({transform(c, _, cb) { h.update(c); cb(null, c); }});
  const output = createWriteStream(path, {flags:'wx',mode:0o600});
  try {
    await Promise.all([pipeline(Readable.fromWeb(body), bound, enc.stdin), pipeline(enc.stdout, hashStream, output), done]);
  } catch (err) { enc.kill(); throw err; }
  demand(size > 0, 'empty export');
  return {cipherSha256:h.digest('hex'), sourceSqlSha256:plain.digest('hex')};
}
export async function collect(env) {
  demand(env.ROOZ_RELEASE_TARGET === TARGET && env.ROOZ_EXCLUSIVE_MAINTENANCE === 'CONFIRMED-ALL-WRITERS-QUIESCED' &&
    /^[a-f0-9]{40}$/.test(env.ROOZ_RELEASE_SHA || '') && env.ROOZ_D1_EXPORT_TOKEN?.length > 0 &&
    /^(?:age1[023456789acdefghjklmnpqrstuvwxyz]{58}|age1pq1[023456789acdefghjklmnpqrstuvwxyz]{100,2400})$/.test(env.ROOZ_BACKUP_AGE_RECIPIENT || '') &&
    typeof env.ROOZ_PRIVATE_BACKUP_PARENT === 'string', 'owner prerequisites');
  checkout(env.ROOZ_RELEASE_SHA);
  const parent = realpathSync(env.ROOZ_PRIVATE_BACKUP_PARENT);
  const privateDir = lstatSync(parent);
  demand(privateDir.isDirectory() && (privateDir.mode & 0o077) === 0 &&
    !(parent + sep).startsWith(resolve(root) + sep), 'private storage outside checkout');
  const probe = spawnSync('age',['-e','-r',env.ROOZ_BACKUP_AGE_RECIPIENT],{input:'backup preflight',
    stdio:['pipe','ignore','ignore'],env:{PATH:process.env.PATH,LANG:'C'},timeout:5000});
  demand(!probe.error && probe.status === 0, 'installed age did not accept the owner recipient');
  const token = env.ROOZ_D1_EXPORT_TOKEN;
  for (const [,name,id] of DBS) {
    const db = await ask(api + '/d1/database/' + id, token);
    demand(db.uuid === id && db.name === name, 'live database identity');
  }
  const startedAt = new Date().toISOString();
  const dir = join(parent, 'rooz-staging-' + Date.now());
  mkdirSync(dir, {mode:0o700}); // no reuse, overwrite or completion on a partial capture
  const databases = [];
  for (const [binding,name,id] of DBS) {
    const base = api + '/d1/database/' + id;
    const {bookmark} = await ask(base + '/time_travel/bookmark', token);
    demand(mark(bookmark), 'separate Time Travel bookmark unavailable');
    const before = await inventory(id, token);
    const body = await downloadExport(id, token);
    const digests = await encrypted(body, env.ROOZ_BACKUP_AGE_RECIPIENT, join(dir, binding + '.sql.age'));
    const after = await inventory(id, token);
    demand(JSON.stringify(before) === JSON.stringify(after), 'source schema/row counts changed');
    databases.push({binding,name,id,capturedAt:new Date().toISOString(),timeTravelBookmark:bookmark,...digests,...before});
  }
  writeFileSync(join(dir,'capture.json'), JSON.stringify({kind:'rooz.d1.capture.v1',account:ACCOUNT,worker:TARGET,
    sha:env.ROOZ_RELEASE_SHA,startedAt,databases}), {flag:'wx',mode:0o600});
  return true;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    demand(process.argv.length === 3 && process.argv[2] === '--owner-authorized-staging-export', 'no implicit exports');
    await collect(process.env);
    console.log('Three encrypted captures completed. Immutable custody, independent offline restore and owner signature are still required.');
  } catch { console.error('Backup capture blocked or incomplete; do not use partial output. No migration was run.'); process.exitCode=1; }
}
