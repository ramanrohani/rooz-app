// Synthetic encrypted round trip only; run with a vetted age and age-keygen installation.
// This is deliberately independent of CI's no-key preflight. No real Cloudflare transport.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {generateKeyPairSync, sign} from 'node:crypto';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {ACCOUNT, DBS, REPO, TARGET, checkout, digest, planDigest} from './backup-gate.mjs';
import {collect} from './backup-producer.mjs';

if (process.argv.length !== 3 || process.argv[2] !== '--synthetic') throw Error('Only --synthetic supported');
const dir = mkdtempSync(join(tmpdir(),'rooz-offline-backup-fixture-'));
const root = fileURLToPath(new URL('../../',import.meta.url));
const env = {PATH:process.env.PATH,LANG:'C',GITHUB_REPOSITORY:REPO,ROOZ_RELEASE_TARGET:TARGET,ROOZ_RELEASE_RUN_ID:'123:1'};
const originalFetch = globalThis.fetch;
function run(exe,args){return execFileSync(exe,args,{cwd:root,env,stdio:['ignore','pipe','pipe'],timeout:30000});}
const save = (p,x) => writeFileSync(p,x,{flag:'wx',mode:0o600});
try {
  const sha=run('git',['rev-parse','HEAD']).toString().trim(); env.ROOZ_RELEASE_SHA=sha;
  const catalog=checkout(sha);
  const identity=join(dir,'synthetic-identity');
  run('age-keygen',['-o',identity]); env.ROOZ_BACKUP_AGE_RECIPIENT=run('age-keygen',['-y',identity]).toString().trim();
  env.ROOZ_PRIVATE_BACKUP_PARENT=dir; env.ROOZ_EXCLUSIVE_MAINTENANCE='CONFIRMED-ALL-WRITERS-QUIESCED';
  env.ROOZ_D1_EXPORT_TOKEN='synthetic-no-provider';
  const schemaSql='CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY,name TEXT)';
  let calls=0;
  globalThis.fetch=async (input,options)=>{
    calls++;
    const u=new URL(input);
    const id=u.pathname.split('/').includes('database') ? u.pathname.split('/')[u.pathname.split('/').indexOf('database')+1] : u.pathname.slice(1);
    const i=DBS.findIndex(d=>d[2]===id);assert.ok(i>=0);
    const [,name,,migrations]=DBS[i], applied=Object.keys(catalog[migrations]).slice(0,i?1:10);
    const reply=x=>Response.json({success:true,result:x});
    if(u.hostname==='fixture.r2.cloudflarestorage.com'){
      assert.equal(options.headers,undefined);
      return new Response(schemaSql+';\n'+applied.map((n,j)=>'INSERT INTO d1_migrations VALUES('+(j+1)+", '"+n+"');").join('\n'));
    }
    assert.equal(u.hostname,'api.cloudflare.com');assert.equal(options.headers.Authorization,'Bearer synthetic-no-provider');
    if(u.pathname.endsWith(id)) return reply({name,uuid:id});
    if(u.pathname.endsWith('/time_travel/bookmark')) return reply({bookmark:'00ab-cdef'});
    if(u.pathname.endsWith('/export')) return reply({type:'export',success:true,status:'complete',at_bookmark:'00cd-cdef',
      result:{signed_url:'https://fixture.r2.cloudflarestorage.com/'+id}});
    assert.ok(u.pathname.endsWith('/query'));
    const sql=JSON.parse(options.body).sql;
    const rows=sql.startsWith('SELECT type,')?[{type:'table',name:'d1_migrations',tbl_name:'d1_migrations',sql:schemaSql}]:
      sql.startsWith('SELECT (SELECT COUNT(')?[{t0:applied.length}]:sql.startsWith('SELECT name FROM d1_migrations')?applied.map(name=>({name})):undefined;
    assert.ok(rows);return reply([{success:true,results:rows}]);
  };
  await collect(env);
  globalThis.fetch=originalFetch; delete env.ROOZ_D1_EXPORT_TOKEN;
  assert.ok(calls>=24);
  const captured=join(dir,readdirSync(dir).find(n=>n.startsWith('rooz-staging-')));
  const cold=join(dir,'simulated-retention-copy'),offline=join(dir,'simulated-offline-reread');
  for (const d of [cold,offline]) mkdirSync(d,{mode:0o700});
  for (const n of readdirSync(captured)) {copyFileSync(join(captured,n),join(cold,n));copyFileSync(join(cold,n),join(offline,n));}
  env.ROOZ_OFFLINE_RESTORED_PARENT=offline;env.ROOZ_OFFLINE_AGE_IDENTITY=identity;
  const capRaw=readFileSync(join(offline,'capture.json')),cap=JSON.parse(capRaw),captureSha256=digest(capRaw);
  env.ROOZ_EXPECTED_CAPTURE_SHA256=captureSha256;
  run('python3',['-B','deployment/release/backup-restore.py','--verify-immutable-reread']);
  const plan=['0011_account_deletion.sql','0012_feedback_system.sql'];
  const syntheticProof={kind:'rooz.d1.deletion-recovery.v1',worker:TARGET,account:ACCOUNT,sha,run:env.ROOZ_RELEASE_RUN_ID,
    captureSha256,checkpointSha256:digest('synthetic checkpoint'),databaseIds:DBS.map(d=>d[2]),
    cipherSha256:cap.databases.map(d=>d.cipherSha256),completedAt:new Date().toISOString(),networkDisabled:true,
    originalKeyRingVerified:true,authenticatedManifestAndAllVersionsVerified:true,activeAccountCountPreserved:true,
    resurrectedAccounts:0,remainingSessions:0,deletedPrivateRowsRemaining:0,foreignKeyViolations:0,
    privateDrillAuditSha256:digest('synthetic privacy drill; not a live custodian claim')};
  save(join(offline,'deletion-recovery-proof.json'),JSON.stringify(syntheticProof));
  const custody={kind:'rooz.d1.owner-custody.v1',captureSha256,repository:REPO,sha,worker:TARGET,run:env.ROOZ_RELEASE_RUN_ID,plan,
    immutableVersions:cap.databases.map((d,i)=>({binding:d.binding,id:d.id,cipherSha256:d.cipherSha256,
      versionRecordSha256:digest('synthetic version '+i)})),unchangedExclusiveMaintenance:true,recoveredOriginalAgeIdentityFromEscrow:true,
    recoveredAllOriginalApplicationKeysFromEscrow:true,independentAuthenticatedCheckpointSha256:syntheticProof.checkpointSha256,
    completedDeletionScrubProofSha256:digest(JSON.stringify(syntheticProof))};
  save(join(offline,'custody.json'),JSON.stringify(custody));
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  env.ROOZ_BACKUP_VERIFY_KEY=publicKey.export({type:'spki',format:'pem'});env.ROOZ_MIGRATION_PLAN_SHA256=planDigest(plan);
  run(process.execPath,['deployment/release/backup-attest.mjs','prepare']);
  save(join(offline,'receipt.sig'),sign(null,readFileSync(join(offline,'receipt.payload')),privateKey));
  run(process.execPath,['deployment/release/backup-attest.mjs','seal']);
  env.ROOZ_BACKUP_RECEIPT=join(offline,'receipt.json');
  run(process.execPath,['deployment/release/backup-gate.mjs','verify']);
  console.log('PASS: synthetic REST, real age encrypt/decrypt, 3 local SQLite restores, signed CLI receipt; zero real provider calls.');
} catch {
  console.error('Synthetic backup rehearsal failed. No real provider or owner credentials were used.');
  process.exitCode=1;
} finally {globalThis.fetch=originalFetch;rmSync(dir,{recursive:true,force:true});}
