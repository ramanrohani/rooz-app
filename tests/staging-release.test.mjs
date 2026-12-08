import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {importTestBundle} from './helpers/coverage.mjs';
import {assertFeedbackReadiness,assertMigrationReadiness,assertMigrationPending,assertTelegramReadiness,readinessQuery} from '../deployment/staging-d1.mjs';
import {assertCodeqlRelease} from '../deployment/check-codeql-release.mjs';
import {verifyWorkerMetadata} from '../deployment/staging-worker-metadata.mjs';
import {database} from './helpers/d1.mjs';

const migrations='staging-migrations';
const deletionMigration='0011_account_deletion.sql';
const feedbackMigration='0012_feedback_system.sql';
const oldSchema=(sql)=>{
 sql.exec('CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY, name TEXT UNIQUE)');
 const files=readdirSync(migrations).filter(file=>file.endsWith('.sql')&&file<deletionMigration&&![deletionMigration,feedbackMigration,'0009_telegram_webhook_updates.sql'].includes(file)).sort();
 for(const file of files){
  sql.exec(readFileSync(join(migrations,file),'utf8'));
  sql.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run(file);
 }
};
const applyDeletion=(sql)=>{
 sql.exec(readFileSync(join(migrations,deletionMigration),'utf8'));
 sql.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run(deletionMigration);
};

test('release readiness accepts 0009 before and after approval and rejects an incomplete schema',()=>{
 const sql=new DatabaseSync(':memory:');
 try{
  oldSchema(sql);
  sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run('synthetic','old@example.test','Test','synthetic');
  sql.prepare('INSERT INTO mu_sessions(hash,user_id,expires) VALUES(?,?,?)').run('existing-session','synthetic',1800000000000);
  const pending=sql.prepare(readinessQuery).get();
  assert.throws(()=>assertMigrationPending({...pending,deletion_table:1}));
  assert.throws(()=>assertMigrationReadiness(pending));
  assert.doesNotThrow(()=>assertMigrationPending(pending));
  assert.throws(()=>assertMigrationPending(null));
  applyDeletion(sql);
  assert.throws(()=>assertMigrationPending(sql.prepare(readinessQuery).get()));
  assert.doesNotThrow(()=>assertMigrationReadiness(sql.prepare(readinessQuery).get()));
  assert.throws(()=>assertFeedbackReadiness(sql.prepare(readinessQuery).get()));
  sql.exec(readFileSync(join(migrations,feedbackMigration),'utf8'));
  sql.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run(feedbackMigration);
  assert.doesNotThrow(()=>assertFeedbackReadiness(sql.prepare(readinessQuery).get()));
  assert.doesNotThrow(()=>assertTelegramReadiness(sql.prepare(readinessQuery).get()));
  sql.exec("INSERT INTO mu_limits VALUES('telegram-webhook-active',1,0)");
  assert.throws(()=>assertTelegramReadiness(sql.prepare(readinessQuery).get()));
  sql.exec("DELETE FROM mu_limits WHERE key='telegram-webhook-active'");
  const telegramMigration='0009_telegram_webhook_updates.sql';
  sql.exec(readFileSync('staging-migrations/'+telegramMigration,'utf8'));
  assert.throws(()=>assertTelegramReadiness(sql.prepare(readinessQuery).get()));
  sql.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(telegramMigration);
  assert.doesNotThrow(()=>assertTelegramReadiness(sql.prepare(readinessQuery).get()));
  assert.equal(sql.prepare('PRAGMA foreign_key_check').all().length,0);

  assert.equal(sql.prepare('SELECT email FROM mu_users').get().email,'old@example.test');
  assert.deepEqual({...sql.prepare('SELECT hash,user_id,expires FROM mu_sessions').get()},{hash:'existing-session',user_id:'synthetic',expires:1800000000000});
  assert.equal(sql.prepare("SELECT count(*) AS n FROM d1_migrations WHERE name LIKE '0009%'").get().n,1);
  sql.exec('DROP INDEX mu_account_deletions_due');
  assert.throws(()=>assertMigrationReadiness(sql.prepare(readinessQuery).get()));
 }finally{sql.close()}
});

test('recovery CLI scrubs a file-backed isolated backup from an independent ledger',()=>{
 const dir=mkdtempSync(join(tmpdir(),'rooz-recovery-'));
 const backup=join(dir,'staging-copy.sqlite'),ledger=join(dir,'ledger.json');
 const deleted='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 try{
  const sql=new DatabaseSync(backup);
  try{
   oldSchema(sql);
   for(const [id,email] of [[deleted,'deleted@example.test'],['partner','partner@example.test']]){
    sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run(id,email,'Synthetic','synthetic');
    sql.prepare('INSERT INTO mu_sessions(hash,user_id,expires) VALUES(?,?,1)').run(id,id);
   }
   applyDeletion(sql);
   sql.prepare("INSERT INTO mu_account_deletions(user_id,receipt_hash,deleted_at,state,access_token_enc,refresh_token_enc) VALUES('prior',?,1,'pending','synthetic-access','synthetic-refresh')")
    .run('e'.repeat(64));
  }finally{sql.close()}
  writeFileSync(ledger,JSON.stringify([{user_id:deleted,receipt_hash:'d'.repeat(64),deleted_at:1800000000000}]));
  const digest=createHash('sha256').update(readFileSync(ledger)).digest('hex');
  const scrub=spawnSync(process.execPath,['deployment/scrub-restored-staging-accounts.mjs','--isolated-staging-snapshot',backup,ledger,'--checkpoint-sha256',digest],{encoding:'utf8'});
  assert.equal(scrub.status,0,scrub.stderr);
  const result=new DatabaseSync(backup,{readOnly:true});
  try{
   assert.deepEqual(result.prepare('SELECT id FROM mu_users').all().map(x=>x.id),['partner']);
   assert.deepEqual(result.prepare('SELECT user_id FROM mu_sessions').all().map(x=>x.user_id),[]);
   const receipts=result.prepare('SELECT state,access_token_enc,refresh_token_enc FROM mu_account_deletions').all();
   assert.equal(receipts.length,2);
   for(const row of receipts)assert.deepEqual({...row},{state:'manual_revoke',access_token_enc:'',refresh_token_enc:''});
   assert.equal(result.prepare('PRAGMA foreign_key_check').all().length,0);
  }finally{result.close()}
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('health is private, verifies readiness and validates deployment revision',async()=>{
 const {stagingHealth,monitorStagingJob}=await importTestBundle("export * from './lib/staging-health'; export * from './lib/staging-monitoring';");
 const {db,sql}=database();
 try{
  const env={DB:db,APP_ORIGIN:'https://therealraman.shop',GOOGLE_REDIRECT_URI:'https://therealraman.shop/api/google-calendar/callback',
   GOOGLE_CLIENT_ID:'synthetic',GOOGLE_CLIENT_SECRET:'synthetic',GOOGLE_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,1).toString('base64url'),
   ROOZ_RELEASE_SHA:'b'.repeat(40)};
  const ok=await stagingHealth(env);
  assert.equal(ok.status,200);
  assert.equal(ok.headers.get('cache-control'),'no-store');
  assert.deepEqual(await ok.json(),{environment:'staging',version:'multiuser-beta',revision:env.ROOZ_RELEASE_SHA,status:'ok',cycleJournal:true,googleCalendar:true,accountDeletion:true,feedback:true,feedbackStorage:true,accountDeletionEnabled:false,deletionLedgerReady:false});
  const maintenance=await stagingHealth({...env,MAINTENANCE_MODE:'true'});
  assert.equal(maintenance.status,503);
  assert.equal((await maintenance.json()).code,'STAGING_MAINTENANCE_MODE');
  const unconfigured=await stagingHealth({...env,GOOGLE_CLIENT_SECRET:undefined,ROOZ_RELEASE_SHA:'private input'});
  assert.equal(unconfigured.status,503);
  assert.equal((await unconfigured.json()).revision,null);
  sql.exec('DROP TABLE mu_account_deletions');
  const pending=await stagingHealth(env);
  assert.equal(pending.status,503);
  const body=await pending.json();
  assert.equal(body.accountDeletion,false);
  assert.equal(JSON.stringify(body).includes('mu_account_deletions'),false);
  const saved=console.error,events=[];
  console.error=(event)=>events.push(event);
  try{await monitorStagingJob('google_calendar',async()=>{throw Error('private input')})}finally{console.error=saved}
  assert.deepEqual(events,[{component:'rooz-staging',event:'scheduled_failed',job:'google_calendar'}]);
 }finally{sql.close()}
});

test('staging Worker routes account requests and keeps exceptions and scheduled jobs isolated',async t=>{
 const {default:worker}=await importTestBundle("export {default} from './worker/index';",{
  define:{'import.meta.env.DEV':'false'},
  plugins:[{name:'staging-framework-fixture',setup(build){
   build.onResolve({filter:/^vinext\/server\/fetch-handler$/},()=>({path:'framework',namespace:'staging-test'}));
   build.onLoad({filter:/^framework$/,namespace:'staging-test'},()=>({contents:`export default {async fetch(request){
    if(new URL(request.url).searchParams.has('fixture_error'))throw Error('synthetic framework private detail');
    return new Response('Synthetic framework response');
   }};`}));
  }}],
 });
 const {sql,db}=database();
 t.after(()=>sql.close());
 const origin='https://therealraman.shop';
 const env={DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:origin};
 const pending=[];
 const context={waitUntil(work){pending.push(work)}};
 const events=[];
 t.mock.method(console,'warn',event=>events.push(event));
 t.mock.method(console,'info',event=>events.push(event));
 const request=(path,options={},settings=env)=>worker.fetch(new Request(origin+path,options),settings,context);
 const data=(payload)=>({method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(payload)});
 assert.equal((await request('/health')).status,503);
 assert.match(await (await request('/')).text(),/Roozama/);
 assert.equal((await request('/data-deletion')).status,200);
 const receipt=await request('/account/deletion');
 assert.equal(receipt.status,200);
 assert.equal(receipt.headers.get('referrer-policy'),'no-referrer');
 const script=await request('/account/deletion.js');
 assert.match(script.headers.get('content-type'),/javascript/);
 assert.equal((await request('/api/account/export',data({password:'synthetic'}))).status,401);
 assert.equal((await request('/api/account/export',data({password:'x'.repeat(3000)}))).status,413);
 const malformedDB={prepare(){throw new RangeError('synthetic range detail')}};
 const bad=await request('/api/account/deletion-status',data({receipt:'a'.repeat(64)}),{...env,DB:malformedDB});
 assert.equal(bad.status,400);
 const failedDB={prepare(){throw Error('synthetic database private detail')}};
 const failed=await request('/api/account/deletion-status',data({receipt:'a'.repeat(64)}),{...env,DB:failedDB});
 assert.equal(failed.status,500);
 assert.doesNotMatch(await failed.text(),/private detail/);
 const framework=await request('/other?fixture_error=1');
 assert.equal(framework.status,500);
 assert.doesNotMatch(await framework.text(),/private detail/);
 await worker.scheduled({},env,context);
 await Promise.all(pending);
 assert.ok(events.some(event=>event?.event==='application_exception'));
 assert.deepEqual(events.filter(event=>event?.event==='scheduled_complete').map(event=>event.job).sort((a,b)=>a.localeCompare(b)),
  ['account_deletion','feedback_retention','google_calendar','telegram']);
});

test('local deployment is rejected before Wrangler can run',()=>{
 const result=spawnSync(process.execPath,['deployment/deploy-staging.mjs'],{
  encoding:'utf8',env:{...process.env,GITHUB_ACTIONS:'false'},
 });
 assert.notEqual(result.status,0);
 assert.match(result.stderr,/Use the verified GitHub Actions deployment workflow/);
});

test('CodeQL release gate fails closed and ignores neither existing nor suppressed High findings',()=>{
 const report=(severity,results=[{ruleId:'js/example',baselineState:'unchanged',suppressions:[{kind:'external'}]}])=>({
  runs:[{tool:{driver:{name:'CodeQL',rules:[{id:'js/example',properties:{'security-severity':severity}}]}},
   results,invocations:[{executionSuccessful:true}]}],
 });
 assert.doesNotThrow(()=>assertCodeqlRelease([report('6.9')]));
 assert.throws(()=>assertCodeqlRelease([report('7.0')]),/High or Critical/);
 assert.throws(()=>assertCodeqlRelease([report('9.5')]),/High or Critical/);
 const uploaded=report('7.0');
 delete uploaded.runs[0].invocations;
 assert.throws(()=>assertCodeqlRelease([uploaded]),/High or Critical/);
 assert.throws(()=>assertCodeqlRelease([report('invalid',[{ruleId:'js/unknown'}])]),/without rule metadata/);
 assert.throws(()=>assertCodeqlRelease([]),/No complete CodeQL/);
 const incomplete=report('5.0',[]);
 incomplete.runs[0].invocations[0].executionSuccessful=false;
 assert.throws(()=>assertCodeqlRelease([incomplete]),/No complete CodeQL/);
});


test('Staging metadata verifies the Worker and tolerates restricted read-only route discovery',async t=>{
 const saved=[];
 const env={CLOUDFLARE_ACCOUNT_ID:'ab5fe0581d2bc199e6550ddaaef27565',CLOUDFLARE_API_TOKEN:'synthetic'};
 let forbiddenBinding=false, wrongDomain=false;
 t.mock.method(console,'log',(...args)=>saved.push(args.join(' ')));
 const probe=t.mock.method(globalThis,'fetch',async input=>{
  const {hostname,pathname}=new URL(input);
  const api=result=>Response.json({success:true,result});
  if(hostname==='therealraman.shop')return Response.json({environment:'staging'});
  if(pathname.endsWith('/bindings'))return api(forbiddenBinding?[{type:'service'}]:[{type:'d1'}]);
  if(pathname.endsWith('/rooz-staging'))return api({default_environment:{
   environment:'production',script:{last_deployed_from:'dash'},
  }});
  if(pathname.endsWith('/records')&&wrongDomain)return api([{hostname:'other.test',service:'rooz-staging'}]);
  if(pathname.endsWith('/records')||pathname.endsWith('/routes')){
   return Response.json({success:false,errors:[{code:10000,message:'synthetic response to redact'}]},{status:403});
  }
  return api({});
 });
 await assert.rejects(verifyWorkerMetadata({...env,CLOUDFLARE_ACCOUNT_ID:'wrong'}),/approved Staging target/);
 assert.equal(probe.mock.callCount(),0);
 await verifyWorkerMetadata(env);
 assert.ok(saved.some(line=>line.includes('/workers/domains/records')&&line.includes('403')&&line.includes('10000')));
 assert.ok(saved.every(line=>!line.includes('synthetic')));
 wrongDomain=true;
 await assert.rejects(verifyWorkerMetadata(env),/does not point to rooz-staging/);
 forbiddenBinding=true;
 await assert.rejects(verifyWorkerMetadata(env),/Unexpected remote R2 or Worker service/);
});
