import assert from 'node:assert/strict';
import {test} from 'node:test';
import {importTestBundle} from './helpers/coverage.mjs';
import {database} from './helpers/d1.mjs';

const api=await importTestBundle(`export * from './lib/account-data';export * from './lib/account-deletion-ledger';export * from './lib/multiuser-auth';
 export * from './lib/multiuser-data';export * from './lib/google-calendar-crypto';export * from './lib/multiuser-cycle';`);
const origin='https://staging.test';
const password='synthetic account password';
const passwordHash=await api.passwordHash(password);
const phrase='حذف حساب';

async function fixture(t, options){
 const {sql,db}=database(options);
 t.after(()=>sql.close());
 const ledgerStore=api.createMemoryLedgerStore();
 const env={DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:origin,
  ACCOUNT_DELETION_ENABLED:'true',
  DELETION_LEDGER_STORE:ledgerStore,
  DELETION_LEDGER_ENCRYPTION_KEY:api.toBase64Url(crypto.getRandomValues(new Uint8Array(32))),
  GOOGLE_TOKEN_ENCRYPTION_KEY:api.toBase64Url(crypto.getRandomValues(new Uint8Array(32)))};
 const cookies={};
 for(const id of ['a','b','other']){
  sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run(id,id+'@example.test',id,passwordHash);
  sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(id);
  sql.prepare("INSERT INTO mu_members VALUES(?,?,'solo')").run(id,id);
  const token=api.randomToken();
  sql.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').run(await api.digest(token),id,Date.now()+120000);
  cookies[id]=api.sessionCookie+'='+token;
 }
 sql.exec("INSERT INTO mu_spaces(id,kind) VALUES('pair','couple'); INSERT INTO mu_members VALUES('a','pair','couple'),('b','pair','couple')");
 const add=(id,owner,space,kind,body)=>sql.prepare('INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES(?,?,?,?,?,0)').run(id,space,owner,kind,JSON.stringify(body));
 for(const id of ['a','b']){
  const other=id==='a'?'b':'a';
  add('own-'+id,id,id,'events',{title:'Private calendar '+id,notes:'Sensitive note '+id,date:'2026-12-10',start:'10:00',end:'11:00',visibility:'busy',google_start_iso:'hidden-metadata'});
  add('shared-'+id,id,'pair','events',{title:'Owned shared '+id,shared:1,proposal_by:other,visibility:'details'});
  add('task-'+id,id,'pair','tasks',{title:'Owned task '+id,assignee:other,created_by:id});
  add('comment-'+id,id,'pair','comments',{event_id:'shared-'+other,body:'My shared comment '+id});
  add('personal-'+id,id,id,'personal_tasks',{title:'Private task '+id});
  add('mood-'+id,id,'pair','moods',{mood:'Synthetic mood '+id,user_id:id});
  add('badge-'+id,id,id,'calendar_mark',{date:'2027-03-21',kind:'holiday',fa:'تعطیلی',en:'Badge '+id,other:'hidden-metadata'});
  add('consent-'+id,id,id,'cycle_consent','pair');
  sql.prepare("INSERT INTO mu_goals(id,owner_id,space_id,title,target,start_date,deadline,period,session_minutes,created_at,updated_at) VALUES(?,?,?,'Goal',60,'2026-12-10','2026-12-20','weekly',30,0,0)").run('goal-'+id,id,id);
  sql.prepare("INSERT INTO mu_goal_sessions(id,goal_id,date,start,end,created_by,created_at) VALUES(?,?,'2026-12-10','11:00','12:00',?,0)").run('session-'+id,'goal-'+id,other);
  sql.prepare("INSERT INTO mu_goal_progress(id,goal_id,user_id,amount,occurred_at,source,created_at) VALUES(?,?,?,10,0,'manual',0)").run('progress-'+id,'goal-'+id,id);
  sql.prepare("INSERT INTO mu_period_cycles(id,user_id,start_date,end_date,flow,symptoms,mood,note,created_at) VALUES(?,?,'2026-12-01','2026-12-05','','[]','',?,0)").run('cycle-'+id,id,'Synthetic cycle '+id);
  sql.prepare("INSERT INTO mu_private_preferences(user_id,gender,period_tracker) VALUES(?,'female',1)").run(id);
  sql.prepare('INSERT INTO mu_telegram(user_id,chat_id,link_hash,link_expires) VALUES(?,?,?,0)').run(id,'chat-'+id,'private-link-'+id);
  sql.prepare("INSERT INTO mu_telegram_drafts(id,user_id,chat_id,body,expires,editing) VALUES(?,?,?,?,9999999999999,3)").run('draft-'+id,id,'chat-'+id,JSON.stringify({source_record_id:'shared-'+other}));
  sql.prepare("INSERT INTO mu_signup_codes(email,code_hash,expires,attempts,resend_after) VALUES(?,'hidden-code',0,0,0)").run(id+'@example.test');
  sql.prepare("INSERT INTO mu_tokens(hash,user_id,kind,expires) VALUES(?,?,'reset',0)").run('reset-'+id,id);
  sql.prepare("INSERT INTO mu_limits VALUES(?,1,0)").run('cycle-reminders:'+id);
  sql.prepare("INSERT INTO mu_deliveries VALUES(?,0)").run('goal:session-'+id+':'+other);
 }
 sql.prepare("INSERT INTO mu_invites VALUES('invite','a',0,'b','pair')").run();
 const request=(endpoint,id,body,extra={})=>new Request(origin+'/api/account/'+endpoint,{method:'POST',
  headers:{Origin:origin,...(cookies[id]&&{Cookie:cookies[id]}),...extra},body:JSON.stringify(body)});
 const call=(endpoint,id,body,extra,envOverride)=>api.accountDataRequest(request(endpoint,id,body,extra),envOverride||env);
 return {sql,env,ledgerStore,call,request,cookies};
}

test('personal export is private, requires the current password and ignores account identifiers from the caller',async t=>{
 const {sql,call}=await fixture(t);
 assert.equal((await call('export','guest',{password})).status,401);
 assert.equal((await call('export','a',{password:'incorrect'})).status,403);
 assert.equal((await call('export','a',{password},{Origin:'https://else.test'})).status,403);
 const response=await call('export','a',{password,user_id:'b'});
 assert.equal(response.status,200);
 assert.match(response.headers.get('cache-control'),/no-store/);
 assert.match(response.headers.get('content-disposition'),/^attachment/);
 const data=await response.json();
 assert.equal(data.profile.email,'a@example.test');
 assert.deepEqual(data.records.calendar_mark,[{id:'badge-a',updated:0,date:'2027-03-21',kind:'holiday',fa:'تعطیلی',en:'Badge a'}]);
 assert.equal(data.smartGoals.progress.length,1);
 assert.equal(data.cycleTracker.cycles[0].note,'Synthetic cycle a');
 assert.equal(data.integrations.telegramConnected,true);
 assert.doesNotMatch(JSON.stringify(data),/Private calendar b|Synthetic cycle b|Owned shared b|private-link|hidden-code|reset-a|hidden-metadata|scrypt:/);
 sql.exec("UPDATE mu_sessions SET expires=0 WHERE user_id='a'");
 assert.equal((await call('export','a',{password})).status,401);
 assert.equal((await call('delete','a',{password,confirmation:phrase})).status,401);
});

for(const owner of ['a','b'])test('atomic deletion preserves the remaining partner: '+owner,async t=>{
 const partner=owner==='a'?'b':'a';
 const {sql,env,call,cookies}=await fixture(t);
 assert.equal((await call('delete','guest',{password,confirmation:phrase})).status,401);
 assert.equal((await call('delete',owner,{password:'wrong',confirmation:phrase})).status,403);
 assert.equal((await call('delete',owner,{password,confirmation:'wrong'})).status,400);
 const result=await call('delete',owner,{password,confirmation:phrase,user_id:partner});
 assert.equal(result.status,200);
 assert.match(result.headers.get('set-cookie'),/Max-Age=0/);
 const {receipt,state,lifecycleState}=await result.json();
 assert.equal(state,'complete');
 assert.equal(lifecycleState,'deletion_completed');
 assert.deepEqual(await (await call('deletion-status','guest',{receipt})).json(),{state:'complete',lifecycleState:'deletion_completed'});
 assert.equal((await call('delete',owner,{password,confirmation:phrase,receipt})).status,401);
 assert.equal(await api.currentUser(cookies[owner],env),null);
 assert.equal((await api.currentUser(cookies[partner],env)).id,partner);
 assert.equal(sql.prepare('SELECT count(*) n FROM mu_users WHERE id=?').get(owner).n,0);
 for(const table of ['mu_sessions','mu_tokens','mu_telegram','mu_telegram_drafts','mu_period_cycles','mu_private_preferences','mu_goal_progress']){
  assert.equal(sql.prepare(`SELECT count(*) n FROM ${table} WHERE user_id=?`).get(owner).n,0,table);
 }
 assert.equal(sql.prepare("SELECT count(*) n FROM mu_records WHERE owner_id=? OR kind='cycle_consent'").get(owner).n,0);
 assert.equal(sql.prepare('SELECT count(*) n FROM mu_signup_codes WHERE email=?').get(owner+'@example.test').n,0);
 assert.equal(sql.prepare('SELECT count(*) n FROM mu_invites').get().n,0);
 assert.equal(sql.prepare("SELECT active FROM mu_spaces WHERE id='pair'").get().active,0);
 assert.equal(sql.prepare('SELECT body FROM mu_records WHERE id=?').get('own-'+partner).body.includes('Sensitive note '+partner),true);
 assert.ok(sql.prepare('SELECT id FROM mu_records WHERE id=?').get('shared-'+partner));
 assert.equal(sql.prepare("SELECT count(*) n FROM mu_records WHERE id=? AND kind='calendar_mark'").get('badge-'+owner).n,0);
 assert.deepEqual(JSON.parse(sql.prepare("SELECT body FROM mu_records WHERE id=? AND kind='calendar_mark' AND owner_id=?").get('badge-'+partner,partner).body).en,'Badge '+partner);
 assert.equal(sql.prepare('SELECT created_by FROM mu_goal_sessions WHERE id=?').get('session-'+partner).created_by,partner);
 assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(),[]);
 const login=await api.authRequest(new Request(origin+'/api/auth/login',{method:'POST',headers:{Origin:origin},body:JSON.stringify({email:owner+'@example.test',password})}),env);
 assert.equal(login.status,401);
 const data=await api.dataRequest(new Request(origin+'/api/calendar',{headers:{Cookie:cookies[partner]}}),env);
 const calendar=await data.json();
 assert.equal(calendar.couple,null);
 assert.equal(calendar.events.length,1);
});

test('transaction failure rolls back D1 while preserving committed independent tombstone for recovery',async t=>{
 const {sql,env,ledgerStore,call}=await fixture(t,{onWrite(query){if(query.startsWith('DELETE FROM mu_users'))throw Error('synthetic transaction failure')}});
 assert.equal((await call('delete','a',{password,confirmation:phrase})).status,202);
 assert.equal(sql.prepare('SELECT next_attempt FROM mu_account_deletions').get().next_attempt,-1);
 assert.equal(sql.prepare('SELECT count(*) n FROM mu_users').get().n,3);
 assert.equal(sql.prepare("SELECT count(*) n FROM mu_sessions WHERE user_id='a'").get().n,0);
 const tombstone=await api.readTombstoneForUser(ledgerStore,env.DELETION_LEDGER_ENCRYPTION_KEY,'a',{forbiddenKey:env.GOOGLE_TOKEN_ENCRYPTION_KEY});
 assert.ok(tombstone);
 assert.equal(tombstone.lifecycleState,'tombstone_committed');
});

test('independent ledger replay scrubs an isolated restored snapshot without provider calls',async t=>{
 const {sql,env}=await fixture(t);
 const restoredDeletion={user_id:'a',receipt_hash:await api.digest(api.randomToken()),deleted_at:123456};
 const provider=t.mock.method(globalThis,'fetch',async()=>assert.fail('Restore initiated a provider call'));
 await api.replayAccountDeletion(env.DB,restoredDeletion);
 await api.replayAccountDeletion(env.DB,restoredDeletion);
 assert.deepEqual(sql.prepare('SELECT id FROM mu_users ORDER BY id').all().map(row=>row.id),['b','other']);
 assert.equal(sql.prepare('SELECT count(*) n FROM mu_account_deletions').get().n,1);
 assert.equal(provider.mock.callCount(),0);
});

test('Google jobs survive local deletion, retry briefly, and never write original events',async t=>{
 const {sql,call,env}=await fixture(t);
 const access=await api.encryptSecret('synthetic-access',env.GOOGLE_TOKEN_ENCRYPTION_KEY,'a','access_token');
 const refresh=await api.encryptSecret('synthetic-refresh',env.GOOGLE_TOKEN_ENCRYPTION_KEY,'a','refresh_token');
 sql.prepare("INSERT INTO mu_gcal_connections(id,user_id,access_token_enc,refresh_token_enc,token_expires_at,granted_scopes,connected_at,updated_at) VALUES('gcal','a',?,?,0,'',0,0)").run(access,refresh);
 sql.prepare("INSERT INTO mu_gcal_watch_channels(channel_id,connection_id,user_id,calendar_id,resource_id,token_hash,expiration,created_at,updated_at) VALUES('channel','gcal','a','calendar','resource','hash',?,0,0)").run(Date.now()+60000);
 sql.prepare("INSERT INTO mu_gcal_outbox(id,user_id,connection_id,rooz_record_kind,rooz_event_id,operation,target_calendar_id,payload,idempotency_key,next_attempt_at,created_at,updated_at) VALUES('outbox','a','gcal','events','own-a','upsert','calendar','{}','idem',0,0,0)").run();
 let fails=true;
 const seen=[];
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const endpoint=new URL(input);
  assert.equal(init.method,'POST');
  assert.ok(['/calendar/v3/channels/stop','/revoke'].includes(endpoint.pathname));
  seen.push(endpoint.pathname);
  return new Response(null,{status:fails?503:204});
 });
 sql.exec("UPDATE mu_gcal_connections SET sync_lock_until=9007199254740991 WHERE user_id='a'");
 assert.equal((await call('delete','a',{password,confirmation:phrase})).status,409);
 sql.exec("UPDATE mu_gcal_connections SET sync_lock_until=0 WHERE user_id='a'");
 const response=await call('delete','a',{password,confirmation:phrase});
 assert.equal(response.status,202);
 const {receipt}=await response.json();
 assert.equal(sql.prepare('SELECT count(*) n FROM mu_gcal_watch_channels').get().n,0);
 assert.equal(sql.prepare('SELECT count(*) n FROM mu_gcal_outbox').get().n,0);
 await api.runAccountDeletionCleanup(env);
 assert.equal((await (await call('deletion-status','guest',{receipt})).json()).state,'pending');
 assert.deepEqual(seen,['/calendar/v3/channels/stop']);
 fails=false;
 sql.exec('UPDATE mu_account_deletions SET next_attempt=0');
 await api.runAccountDeletionCleanup(env);
 assert.deepEqual(seen,['/calendar/v3/channels/stop','/calendar/v3/channels/stop','/revoke']);
 assert.equal((await (await call('deletion-status','guest',{receipt})).json()).state,'complete');
 assert.deepEqual({...sql.prepare('SELECT access_token_enc,refresh_token_enc,channels FROM mu_account_deletions').get()},{access_token_enc:'',refresh_token_enc:'',channels:'[]'});
});


test('a concurrent Google cleanup completion is recorded using its persisted outcome',async t=>{
 const {sql,call,env,ledgerStore}=await fixture(t);
 sql.exec("INSERT INTO mu_gcal_connections(id,user_id,access_token_enc,refresh_token_enc,token_expires_at,granted_scopes,connected_at,updated_at) VALUES('gcal','a','','',0,'',0,0)");
 const batch=env.DB.batch.bind(env.DB);
 t.mock.method(env.DB,'batch',async statements=>{
  const result=await batch(statements);
  // Race only after the actual atomic transaction and before its caller
  // can act on its (correct but now older) pending receipt.
  if(result.at(-1)?.results?.[0]?.state==='pending'){
   sql.exec("UPDATE mu_account_deletions SET state='complete',attempts=1,lease_until=-1 WHERE user_id='a'");
  }
  return result;
 });
 const deletion=await call('delete','a',{password,confirmation:phrase});
 assert.equal(deletion.status,202);
 const receipt=(await deletion.json()).receipt;
 const pre=await (await call('deletion-status','guest',{receipt})).json();
 assert.equal(pre.state,'pending');
 assert.equal(pre.lifecycleState,'tombstone_committed');
 await api.runAccountDeletionCleanup(env);
 const post=await (await call('deletion-status','guest',{receipt})).json();
 assert.equal(post.state,'complete');
 const record=await api.readTombstoneForUser(ledgerStore,env.DELETION_LEDGER_ENCRYPTION_KEY,'a');
 assert.equal(record.lifecycleState,'deletion_completed');
 assert.equal(record.externalCleanup.googleCalendar,'revoked');
});

test('reservation whose atomic acknowledgement was lost fences without purging in that invocation',async t=>{
 const {sql,call,env,ledgerStore}=await fixture(t);
 const batch=env.DB.batch.bind(env.DB);
 let faults=0;
 t.mock.method(env.DB,'batch',async statements=>{
  const answer=await batch(statements);
  if(!faults&&answer.length===7&&answer[0].meta.changes===1){
   faults++;
   throw Error('Synthetic loss of reservation acknowledgement');
  }
  return answer;
 });
 const res=await call('delete','a',{password,confirmation:phrase});
 assert.equal(res.status,202);
 assert.equal(faults,1);
 const receipt=(await res.json()).receipt;
 const status=await (await call('deletion-status','guest',{receipt})).json();
 assert.equal(status.lifecycleState,'deletion_pending');
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM mu_users WHERE id='a'").get().n,1);
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM mu_sessions WHERE user_id='a'").get().n,0);
 assert.equal(await api.readTombstoneForUser(ledgerStore,env.DELETION_LEDGER_ENCRYPTION_KEY,'a'),null);
 await api.runAccountDeletionCleanup(env);
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM mu_users WHERE id='a'").get().n,0);
});

test('dedicated staged deletion holds safely until three separate slots prove freshness',async t=>{
 const {sql,call,env}=await fixture(t);
 env.ACCOUNT_DELETION_DEDICATED_CRON='true';
 const held=async()=>{
  const response=await call('delete','a',{password,confirmation:phrase});
  assert.equal(response.status,503);
  assert.equal((await response.json()).code,'DELETION_CRON_UNVERIFIED');
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM mu_sessions WHERE user_id='a'").get().n,1);
  assert.equal(sql.prepare("SELECT active FROM mu_spaces WHERE id='pair'").get().active,1);
 };
 await held();
 await api.runDedicatedAccountDeletionUnit(env,0);
 await api.runDedicatedAccountDeletionUnit(env,120000);
 await api.runDedicatedAccountDeletionUnit({...env,MAINTENANCE_MODE:'true'},240000);
 await held();
 await api.runDedicatedAccountDeletionUnit(env,240000);
 sql.prepare('UPDATE mu_limits SET expires=0 WHERE key=?').run('rooz-dedicated-deletion-terminal-v1');
 await held();
 await api.runDedicatedAccountDeletionUnit(env,120000);
 const result=await call('delete','a',{password,confirmation:phrase});
 assert.equal(result.status,200);
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM mu_sessions WHERE user_id='a'").get().n,0);
});

test('dedicated Google tick persists bounded chunks and never reports ready before terminal witness',async t=>{
 const {sql,call,env,ledgerStore,request}=await fixture(t);
 env.ACCOUNT_DELETION_DEDICATED_CRON='true';
 for(const time of [0,120000,240000])await api.runDedicatedAccountDeletionUnit(env,time);
 const access=await api.encryptSecret('synthetic-access',env.GOOGLE_TOKEN_ENCRYPTION_KEY,'a','access_token');
 const refresh=await api.encryptSecret('synthetic-refresh',env.GOOGLE_TOKEN_ENCRYPTION_KEY,'a','refresh_token');
 sql.prepare("INSERT INTO mu_gcal_connections(id,user_id,access_token_enc,refresh_token_enc,token_expires_at,granted_scopes,connected_at,updated_at) VALUES('gcal','a',?,?,0,'',0,0)").run(access,refresh);
 for(let i=0;i<7;i++){
  sql.prepare("INSERT INTO mu_gcal_watch_channels(channel_id,connection_id,user_id,calendar_id,resource_id,token_hash,expiration,created_at,updated_at) VALUES(?,'gcal','a',?,'resource','hash',?,0,0)")
   .run('synthetic-watch'+i,'synthetic-calendar'+i,Date.now()+60000);
 }
 const seen=[];
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const path=new URL(input).pathname;
  assert.equal(init?.method,'POST');
  assert.ok(['/calendar/v3/channels/stop','/revoke'].includes(path));
  seen.push(path);
  return new Response(null,{status:204});
 });
 const callbacks=[];
 const response=await api.accountDataRequest(request('delete','a',{password,confirmation:phrase}),env,{waitUntil:p=>callbacks.push(p)});
 assert.equal(response.status,202);
 const receipt=(await response.json()).receipt;
 assert.equal(callbacks.length,0);
 assert.equal(seen.length,0);
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM mu_sessions WHERE user_id='a'").get().n,0);
 assert.equal(sql.prepare("SELECT active FROM mu_spaces WHERE id='pair'").get().active,0);
 const state=()=>sql.prepare("SELECT state,attempts,channels,lease_until,access_token_enc,refresh_token_enc FROM mu_account_deletions WHERE user_id='a'").get();
 await api.runDedicatedAccountDeletionUnit(env,240000);
 assert.equal(seen.length,6);
 assert.equal(JSON.parse(state().channels).length,1);
 assert.equal(state().state,'pending');
 assert.equal(state().attempts,0);
 await api.runDedicatedAccountDeletionUnit(env,240000);
 assert.equal(seen.length,8);
 assert.equal(seen.at(-1),'/revoke');
 assert.equal(state().state,'complete');
 assert.equal(state().lease_until,-1);
 assert.deepEqual([state().access_token_enc,state().refresh_token_enc],['','']);
 assert.equal((await (await call('deletion-status','guest',{receipt})).json()).state,'pending');
 await api.runDedicatedAccountDeletionUnit(env,120000);
 assert.equal(seen.length,8);
 assert.equal((await (await call('deletion-status','guest',{receipt})).json()).state,'complete');
 const ledger=await api.readTombstoneForUser(ledgerStore,env.DELETION_LEDGER_ENCRYPTION_KEY,'a');
 assert.equal(ledger.externalCleanup.googleCalendar,'revoked');
});
