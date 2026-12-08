import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {copyFileSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {importTestBundle} from './helpers/coverage.mjs';
import {database} from './helpers/d1.mjs';

const api=await importTestBundle(`
 export * from './lib/account-data';
 export * from './lib/account-deletion-ledger';
 export * from './lib/multiuser-auth';
 export * from './lib/multiuser-data';
 export * from './lib/google-calendar-crypto';
 export {googleCalendarRequest,GOOGLE_REQUIRED_SCOPES} from './lib/google-calendar';
 export {telegramRequestMulti} from './lib/multiuser-telegram';
 export {default as worker} from './worker/index';
`,{
 define:{'import.meta.env.DEV':'false'},
 plugins:[{name:'recovery-framework-stub',setup(build){
  build.onResolve({filter:/^vinext\/server\/fetch-handler$/},()=>({path:'framework',namespace:'recovery-test'}));
  build.onLoad({filter:/^framework$/,namespace:'recovery-test'},()=>({contents:'export default {async fetch(){return new Response("ok")}};'}));
 }}],
});

const origin='https://staging.test';
const password='synthetic-recovery-password';
const passwordHash=await api.passwordHash(password);
const phrase='حذف حساب';

function randomKey(){
 return api.toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

function wrapSqlite(sql){
 return {
  prepare(query){
   let params=[];
   return {
    bind(...args){params=args;return this},
    async first(){return sql.prepare(query).get(...params)||null},
    async all(){return {results:sql.prepare(query).all(...params)}},
    async run(){const r=sql.prepare(query).run(...params);return {meta:{changes:Number(r.changes)}}},
   };
  },
  async batch(statements){
   sql.exec('BEGIN IMMEDIATE');
   try{
    const out=[];
    for(const st of statements)out.push(await st.run());
    sql.exec('COMMIT');
    return out;
   }catch(error){
    sql.exec('ROLLBACK');
    throw error;
   }
  },
 };
}

async function seedScenario(sql){
 const cookies={};
 for(const id of ['u-del','u-partner','u-active']){
  sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run(id,id+'@example.test',id,passwordHash);
  sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(id);
  sql.prepare("INSERT INTO mu_members VALUES(?,?,'solo')").run(id,id);
  const token=api.randomToken();
  sql.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').run(await api.digest(token),id,Date.now()+600000);
  cookies[id]=api.sessionCookie+'='+token;
 }
 sql.exec("INSERT INTO mu_spaces(id,kind) VALUES('couple-1','couple'); INSERT INTO mu_members VALUES('u-del','couple-1','couple'),('u-partner','couple-1','couple')");
 const add=(id,owner,space,kind,body)=>sql.prepare('INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES(?,?,?,?,?,1)').run(id,space,owner,kind,JSON.stringify(body));
 add('ev-del-private','u-del','u-del','events',{title:'Deleted Private Event',notes:'Secret note',date:'2026-12-10',start:'09:00',end:'10:00'});
 add('ev-del-shared','u-del','couple-1','events',{title:'Deleted Shared Event',shared:1,visibility:'details'});
 add('ev-partner-private','u-partner','u-partner','events',{title:'Partner Private Event',notes:'Partner secret',date:'2026-12-10',start:'11:00',end:'12:00'});
 add('ev-partner-shared','u-partner','couple-1','events',{title:'Partner Shared Event',shared:1,proposal_by:'u-del',visibility:'details'});
 add('ev-active-private','u-active','u-active','events',{title:'Active Unrelated Event',date:'2026-12-10',start:'13:00',end:'14:00'});
 add('consent-del','u-del','u-del','cycle_consent','couple-1');
 sql.prepare("INSERT INTO mu_period_cycles(id,user_id,start_date,end_date,flow,symptoms,mood,note,created_at) VALUES('cyc-del','u-del','2026-12-01','2026-12-05','','[]','','Private cycle',0)").run();
 sql.prepare("INSERT INTO mu_period_cycles(id,user_id,start_date,end_date,flow,symptoms,mood,note,created_at) VALUES('cyc-partner','u-partner','2026-12-01','2026-12-05','','[]','','Partner cycle',0)").run();
 sql.prepare("INSERT INTO mu_telegram(user_id,chat_id,link_hash,link_expires) VALUES('u-del','chat-del','hash-del',0)").run();
 sql.prepare("INSERT INTO mu_telegram(user_id,chat_id,link_hash,link_expires) VALUES('u-active','chat-active','hash-active',0)").run();
 return cookies;
}

function makeDeleteReq(cookie,body){
 return new Request(origin+'/api/account/delete',{
  method:'POST',
  headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},
  body:JSON.stringify(body),
 });
}

test('account deletion is disabled by default and requires independent ledger readiness',async t=>{
 const {sql,db}=database();
 t.after(()=>sql.close());
 const cookies=await seedScenario(sql);
 const ledgerStore=api.createMemoryLedgerStore();
 const gcalKey=randomKey();
 const ledgerKey=randomKey();

 // Disabled by default (ACCOUNT_DELETION_ENABLED omitted)
 const disabledEnv={DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:origin,DELETION_LEDGER_STORE:ledgerStore,DELETION_LEDGER_ENCRYPTION_KEY:ledgerKey,GOOGLE_TOKEN_ENCRYPTION_KEY:gcalKey};
 const resDisabled=await api.accountDataRequest(makeDeleteReq(cookies['u-del'],{password,confirmation:phrase}),disabledEnv);
 assert.equal(resDisabled.status,503);
 assert.equal((await resDisabled.json()).code,'ACCOUNT_DELETION_DISABLED');

 // Enabled but missing ledger bucket/store -> fail closed
 const noStoreEnv={...disabledEnv,ACCOUNT_DELETION_ENABLED:'true',DELETION_LEDGER_STORE:undefined};
 const resNoStore=await api.accountDataRequest(makeDeleteReq(cookies['u-del'],{password,confirmation:phrase}),noStoreEnv);
 assert.equal(resNoStore.status,503);
 assert.equal((await resNoStore.json()).code,'DELETION_LEDGER_UNAVAILABLE');

 // Enabled but reusing GOOGLE_TOKEN_ENCRYPTION_KEY -> fail closed
 const reusedKeyEnv={...disabledEnv,ACCOUNT_DELETION_ENABLED:'true',DELETION_LEDGER_ENCRYPTION_KEY:gcalKey};
 const resReused=await api.accountDataRequest(makeDeleteReq(cookies['u-del'],{password,confirmation:phrase}),reusedKeyEnv);
 assert.equal(resReused.status,503);
 assert.equal((await resReused.json()).code,'DELETION_LEDGER_UNAVAILABLE');

 // Account remains completely intact
 assert.equal(sql.prepare("SELECT count(*) AS n FROM mu_users WHERE id='u-del'").get().n,1);
 assert.equal(ledgerStore.rawMap.size,0);
});

test('ledger storage failure prevents account deletion from proceeding',async t=>{
 const {sql,db}=database();
 t.after(()=>sql.close());
 const cookies=await seedScenario(sql);
 const failingStore={
  async get(){throw Error('simulated R2 outage')},
  async put(){throw Error('simulated R2 outage')},
  async list(){return []},
 };
 const env={
  DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:origin,
  ACCOUNT_DELETION_ENABLED:'true',
  DELETION_LEDGER_STORE:failingStore,
  DELETION_LEDGER_ENCRYPTION_KEY:randomKey(),
  GOOGLE_TOKEN_ENCRYPTION_KEY:randomKey(),
 };
 const res=await api.accountDataRequest(makeDeleteReq(cookies['u-del'],{password,confirmation:phrase}),env);
 assert.equal(res.status,503);
 assert.equal((await res.json()).code,'LEDGER_STORAGE_UNAVAILABLE');
 assert.equal(sql.prepare("SELECT count(*) AS n FROM mu_users WHERE id='u-del'").get().n,1);
 assert.equal(sql.prepare("SELECT count(*) AS n FROM mu_sessions WHERE user_id='u-del'").get().n,1);
 assert.equal(sql.prepare('SELECT count(*) AS n FROM mu_account_deletions').get().n,0);
});

test('encryption/decryption failures, tampering, missing records, and state regression fail closed',async()=>{
 const store=api.createMemoryLedgerStore();
 const key1=randomKey();
 const key2=randomKey();
 const receiptHash=await api.digest(api.randomToken());

 // Weak all-zero key rejected
 await assert.rejects(api.deriveLedgerKeys('0'.repeat(64)),err=>err.code==='LEDGER_KEY_WEAK');
 // Reused key rejected
 await assert.rejects(api.deriveLedgerKeys(key1,{forbiddenKey:key1}),err=>err.code==='LEDGER_KEY_REUSED');

 const committed=await api.commitTombstone(store,key1,{
  userId:'u-del',
  receiptHash,
  requestedAt:1000,
  committedAt:1001,
  d1State:'complete',
  externalCleanup:{googleCalendar:'not_connected',telegram:'disconnected'},
  recoveryMetadata:{schemaVersion:'0011',purgeVersion:'v1',hadCoupleSpace:true,hadGoogleCalendar:false,hadTelegram:true},
 });
 assert.equal(committed.created,true);
 assert.equal(committed.record.lifecycleState,'tombstone_committed');

 // Ledger never stores raw userId, email, password, or tokens in plaintext
 const rawDump=JSON.stringify(store.dump());
 assert.doesNotMatch(rawDump,/u-del|example\.test|synthetic-recovery-password/);

 // Advance to deletion_completed
 const completed=await api.advanceTombstoneState(store,key1,committed.record.accountToken,{
  lifecycleState:'deletion_completed',
  d1State:'complete',
  updatedAt:1005,
  completedAt:1005,
 });
 assert.equal(completed.lifecycleState,'deletion_completed');

 // Monotonic state regression rejected
 await assert.rejects(
  api.advanceTombstoneState(store,key1,committed.record.accountToken,{
   lifecycleState:'tombstone_committed',
   d1State:'pending',
   updatedAt:1006,
  }),
  err=>err.code==='LEDGER_STATE_REGRESSION'
 );

 // Wrong key fails decryption/manifest verification
 await assert.rejects(api.loadAndVerifyLedger(store,key2),err=>err.code==='LEDGER_MANIFEST_TAMPERED');

 // Tampered ciphertext detected
 const tamperedStore=api.createMemoryLedgerStore(store.dump());
 const objKey=JSON.parse(store.rawMap.get('manifest.json')).entries[committed.record.accountToken].key;
 const parsed=JSON.parse(tamperedStore.rawMap.get(objKey));
 parsed.ct=parsed.ct.slice(0,-2)+(parsed.ct.endsWith('AA')?'BB':'AA');
 tamperedStore.rawMap.set(objKey,JSON.stringify(parsed));
 await assert.rejects(api.loadAndVerifyLedger(tamperedStore,key1),err=>err.code==='LEDGER_RECORD_TAMPERED');

 // Object swap / relocation attack detected via AAD
 const keys1=await api.deriveLedgerKeys(key1);
 const otherToken=await api.computeAccountToken(keys1.idKey,'u-other');
 const swappedKey=api.tombstoneObjectKey(otherToken);
 await assert.rejects(
  api.decryptTombstone(keys1,store.rawMap.get(objKey),swappedKey),
  err=>err.code==='LEDGER_RECORD_TAMPERED'
 );

 // Missing tombstone referenced in manifest detected
 const missingStore=api.createMemoryLedgerStore(store.dump());
 missingStore.rawMap.delete(objKey);
 await assert.rejects(api.loadAndVerifyLedger(missingStore,key1),err=>err.code==='LEDGER_RECORD_MISSING');

 // Missing manifest when tombstones exist detected
 const noManifestStore=api.createMemoryLedgerStore(store.dump());
 noManifestStore.rawMap.delete('manifest.json');
 await assert.rejects(api.loadAndVerifyLedger(noManifestStore,key1),err=>err.code==='LEDGER_MANIFEST_MISSING');

 // Forged unindexed tombstone file fails closed
 const forgedStore=api.createMemoryLedgerStore(store.dump());
 forgedStore.rawMap.set('tombstones/'+'f'.repeat(64)+'.json','{"v":1,"kid":"fake","accountToken":"'+'f'.repeat(64)+'","iv":"AAAAAAAAAAAAAAAA","ct":"BBBBBBBBBBBBBBBBBBBBBBBB"}');
 await assert.rejects(api.loadAndVerifyLedger(forgedStore,key1),err=>err.code==='LEDGER_DECRYPT_FAILED'||err.code==='LEDGER_RECORD_CORRUPTED');
});

test('interrupted D1 purge fences the account, Telegram and Couple Mode until scheduled retry',async t=>{
 let failPurge=true;
 const {sql,db}=database({
  onWrite(query){
   if(failPurge&&query.startsWith('DELETE FROM mu_users'))throw Error('simulated mid-transaction interruption');
  },
 });
 t.after(()=>sql.close());
 const cookies=await seedScenario(sql);
 const ledgerStore=api.createMemoryLedgerStore();
 const ledgerKey=randomKey();
 const env={
  DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:origin,
  ACCOUNT_DELETION_ENABLED:'true',
  DELETION_LEDGER_STORE:ledgerStore,
  DELETION_LEDGER_ENCRYPTION_KEY:ledgerKey,
  GOOGLE_TOKEN_ENCRYPTION_KEY:randomKey(),
 };
 const receipt=api.randomToken();

 const first=await api.accountDataRequest(makeDeleteReq(cookies['u-del'],{password,confirmation:phrase,receipt}),env);
 assert.equal(first.status,202);
 assert.equal((await first.json()).lifecycleState,'deletion_pending');
 assert.equal(await api.currentUser(cookies['u-del'],env),null);
 assert.equal(await api.coupleFor(env,'u-partner'),null);
 assert.equal(sql.prepare("SELECT chat_id FROM mu_telegram WHERE user_id='u-del'").get().chat_id,null);
 assert.equal((await api.readTombstoneForUser(ledgerStore,ledgerKey,'u-del')).lifecycleState,'tombstone_committed');

 failPurge=false;
 await api.runAccountDeletionCleanup(env);

 // Duplicate request after completion cannot proceed (session invalidated -> 401)
 const dup=await api.accountDataRequest(makeDeleteReq(cookies['u-del'],{password,confirmation:phrase,receipt}),env);
 assert.equal(dup.status,401);

 // Ledger still has exactly 1 tombstone at deletion_completed
 const verified=await api.loadAndVerifyLedger(ledgerStore,ledgerKey);
 assert.equal(verified.tombstones.size,1);
 assert.equal(Array.from(verified.tombstones.values())[0].lifecycleState,'deletion_completed');
});

test('full D1 backup restoration drill with CLI scrubber prevents resurrection, invalidates sessions, and preserves active users',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'rooz-full-drill-'));
 const liveDbPath=join(dir,'live.sqlite');
 const backupDbPath=join(dir,'backup-before-deletion.sqlite');
 const restoredDbPath=join(dir,'restored.sqlite');
 const ledgerDir=join(dir,'encrypted-ledger');
 const ledgerKey=randomKey();
 const gcalKey=randomKey();
 try{
  // 1. Create disposable staging DB with all migrations and seed test accounts
  const liveSql=new DatabaseSync(liveDbPath);
  for(const file of readdirSync('staging-migrations').filter(f=>f.endsWith('.sql')).sort()){
   liveSql.exec(readFileSync(join('staging-migrations',file),'utf8'));
  }
  const cookies=await seedScenario(liveSql);
  liveSql.close();

  // 2. Take an older D1 backup BEFORE account deletion occurs
  copyFileSync(liveDbPath,backupDbPath);

  // 3. Delete u-del on the live DB with independent encrypted ledger persisted to disk
  const liveSql2=new DatabaseSync(liveDbPath);
  const liveDb=wrapSqlite(liveSql2);
  const ledgerStore=api.createMemoryLedgerStore();
  const env={
   DB:liveDb,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:origin,
   ACCOUNT_DELETION_ENABLED:'true',
   DELETION_LEDGER_STORE:ledgerStore,
   DELETION_LEDGER_ENCRYPTION_KEY:ledgerKey,
   GOOGLE_TOKEN_ENCRYPTION_KEY:gcalKey,
  };
  const delRes=await api.accountDataRequest(makeDeleteReq(cookies['u-del'],{password,confirmation:phrase}),env);
  assert.equal(delRes.status,200);
  const {receipt}=await delRes.json();
  liveSql2.close();

  // Persist the independent encrypted ledger outside the DB
  for(const [key,val] of ledgerStore.rawMap.entries()){
   const full=join(ledgerDir,key);
   mkdirSync(dirname(full),{recursive:true});
   writeFileSync(full,val,'utf8');
  }

  // 4. Restore the older backup (which still contains u-del and all old sessions!)
  copyFileSync(backupDbPath,restoredDbPath);
  const beforeScrub=new DatabaseSync(restoredDbPath,{readOnly:true});
  assert.equal(beforeScrub.prepare("SELECT count(*) AS n FROM mu_users WHERE id='u-del'").get().n,1);
  assert.equal(beforeScrub.prepare('SELECT count(*) AS n FROM mu_sessions').get().n,3);
  beforeScrub.close();

  const checkpoint=await api.digest(ledgerStore.rawMap.get('manifest.json'));

  // 5. Run the CLI recovery scrubber against the restored snapshot using the encrypted ledger
  const runScrub=()=>spawnSync(
   process.execPath,
   ['deployment/scrub-restored-staging-accounts.mjs','--isolated-staging-snapshot',restoredDbPath,'--encrypted-ledger-dir',ledgerDir,'--checkpoint-sha256',checkpoint],
   {encoding:'utf8',env:{...process.env,DELETION_LEDGER_ENCRYPTION_KEY:ledgerKey,GOOGLE_TOKEN_ENCRYPTION_KEY:gcalKey}}
  );
  const firstRun=runScrub();
  assert.equal(firstRun.status,0,firstRun.stderr);
  const firstReport=JSON.parse(firstRun.stdout);
  assert.equal(firstReport.mode,'encrypted_ledger');
  assert.equal(firstReport.matchedAccounts,1);
  assert.equal(firstReport.replayedAccounts,1);
  assert.equal(firstReport.invalidatedSessions,2); // u-del session purged in replay + 2 remaining sessions invalidated
  assert.equal(firstReport.remainingSessions,0);
  assert.equal(firstReport.preservedActiveUsers,2);
  assert.equal(firstReport.resurrectedAccounts,0);
  assert.equal(firstReport.foreignKeyCheck,'ok');

  // 6. Repeated recovery operation is idempotent
  const secondRun=runScrub();
  assert.equal(secondRun.status,0,secondRun.stderr);
  const secondReport=JSON.parse(secondRun.stdout);
  assert.equal(secondReport.resurrectedAccounts,0);
  assert.equal(secondReport.preservedActiveUsers,2);
  assert.equal(secondReport.remainingSessions,0);

  // 7. Verify restored DB behavior: deleted user cannot auth or reuse session; partner & active user intact
  const restoredSql=new DatabaseSync(restoredDbPath);
  const restoredDb=wrapSqlite(restoredSql);
  const restoredEnv={DB:restoredDb,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:origin};
  try{
   // Deleted user old session rejected
   assert.equal(await api.currentUser(cookies['u-del'],restoredEnv),null);
   // Partner old restored session ALSO invalidated (must re-login)
   assert.equal(await api.currentUser(cookies['u-partner'],restoredEnv),null);
   // Deleted user login rejected (401)
   const delLogin=await api.authRequest(new Request(origin+'/api/auth/login',{
    method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},
    body:JSON.stringify({email:'u-del@example.test',password}),
   }),restoredEnv);
   assert.equal(delLogin.status,401);

   // Partner fresh login succeeds and Couple Mode privacy is preserved
   const partnerLogin=await api.authRequest(new Request(origin+'/api/auth/login',{
    method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},
    body:JSON.stringify({email:'u-partner@example.test',password}),
   }),restoredEnv);
   assert.equal(partnerLogin.status,200);
   const partnerFreshCookie=partnerLogin.headers.get('set-cookie').split(';')[0];
   const partnerCalRes=await api.dataRequest(new Request(origin+'/api/calendar',{headers:{Cookie:partnerFreshCookie}}),restoredEnv);
   const partnerCal=await partnerCalRes.json();
   assert.equal(partnerCal.couple,null);
   assert.equal(partnerCal.events.some(e=>e.title==='Partner Private Event'),true);
   assert.equal(partnerCal.events.some(e=>String(e.title).includes('Deleted')),false);

   // Unrelated active user fresh login succeeds and data is intact
   const activeLogin=await api.authRequest(new Request(origin+'/api/auth/login',{
    method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},
    body:JSON.stringify({email:'u-active@example.test',password}),
   }),restoredEnv);
   assert.equal(activeLogin.status,200);
   assert.equal(restoredSql.prepare("SELECT count(*) AS n FROM mu_telegram WHERE user_id='u-active'").get().n,1);
   assert.equal(restoredSql.prepare("SELECT count(*) AS n FROM mu_telegram WHERE user_id='u-del'").get().n,0);
   assert.equal(restoredSql.prepare("SELECT count(*) AS n FROM mu_period_cycles WHERE user_id='u-del'").get().n,0);
   assert.equal(restoredSql.prepare("SELECT count(*) AS n FROM mu_period_cycles WHERE user_id='u-partner'").get().n,1);

   // Deletion receipt still tracks cleanly with zero sensitive info exposed
   const statusRes=await api.accountDataRequest(new Request(origin+'/api/account/deletion-status',{
    method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},
    body:JSON.stringify({receipt}),
   }),restoredEnv);
   assert.equal(statusRes.status,200);
   const statusJson=await statusRes.json();
   assert.deepEqual(statusJson,{state:'manual_revoke',lifecycleState:'deletion_completed'});
   assert.doesNotMatch(JSON.stringify(statusJson),/u-del|example\.test/);
  }finally{
   restoredSql.close();
  }

  // 8. Scrubber fails closed with wrong key
  const badKeyRun=spawnSync(
   process.execPath,
   ['deployment/scrub-restored-staging-accounts.mjs','--isolated-staging-snapshot',restoredDbPath,'--encrypted-ledger-dir',ledgerDir,'--checkpoint-sha256',checkpoint],
   {encoding:'utf8',env:{...process.env,DELETION_LEDGER_ENCRYPTION_KEY:randomKey()}}
  );
  assert.notEqual(badKeyRun.status,0);
 }finally{
  rmSync(dir,{recursive:true,force:true});
 }
});

test('maintenance mode blocks user traffic and scheduled jobs during recovery',async t=>{
 const {sql,db}=database();
 t.after(()=>sql.close());
 const env={DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:origin,MAINTENANCE_MODE:'true'};
 const ctx={waitUntil(){}};
 const health=await api.worker.fetch(new Request(origin+'/health'),env,ctx);
 assert.equal(health.status,503);
 assert.equal((await health.json()).code,'STAGING_MAINTENANCE_MODE');
 const home=await api.worker.fetch(new Request(origin+'/'),env,ctx);
 assert.equal(home.status,503);
 assert.equal(home.headers.get('retry-after'),'300');
 const login=await api.worker.fetch(new Request(origin+'/api/auth/login',{method:'POST',headers:{Origin:origin},body:'{}'}),env,ctx);
 assert.equal(login.status,503);
 const infoEvents=[];
 t.mock.method(console,'info',event=>infoEvents.push(event));
 await api.worker.scheduled({},env,ctx);
 assert.equal(infoEvents.some(e=>e?.event==='scheduled_skipped_maintenance'),true);
});


function deletionInput(userId,receiptHash){
 return {
  userId,receiptHash,requestedAt:1,committedAt:2,d1State:'pending',
  externalCleanup:{googleCalendar:'not_connected',telegram:'not_connected'},
  recoveryMetadata:{schemaVersion:'0011',purgeVersion:'v1',hadCoupleSpace:false,hadGoogleCalendar:false,hadTelegram:false},
 };
}

test('concurrent first commits and state advances preserve each account and the canonical receipt',async()=>{
 const store=api.createMemoryLedgerStore();
 const key=randomKey();
 const [first,other,duplicate]=await Promise.all([
  api.commitTombstone(store,key,deletionInput('first','1'.repeat(64))),
  api.commitTombstone(store,key,deletionInput('other','2'.repeat(64))),
  api.commitTombstone(store,key,deletionInput('first','3'.repeat(64))),
 ]);
 assert.equal(Number(first.created)+Number(duplicate.created),1);
 assert.equal(first.record.receiptHash,duplicate.record.receiptHash);
 const complete={lifecycleState:'deletion_completed',d1State:'complete',updatedAt:3};
 await Promise.all([
  api.advanceTombstoneState(store,key,first.record.accountToken,complete),
  api.advanceTombstoneState(store,key,other.record.accountToken,complete),
 ]);
 const verified=await api.loadAndVerifyLedger(store,key);
 assert.equal(verified.sequence,4);
 assert.equal(verified.tombstones.size,2);
 assert.ok([...verified.tombstones.values()].every(record=>record.lifecycleState==='deletion_completed'));
 await assert.rejects(api.advanceTombstoneState(store,key,first.record.accountToken,{...complete,d1State:'manual_revoke'}),
  {code:'LEDGER_STATE_REGRESSION'});
});

test('failed conditional publication leaves the last committed record usable and staged writes invisible',async t=>{
 const store=api.createMemoryLedgerStore();
 const key=randomKey();
 const input=deletionInput('first','1'.repeat(64));
 const {record}=await api.commitTombstone(store,key,input);
 const original=store.put;
 const put=t.mock.method(store,'put',async(key,value,etag)=>{
  if(key==='manifest.json')throw Error('lost connection before publication');
  return original(key,value,etag);
 });
 await assert.rejects(api.advanceTombstoneState(store,key,record.accountToken,{
  lifecycleState:'deletion_completed',d1State:'complete',updatedAt:3,
 }),{code:'LEDGER_STORAGE_UNAVAILABLE'});
 assert.equal((await api.loadAndVerifyLedger(store,key)).tombstones.get(record.accountToken).lifecycleState,'tombstone_committed');
 put.mock.restore();
 await api.advanceTombstoneState(store,key,record.accountToken,{lifecycleState:'deletion_completed',d1State:'complete',updatedAt:4});
 assert.equal((await api.loadAndVerifyLedger(store,key)).sequence,2);
});

test('restore rejects a correctly authenticated older manifest before mutating SQLite',async t=>{
 const {sql,db}=database();
 t.after(()=>sql.close());
 await seedScenario(sql);
 const key=randomKey();
 const store=api.createMemoryLedgerStore();
 await api.commitTombstone(store,key,deletionInput('u-active','1'.repeat(64)));
 const stale=api.createMemoryLedgerStore(store.dump());
 await api.commitTombstone(store,key,deletionInput('u-del','2'.repeat(64)));
 const {manifestSha256}=await api.loadAndVerifyLedger(store,key);
 assert.equal((await api.loadAndVerifyLedger(stale,key)).tombstones.size,1);
 await assert.rejects(api.replayLedgerDeletions(db,stale,key,{expectedManifestSha256:manifestSha256}),{code:'LEDGER_CHECKPOINT_MISMATCH'});
 assert.equal(sql.prepare('SELECT count(*) AS n FROM mu_users').get().n,3);
 assert.equal(sql.prepare('SELECT count(*) AS n FROM mu_sessions').get().n,3);
});

test('R2 adapter forwards atomic conditions, handles rejected writes and follows list cursors',async()=>{
 const objects=new Map();
 const checks=[];
 const store=api.createR2LedgerStore({
  async get(key){return objects.get(key)??null},
  async put(key,value,{onlyIf}){
   const existing=objects.get(key);
   checks.push([onlyIf.get('If-None-Match'),onlyIf.get('If-Match')]);
   if(existing ? onlyIf.get('If-Match')!==existing.httpEtag : onlyIf.get('If-None-Match')!=='*')return null;
   const object={httpEtag:'"'+value+'"',text:async()=>value};
   objects.set(key,object);
   return object;
  },
  async list({prefix,cursor}){
   assert.equal(prefix,'versions/');
   return cursor?{objects:[{key:'versions/2'}],truncated:false}
    :{objects:[{key:'versions/1'}],truncated:true,cursor:'opaque'};
  },
 });
 assert.equal(await store.get('manifest.json'),null);
 assert.equal(await store.put('manifest.json','first',null),true);
 assert.equal(await store.put('manifest.json','ignored',null),false);
 const {etag}=await store.get('manifest.json');
 assert.equal(await store.put('manifest.json','second',etag),true);
 assert.equal(await store.put('manifest.json','ignored',etag),false);
 assert.deepEqual(checks,[['*',null],['*',null],[null,'"first"'],[null,'"first"']]);
 assert.deepEqual(await store.list('versions/'),['versions/1','versions/2']);
});

test('data key rotation preserves identity and verifies mixed generations with escrowed keys',async()=>{
 const store=api.createMemoryLedgerStore();
 const root=randomKey(),previous=randomKey(),active=randomKey();
 const initial=await api.commitTombstone(store,root,deletionInput('legacy','1'.repeat(64)));
 const first=await api.commitTombstone(store,root,deletionInput('first','2'.repeat(64)),{dataKeys:previous});
 const options={dataKeys:active+','+previous};
 const completed=await api.advanceTombstoneState(store,root,first.record.accountToken,{
  lifecycleState:'deletion_completed',d1State:'complete',updatedAt:3,
 },options);
 assert.equal(completed.accountToken,first.record.accountToken);
 const second=await api.commitTombstone(store,root,deletionInput('second','3'.repeat(64)),options);
 const verified=await api.loadAndVerifyLedger(store,root,options);
 assert.equal(verified.tombstones.get(initial.record.accountToken).receiptHash,'1'.repeat(64));
 assert.equal(verified.tombstones.get(second.record.accountToken).receiptHash,'3'.repeat(64));
 await assert.rejects(api.loadAndVerifyLedger(store,root,{dataKeys:previous}),{code:'LEDGER_DECRYPT_FAILED'});
 await assert.rejects(api.loadAndVerifyLedger(store,randomKey(),options),{code:'LEDGER_MANIFEST_TAMPERED'});
 await assert.rejects(api.loadAndVerifyLedger(store,root,{dataKeys:root}),{code:'LEDGER_KEY_REUSED'});
 await assert.rejects(api.loadAndVerifyLedger(store,root,{dataKeys:active+','+active}),{code:'LEDGER_KEY_REUSED'});
});


test('Cron retries publication and the terminal ledger update without reopening the account',async t=>{
 const {sql,db}=database();
 t.after(()=>sql.close());
 const cookies=await seedScenario(sql);
 const store=api.createMemoryLedgerStore();
 const original=store.put;
 let stage='initial';
 t.mock.method(store,'put',async(key,value,etag)=>{
  if(key==='manifest.json'&&(stage==='initial'||(stage==='terminal'&&value.includes('deletion_completed')))){
   throw Error('ledger publication unavailable');
  }
  return original(key,value,etag);
 });
 const key=randomKey();
 const env={DB:db,ACCOUNT_DELETION_ENABLED:'true',DELETION_LEDGER_STORE:store,DELETION_LEDGER_ENCRYPTION_KEY:key};
 const receipt=api.randomToken();
 const response=await api.accountDataRequest(makeDeleteReq(cookies['u-del'],{password,confirmation:phrase,receipt}),env);
 assert.equal(response.status,202);
 assert.equal((await response.json()).receipt,receipt);
 assert.equal(await api.currentUser(cookies['u-del'],env),null);
 assert.equal(await api.readTombstoneForUser(store,key,'u-del'),null);
 const status=await api.accountDataRequest(new Request(origin+'/api/account/deletion-status',{
  method:'POST',headers:{Origin:origin},body:JSON.stringify({receipt}),
 }),env);
 assert.deepEqual(await status.json(),{state:'pending',lifecycleState:'deletion_pending'});
 assert.equal(sql.prepare("SELECT count(*) AS n FROM mu_users WHERE id='u-del'").get().n,1);

 stage='terminal';
 await api.runAccountDeletionCleanup(env);
 assert.equal(sql.prepare("SELECT count(*) AS n FROM mu_users WHERE id='u-del'").get().n,0);
 assert.equal(sql.prepare("SELECT lease_until FROM mu_account_deletions WHERE user_id='u-del'").get().lease_until,-1);
 assert.equal((await api.readTombstoneForUser(store,key,'u-del')).lifecycleState,'tombstone_committed');

 stage='ready';
 await api.runAccountDeletionCleanup(env);
 assert.equal(sql.prepare("SELECT lease_until FROM mu_account_deletions WHERE user_id='u-del'").get().lease_until,0);
 assert.equal((await api.readTombstoneForUser(store,key,'u-del')).lifecycleState,'deletion_completed');
});

test('conditional write conflicts are bounded and never report a commit',async()=>{
 const store=api.createMemoryLedgerStore();
 const original=store.put;
 let rejected=0;
 store.put=async(key,value,etag)=>{
  if(key==='manifest.json'&&etag!==null){
   rejected++;
   return false;
  }
  return original(key,value,etag);
 };
 const key=randomKey();
 await assert.rejects(api.commitTombstone(store,key,deletionInput('first','1'.repeat(64))),{code:'LEDGER_WRITE_CONFLICT'});
 assert.ok(rejected>1&&rejected<=8);
 assert.equal((await api.loadAndVerifyLedger(store,key)).tombstones.size,0);
});


test('a Google OAuth exchange already in flight cannot reconnect a deleted account',{timeout:10000},async t=>{
 const {sql,db}=database();
 t.after(()=>sql.close());
 const cookies=await seedScenario(sql);
 const env={
  DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:origin,ACCOUNT_DELETION_ENABLED:'true',
  DELETION_LEDGER_STORE:api.createMemoryLedgerStore(),DELETION_LEDGER_ENCRYPTION_KEY:randomKey(),
  GOOGLE_CLIENT_ID:'synthetic',GOOGLE_CLIENT_SECRET:'synthetic',GOOGLE_TOKEN_ENCRYPTION_KEY:randomKey(),
  GOOGLE_REDIRECT_URI:origin+'/api/google-calendar/callback',
 };
 const headers={Origin:origin,Cookie:cookies['u-del'],'Content-Type':'application/json'};
 const start=new Request(origin+'/api/google-calendar/connect',{method:'POST',headers,body:'{}'});
 const auth=new URL((await (await api.googleCalendarRequest(start,env)).json()).url);
 const tokenRequest=Promise.withResolvers(),exchange=Promise.withResolvers();
 const revoked=[];
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const url=new URL(input);
  switch(url.pathname){
   case '/token':
    tokenRequest.resolve();
    await exchange.promise;
    return Response.json({access_token:'synthetic-access',refresh_token:'synthetic-refresh',scope:api.GOOGLE_REQUIRED_SCOPES.join(' ')});
   case '/calendar/v3/users/me/calendarList':
    return Response.json({items:[]});
   case '/revoke':
    revoked.push(new URLSearchParams(init.body).get('token'));
    return new Response(null,{status:204});
   default:
    assert.fail('Unexpected Google request '+url.pathname);
  }
 });
 const callback=new URL(env.GOOGLE_REDIRECT_URI);
 callback.searchParams.set('state',auth.searchParams.get('state'));
 callback.searchParams.set('code','synthetic-code');
 const result=api.googleCalendarRequest(new Request(callback,{headers}),env);
 await tokenRequest.promise;
 try{
  assert.equal((await api.accountDataRequest(makeDeleteReq(cookies['u-del'],{password,confirmation:phrase}),env)).status,200);
 }finally{
  exchange.resolve();
 }
 assert.equal(new URL((await result).headers.get('location')).searchParams.get('gcal'),'session_expired');
 assert.equal(sql.prepare("SELECT count(*) AS n FROM mu_gcal_connections WHERE user_id='u-del'").get().n,0);
 assert.deepEqual(revoked,['synthetic-access']);
});

test('a Telegram link request already in flight cannot issue a link after confirmation',{timeout:10000},async t=>{
 const {sql,db}=database();
 t.after(()=>sql.close());
 const cookies=await seedScenario(sql);
 const env={
  DB:db,APP_ORIGIN:origin,ACCOUNT_DELETION_ENABLED:'true',TELEGRAM_BOT_TOKEN:'synthetic',
  DELETION_LEDGER_STORE:api.createMemoryLedgerStore(),DELETION_LEDGER_ENCRYPTION_KEY:randomKey(),
 };
 const botLookup=Promise.withResolvers(),lookup=Promise.withResolvers();
 t.mock.method(globalThis,'fetch',async input=>{
  if(new URL(input).pathname.endsWith('/getWebhookInfo'))return Response.json({ok:true,result:{url:''}});
  botLookup.resolve();
  await lookup.promise;
  return Response.json({ok:true,result:{username:'synthetic_bot'}});
 });
 const request=new Request(origin+'/api/telegram',{
  method:'POST',headers:{Origin:origin,Cookie:cookies['u-del'],'Content-Type':'application/json'},body:'{"action":"connect"}',
 });
 const result=api.telegramRequestMulti(request,env);
 await botLookup.promise;
 try{
  assert.equal((await api.accountDataRequest(makeDeleteReq(cookies['u-del'],{password,confirmation:phrase}),env)).status,200);
 }finally{
  lookup.resolve();
 }
 assert.equal((await result).status,401);
 assert.equal(sql.prepare("SELECT count(*) AS n FROM mu_telegram WHERE user_id='u-del'").get().n,0);
 assert.equal(sql.prepare("SELECT count(*) AS n FROM mu_telegram WHERE user_id='u-active'").get().n,1);
});


test('migration 0011 remains additive and auth only tolerates the known missing table while disabled',async t=>{
 const {sql,db}=database();
 t.after(()=>sql.close());
 const cookies=await seedScenario(sql);
 sql.exec('DROP TABLE mu_account_deletions');
 const env={DB:db};
 assert.equal((await api.currentUser(cookies['u-active'],env)).id,'u-active');
 assert.equal(await api.currentUser(cookies['u-active'],{...env,ACCOUNT_DELETION_ENABLED:'true'}),null);
 const prepare=db.prepare;
 t.mock.method(db,'prepare',query=>{
  if(query.includes('mu_account_deletions'))throw Error('synthetic D1 failure');
  return prepare(query);
 });
 assert.equal(await api.currentUser(cookies['u-active'],env),null);
});
