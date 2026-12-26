import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ACCOUNT, DBS, REPO, TARGET, checkout, digest, planDigest, verifyReceipt } from '../deployment/release/backup-gate.mjs';
import { downloadExport, inventoryDigest } from '../deployment/release/backup-producer.mjs';
import { assemble } from '../deployment/release/backup-attest.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const sha = execFileSync('git',['rev-parse','HEAD'],{cwd:root}).toString().trim();
const catalog = checkout(sha);
const {privateKey,publicKey} = generateKeyPairSync('ed25519'); // ephemeral synthetic identity
const run = '123:1', now = Date.now();
const iso = ms => new Date(now + ms).toISOString();
const plan = ['0011_account_deletion.sql','0012_feedback_system.sql'];
const expected = {repo:REPO,target:TARGET,sha,run,planSha256:planDigest(plan),
  publicKey:publicKey.export({type:'spki',format:'pem'})};
function fixtures() {
  const databases = DBS.map(([binding,name,id,dir], i) => ({
    binding,name,id,timeTravelBookmark:'00000-00001-ab12',capturedAt:iso(-2000),cipherSha256:digest('cipher'+i),
    sourceInventorySha256:digest('inventory'+i), applied:Object.keys(catalog[dir]).slice(0,i ? 1 : 10),
  }));
  const cap = {kind:'rooz.d1.capture.v1',worker:TARGET,account:ACCOUNT,sha,startedAt:iso(-3000),databases};
  const captureSha256 = digest(JSON.stringify(cap));
  const drill = {kind:'rooz.d1.offline-drill.v1',captureSha256,verifiedAt:iso(-1000),
    databases:databases.map(d => ({binding:d.binding,id:d.id,applied:d.applied,restore:{
      method:'off-provider-immutable-reread-age-decrypt-offline-sqlite',recoveredCipherSha256:d.cipherSha256,
      sourceInventorySha256:d.sourceInventorySha256,restoredInventorySha256:d.sourceInventorySha256,integrity:'ok',foreignKeys:0}}))};
  const custody = {kind:'rooz.d1.owner-custody.v1',captureSha256,repository:REPO,sha,worker:TARGET,run,plan:[...plan],
    unchangedExclusiveMaintenance:true,recoveredOriginalAgeIdentityFromEscrow:true,recoveredAllOriginalApplicationKeysFromEscrow:true,
    independentAuthenticatedCheckpointSha256:digest('checkpoint'),completedDeletionScrubProofSha256:digest('scrub'),
    immutableVersions:databases.map((d,i) => ({binding:d.binding,id:d.id,versionRecordSha256:digest('retained snapshot '+i),cipherSha256:d.cipherSha256}))};
  const ctx = {...expected,scrubProofSha256:digest('scrub')};
  return {cap,drill,custody,ctx,payload:assemble(cap,drill,custody,iso(0),ctx)};
}
function envelope(r,k = privateKey) {
  const bytes = Buffer.from(JSON.stringify(r));
  return {payload:bytes.toString('base64url'),signature:sign(null,bytes,k).toString('base64url')};
}
const verify = (r,c = expected) => verifyReceipt(envelope(r),c,catalog,now);
test('immutable-retrieval/restore evidence + valid external signature + pinned candidate exact forward plan pass',() => {
  const f = fixtures(), result = verify(f.payload);
  assert.deepEqual(result.plan,plan);
  assert.equal(result.planSha256,expected.planSha256);
  assert.deepEqual(result.applied[0],Object.keys(catalog['staging-migrations']).slice(0,10));
});
for (const [label,change] of [
  ['apex production', r => {r.worker='roozama-public-calendar';}],
  ['authorization on other SHA', r => {r.sha='0'.repeat(40);}],
  ['other run',r => {r.run='123:2';}],
  ['wrong repository',r => {r.repository='someone/else';}],
  ['fresh isolated DB or arbitrary DB',r => {r.databases[0].id='63665524-fdac-40ce-b32c-ae502b89eeb2';}],
  ['missing witness',r => {r.databases.pop();}],
  ['wrong DB order',r => {r.databases.reverse();}],
  ['duplicated ciphertext',r => {r.databases[1].cipherSha256=r.databases[0].cipherSha256;}],
  ['time travel without independent restore',r => {delete r.databases[0].restore;}],
  ['bad time travel bookmark',r => {r.databases[1].timeTravelBookmark='';}],
  ['tampered restore hash',r => {r.databases[1].restore.recoveredCipherSha256=digest('different');}],
  ['unmatched schema/data inventory',r => {r.databases[2].restore.sourceInventorySha256=digest('wrong');}],
  ['foreign key violation',r => {r.databases[2].restore.foreignKeys=1;}],
  ['no immutable evidence',r => {r.databases[0].retainedVersionSha256='latest';}],
  ['missing key escrow yesterday',r => {r.escrow.deletionKeysRecovered=false;}],
  ['missing deletion checkpoint',r => {delete r.escrow.checkpointSha256;}],
  ['unfrozen operations',r => {r.maintenance='pending';}],
  ['expired receipt',r => {r.expiresAt=iso(-1);}],
  ['backup older than expiry window',r => {r.startedAt=iso(-900001);}],
  ['clock in future',r => {r.verifiedAt=iso(1000);}],
  ['exact plan not bound',r => {r.planSha256=digest('other plan');}],
  ['downgrade/already applied',r => {r.databases[0].applied.push(plan[0]);}],
  ['unknown history gap',r => {r.databases[0].applied.splice(2,1);}],
  ['unknown extra field with sensitive text',r => {r.sql='must never be logged';}],
  ['not a supported migration identity',r => {r.plan=['../staging-migrations/foo.sql'];}],
]) test('refuses signed but invalid receipt: '+label,() => {
  const r=fixtures().payload; change(r); assert.throws(() => verify(r));
});
test('wrong signer, SHA, release target, explicit plan, or changed candidate file content cannot pass',() => {
  const r=fixtures().payload;
  assert.throws(() => verifyReceipt(envelope(r,generateKeyPairSync('ed25519').privateKey),expected,catalog,now));
  for (const patch of [{sha:'0'.repeat(40)},{target:'production'},{planSha256:digest('other plan')},{run:'123:2'}]) {
    assert.throws(() => verify(r,{...expected,...patch}));
  }
  const edited = structuredClone(catalog);
  edited['staging-migrations'][plan[0]]=digest('changed');
  assert.throws(() => verifyReceipt(envelope(r),expected,edited,now));
});
test('receipt assembly refuses cross-DB restores, synthetic custody claims without evidence, expired drills',() => {
  const f=fixtures();
  assert.throws(() => assemble(f.cap,f.drill,{...f.custody,completedDeletionScrubProofSha256:digest('other')},iso(0),f.ctx));
  f.drill.databases.reverse();
  assert.throws(() => assemble(f.cap,f.drill,f.custody,iso(0),f.ctx));
  const g=fixtures();
  assert.throws(() => assemble(g.cap,g.drill,g.custody,iso(1000000),g.ctx));
});
test('old staging may have intentionally skipped Telegram 0009; that migration is never authorized here',() => {
  const r=fixtures().payload;
  r.databases[0].applied.splice(8,1);
  assert.deepEqual(verify(r).plan,plan);
  r.plan=['0009_telegram_webhook_updates.sql'];
  assert.throws(() => verify(r));
});
test('REST export polls the exact ID/bookmark; GET of the signed URL has no bearer and no redirects',async () => {
  const calls=[], id=DBS[0][2];
  const count = (x) => Response.json({success:true,result:x});
  const body = await downloadExport(id,'synthetic-only',async (u,opts) => {
    calls.push([String(u),opts]);
    if(calls.length===1) return count({type:'export',success:true,status:'active',at_bookmark:'ab-cd'});
    if(calls.length===2) return count({type:'export',success:true,status:'complete',at_bookmark:'ab-cd',result:{
      signed_url:'https://fixture.r2.cloudflarestorage.com/synthetic?test=1'}});
    return new Response('synthetic data');
  },async () => {});
  assert.equal(await new Response(body).text(),'synthetic data');
  assert.equal(calls.length,3);
  assert.equal(calls[0][0],calls[1][0]);
  assert.ok(calls[0][0].endsWith('/'+id+'/export'));
  assert.deepEqual(JSON.parse(calls[1][1].body),{output_format:'polling',current_bookmark:'ab-cd'});
  assert.equal(calls[2][1].headers,undefined);assert.equal(calls[2][1].redirect,'error');
});
test('never exports unpinned DB or forwards bearer to an unapproved storage host',async () => {
  let n=0;
  async function fake(){n++;return Response.json({success:true,result:{success:true,type:'export',status:'complete',
    at_bookmark:'ab-cd',result:{signed_url:'https://example.org/object'}}});}
  await assert.rejects(downloadExport('unknown','fixture',fake));
  assert.equal(n,0);
  await assert.rejects(downloadExport(DBS[1][2],'fixture',fake));assert.equal(n,1);
});
test('actual local SQLite round-trip (no provider): exact source schema/count hash, restored receipts and FK check',() => {
  const py = [
    "import runpy,sys,json",
    "m=runpy.run_path('deployment/release/backup-restore.py')",
    "d=b\"CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY,name TEXT);INSERT INTO d1_migrations VALUES(1,'0001_test.sql');\"",
    "print(json.dumps(m['verify_sql'](d)))",
    "try: m['verify_sql'](d + b'CREATE TABLE rel(id INTEGER REFERENCES d1_migrations(id)); INSERT INTO rel VALUES(2);')",
    "except ValueError: pass",
    "else: sys.exit(2)",
  ].join('\n');
  const res=spawnSync('python3',['-B','-c',py],{encoding:'utf8',cwd:root});
  assert.equal(res.status,0);
  const out=JSON.parse(res.stdout);
  assert.deepEqual(out,[inventoryDigest([{type:'table',name:'d1_migrations',tbl_name:'d1_migrations',
    sql:'CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY,name TEXT)'}],[1]),['0001_test.sql']]);
});
test('real CLI entry rejects missing receipt and rejects publish/apply switches without touching any providers',() => {
  for(const args of [['verify'],['apply'],[]]){
    const p=spawnSync(process.execPath,['deployment/release/backup-gate.mjs',...args],
      {cwd:root,encoding:'utf8',env:{PATH:process.env.PATH}});
    assert.equal(p.status,1);assert.match(p.stderr,/blocked/);
  }
});
test('legacy migration write switches fail before any credentials, provider call or bootstrap',async () => {
  const p=spawnSync(process.execPath,['deployment/staging-migrate-0011.mjs','--apply-to-rooz-staging'],
    {cwd:root,encoding:'utf8',env:{PATH:process.env.PATH}});
  assert.equal(p.status,1);assert.match(p.stderr,/Live Staging migration is disabled/);
  const {readFileSync}=await import('node:fs');
  const cycle=readFileSync(root + 'deployment/APPLY-CYCLE-STAGING.ps1','utf8').split('\n').filter(l=>!l.trimStart().startsWith('#')).join('\n');
  assert.match(cycle,/throw 'Live cycle migration is disabled/);
  assert.doesNotMatch(cycle,/Read-Host|Invoke-RestMethod|\bnpx\b|\bwrangler\b/i);
});
