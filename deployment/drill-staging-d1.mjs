import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {getPlatformProxy} from 'wrangler';

if(process.argv.length!==3||process.argv[2]!=='--authorized-disposable-cloudflare-drill'){
 throw Error('The drill restores the named disposable app database. Explicit operator authorization is required.');
}
const root=fileURLToPath(new URL('../',import.meta.url));
const appName='rooz-staging-recovery-drill';
const bindings=[
 ['DB',appName,'fb530b2a-c555-48d1-8e32-0c7bbd5457e8'],
 ['DELETION_LEDGER_DB','rooz-staging-drill-ledger','369b03be-3019-4506-b0d2-4b71ff0da3f6'],
 ['DELETION_CHECKPOINT_DB','rooz-staging-drill-checkpoint','93bd433c-5c74-4ec2-9aae-d271a7764f9e'],
];
const masterKey=process.env.ROOZ_DRILL_LEDGER_ROOT;
const oldKey=process.env.ROOZ_DRILL_DATA_KEY_OLD;
const newKey=process.env.ROOZ_DRILL_DATA_KEY_NEW;
assert.ok([masterKey,oldKey,newKey].every(key=>key&&/^[A-Za-z0-9_-]{43}$/.test(key)),'Load the three independent drill escrow keys securely');
assert.equal(new Set([masterKey,oldKey,newKey]).size,3);
const dir=mkdtempSync(join(tmpdir(),'rooz-remote-d1-drill-'));
const config=join(dir,'wrangler.json');
const cli=join(root,'node_modules/wrangler/bin/wrangler.js');
writeFileSync(config,JSON.stringify({
 name:'rooz-staging-d1-drill-client',compatibility_date:'2026-05-15',compatibility_flags:['nodejs_compat'],
 d1_databases:bindings.map(([binding,database_name,database_id])=>({binding,database_name,database_id,remote:true})),
}));

function wrangler(command){
 const args=[...command,'--config',config];
 const run=spawnSync(process.execPath,[cli,...args],{
  cwd:root,encoding:'utf8',env:process.env,
 });
 if(run.status!==0)throw Error('Cloudflare command failed: '+command.slice(0,3).join(' '));
 return run.stdout;
}

const bundles=await build({
 stdin:{contents:`
  export * from './lib/account-data';
  export * from './lib/account-deletion-ledger';
  export * from './lib/deletion-ledger-d1';
  export * from './lib/multiuser-auth';
  export {encryptSecret} from './lib/google-calendar-crypto';
  export * from './lib/feedback';
  export {default as worker} from './worker/index';
 `,resolveDir:root},
 outfile:join(dir,'drill.mjs'),platform:'node',format:'esm',bundle:true,
 define:{'import.meta.env.DEV':'false'},
 plugins:[{name:'drill-framework-boundary',setup(plugin){
  plugin.onResolve({filter:/^vinext\/server\/fetch-handler$/},()=>({path:'framework',namespace:'drill'}));
  plugin.onLoad({filter:/^framework$/,namespace:'drill'},()=>({contents:'export default {fetch(){return new Response(null,{status:502})}};'}));
 }}],
});
assert.equal(bundles.errors.length,0);
const api=await import(pathToFileURL(join(dir,'drill.mjs')).href);
const origin='https://rooz-drill.example.test';
const password=randomBytes(24).toString('base64url');
const googleKey=randomBytes(32).toString('base64url');
const results=[];
let proxy;
const originalFetch=globalThis.fetch;
let syntheticRevocations=0;
globalThis.fetch=async (input,init)=>{
 const url=new URL(input instanceof Request?input.url:input);
 if(url.origin==='https://oauth2.googleapis.com'&&url.pathname==='/revoke'){
  syntheticRevocations++;
  return new Response(null,{status:200});
 }
 return originalFetch(input,init);
};
try{
 for(const [,name,id] of bindings){
  const info=JSON.parse(wrangler(['d1','info',name,'--json']));
  assert.equal(info.uuid,id);
  assert.equal(info.name,name);
  if(name===appName && info.num_tables===0){
   const files=readdirSync(join(root,'staging-migrations')).filter(file=>file.endsWith('.sql')&&!file.startsWith('0009')).sort();
   const snapshot=join(dir,'synthetic-empty-schema.sql');
   writeFileSync(snapshot,files.map(file=>readFileSync(join(root,'staging-migrations',file),'utf8')).join('\n'));
   wrangler(['d1','execute',appName,'--remote','--file',snapshot]);
  }
 }
 proxy=await getPlatformProxy({configPath:config,persist:false,remoteBindings:true});
 const db=proxy.env.DB;
 const records=proxy.env.DELETION_LEDGER_DB;
 const backups=proxy.env.DELETION_CHECKPOINT_DB;
 const store=api.createD1LedgerStore(records,backups);
 const backupStore=api.createD1LedgerBackupReader(backups);
 const oldOptions={dataKeys:oldKey,forbiddenKey:googleKey};
 const options={dataKeys:newKey+','+oldKey,forbiddenKey:googleKey};
 const env={
  ...proxy.env,APP_ENV:'staging',APP_ORIGIN:origin,AUTH_MODE:'multiuser',ACCOUNT_DELETION_ENABLED:'true',
  DELETION_LEDGER_ENCRYPTION_KEY:masterKey,DELETION_LEDGER_DATA_KEYS:oldKey,GOOGLE_TOKEN_ENCRYPTION_KEY:googleKey,
 };
 await api.initializeDeletionLedger(store,masterKey,oldOptions);
 const seedTime=Date.now();
 const oldRecord=await api.commitTombstone(store,masterKey,{
  userId:randomUUID(),receiptHash:await api.digest(randomUUID()),requestedAt:seedTime,committedAt:seedTime,
  d1State:'complete',externalCleanup:{googleCalendar:'not_connected',telegram:'not_connected'},
  recoveryMetadata:{schemaVersion:'0011',purgeVersion:'v1',hadCoupleSpace:false,hadGoogleCalendar:false,hadTelegram:false},
 },oldOptions);
 assert.equal(oldRecord.created,true);
 const before=await store.get('manifest.json');
 assert.ok(before);
 const userIds=Array.from({length:4},()=>randomUUID());
 const [deleted,deletedSecond,partner,active]=userIds;
 const credentials=new Map();
 const passwordHash=await api.passwordHash(password);
 const prepared=[];
 for(const uid of userIds){
  const email=uid+'@example.test',session=api.randomToken();
  credentials.set(uid,{email,cookie:api.sessionCookie+'='+session});
  prepared.push(
   db.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').bind(uid,email,'Synthetic drill',passwordHash),
   db.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").bind(uid),
   db.prepare("INSERT INTO mu_members VALUES(?,?,'solo')").bind(uid,uid),
   db.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').bind(await api.digest(session),uid,Date.now()+1_800_000),
   db.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES(?,?,?,'events','{}',1)").bind(randomUUID(),uid,uid),
  );
 }
 const pair=randomUUID();
 prepared.push(db.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'couple')").bind(pair),
  db.prepare("INSERT INTO mu_members VALUES(?,?,'couple'),(?,?,'couple')").bind(deleted,pair,partner,pair),
  db.prepare('INSERT INTO mu_telegram(user_id,chat_id,link_hash,link_expires) VALUES(?,?,?,0)').bind(deleted,'synthetic-disconnected-chat',randomUUID()));
 const access=await api.encryptSecret(randomUUID(),googleKey,deleted,'access_token');
 const refresh=await api.encryptSecret(randomUUID(),googleKey,deleted,'refresh_token');
 prepared.push(db.prepare('INSERT INTO mu_gcal_connections(id,user_id,access_token_enc,refresh_token_enc,token_expires_at,granted_scopes,connected_at,updated_at) VALUES(?,?,?,?,?,?,?,?)')
  .bind(randomUUID(),deleted,access,refresh,Date.now()+600000,'synthetic-readonly',Date.now(),Date.now()));
 await db.batch(prepared);
 const jobs=[];
 const ctx={waitUntil(job){jobs.push(job)}};
 function call(path,uid,body,overrides={}){
  const headers=new Headers({Origin:origin});
  if(uid)headers.set('Cookie',credentials.get(uid).cookie);
  if(body && !(body instanceof FormData))headers.set('Content-Type','application/json');
  return api.worker.fetch(new Request(origin+path,{
   method:body?'POST':'GET',headers,body:body instanceof FormData?body:body&&JSON.stringify(body),
  }),{...env,...overrides},ctx);
 }
 const form=new FormData();
 form.set('category','bug');
 form.set('title','Synthetic Cloudflare D1 restore drill');
 form.set('description','Synthetic test report containing no personal information.');
 form.set('idempotencyKey','drill-'+randomUUID());
 form.set('screenshot',new File([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jG2sAAAAASUVORK5CYII=','base64')],'fixture.png',{type:'image/png'}));
 assert.equal((await call('/api/feedback',deleted,form)).status,201);
 const attachment=(await db.prepare('SELECT id FROM mu_feedback_attachments WHERE user_id=?').bind(deleted).first()).id;
 assert.equal((await call('/api/feedback/attachments/'+attachment,deleted)).status,200);
 assert.equal((await call('/api/feedback/attachments/'+attachment,partner)).status,403);
 const {bookmark}=JSON.parse(wrangler(['d1','time-travel','info',appName,'--json']));
 assert.match(bookmark,/^[a-f0-9]+(?:-[a-f0-9]+)+$/i);
 results.push('Older Cloudflare D1 Time Travel bookmark confirmed after synthetic seeding');
 const proof=await Promise.all([
  call('/api/account/delete',deleted,{password,confirmation:'حذف حساب'}),
  call('/api/account/delete',deletedSecond,{password,confirmation:'حذف حساب'},{DELETION_LEDGER_DATA_KEYS:options.dataKeys}),
 ]);
 for(const response of proof)assert.ok([200,202].includes(response.status),'Concurrent deletion requests must complete or remain durably pending');
 await Promise.all(jobs.splice(0));
 await api.runAccountDeletionCleanup({...env,DELETION_LEDGER_DATA_KEYS:options.dataKeys});
 const head=await store.get('manifest.json');
 assert.ok(head && head.etag!==before.etag);
 const verified=await api.loadAndVerifyLedger(backupStore,masterKey,{...options,expectedManifestSha256:head.etag});
 assert.ok(verified.tombstones.size>=3);
 assert.ok(verified.tombstones.has(oldRecord.record.accountToken));
 await assert.rejects(api.loadAndVerifyLedger(backupStore,masterKey,{dataKeys:newKey,expectedManifestSha256:head.etag}));
 assert.equal(syntheticRevocations,1);
 results.push('Escrowed old and new encryption keys recovered previous ciphertext and synthetic Google revoke ran once');
 for(const uid of [deleted,deletedSecond]){
  assert.equal(await db.prepare('SELECT id FROM mu_users WHERE id=?').bind(uid).first(),null);
  assert.ok(await api.readTombstoneForUser(store,masterKey,uid,options));
 }
 assert.equal((await call('/api/feedback/attachments/'+attachment,deleted)).status,401);
 assert.equal((await call('/api/feedback/attachments/'+attachment,partner)).status,404);
 results.push('Concurrent deletions committed to both Cloudflare D1 ledger databases, removed sessions and private attachments');
 assert.equal(await store.put('manifest.json',before.value,before.etag),false);
 await assert.rejects(api.loadAndVerifyLedger({...backupStore,get:key=>key==='manifest.json'?before:backupStore.get(key)},masterKey,
  {...options,expectedManifestSha256:head.etag}),{code:'LEDGER_CHECKPOINT_MISMATCH'});
 const missingVersion={...backupStore,get:key=>key.startsWith('versions/')?null:backupStore.get(key)};
 await assert.rejects(api.loadAndVerifyLedger(missingVersion,masterKey,{...options,expectedManifestSha256:head.etag}),{code:'LEDGER_RECORD_MISSING'});
 const corruptVersion={...backupStore,get:async key=>{
  const object=await backupStore.get(key);
  return object&&key.startsWith('versions/')?{...object,value:object.value+' '}:object;
 }};
 await assert.rejects(api.loadAndVerifyLedger(corruptVersion,masterKey,{...options,expectedManifestSha256:head.etag}),{code:'LEDGER_RECORD_TAMPERED'});
 const unavailable={...backupStore,get:()=>Promise.reject(new Error('Synthetic unavailable binding'))};
 await assert.rejects(api.loadAndVerifyLedger(unavailable,masterKey,{...options,expectedManifestSha256:head.etag}),{code:'LEDGER_STORAGE_UNAVAILABLE'});
 results.push('Real D1 compare-and-set rejected stale writes, verifier rejected stale, missing, corrupt and unavailable data');
 assert.equal((await call('/api/auth/status',active,undefined,{MAINTENANCE_MODE:'true'})).status,503);
 wrangler(['d1','time-travel','restore',appName,'--bookmark',bookmark]);
 assert.ok(await db.prepare('SELECT id FROM mu_users WHERE id=?').bind(deleted).first());
 assert.ok(await db.prepare('SELECT id FROM mu_gcal_connections WHERE user_id=?').bind(deleted).first());
 assert.ok(await db.prepare('SELECT chat_id FROM mu_telegram WHERE user_id=?').bind(deleted).first());
 assert.equal((await (await call('/api/auth/status',deleted,undefined,{DELETION_LEDGER_DATA_KEYS:options.dataKeys})).json()).authenticated,false);
 const restored=await api.replayLedgerDeletions(db,backupStore,masterKey,{...options,expectedManifestSha256:head.etag});
 assert.equal(restored.resurrectedAccounts,0);
 assert.equal(restored.remainingSessions,0);
 for(const uid of [deleted,deletedSecond]){
  for(const [table,column] of [['mu_users','id'],['mu_records','owner_id'],['mu_members','user_id'],
   ['mu_sessions','user_id'],['mu_gcal_connections','user_id'],['mu_telegram','user_id'],['mu_feedback_reports','user_id'],['mu_feedback_attachments','user_id']]){
   assert.equal(await db.prepare('SELECT 1 FROM '+table+' WHERE '+column+'=? LIMIT 1').bind(uid).first(),null);
  }
  const login=await call('/api/auth/login',undefined,{email:credentials.get(uid).email,password},{DELETION_LEDGER_DATA_KEYS:options.dataKeys});
  assert.equal(login.status,401);
 }
 assert.ok(await db.prepare('SELECT id FROM mu_records WHERE owner_id=? LIMIT 1').bind(active).first());
 assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
 const replay=await api.replayLedgerDeletions(db,backupStore,masterKey,{...options,expectedManifestSha256:head.etag});
 assert.equal(replay.resurrectedAccounts,0);
 assert.equal(replay.remainingSessions,0);
 assert.equal(replay.preservedActiveUsers,restored.preservedActiveUsers);
 assert.equal(syntheticRevocations,1);
 const restoredCredentials=await db.prepare('SELECT count(*) AS n FROM mu_account_deletions WHERE access_token_enc<>? OR refresh_token_enc<>?').bind('','').first();
 assert.equal(restoredCredentials.n,0);
 results.push('Live disposable D1 restore scrubbed prior snapshot, invalidated all old sessions and preserved unrelated data');
 console.log(JSON.stringify({storage:'live Cloudflare D1',runtime:'repository Worker routes with Wrangler remote bindings',checks:results},null,2));
}finally{
 globalThis.fetch=originalFetch;
 await proxy?.dispose();
 rmSync(dir,{recursive:true,force:true});
}
