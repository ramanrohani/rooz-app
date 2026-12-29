import assert from 'node:assert/strict';
import {test} from 'node:test';
import {database} from './helpers/d1.mjs';
import {importTestBundle} from './helpers/coverage.mjs';

const api=await importTestBundle(`export * from './lib/multiuser-data';export * from './lib/multiuser-auth';export {tehranDateKey} from './lib/calendar';export * from './app/read-calendar';export {snapshot} from './lib/offline-operations';`);
const origin='https://fixture.example.test',path='/api/calendar';
const pageUrl=cursor=>path+'?goalAfter='+encodeURIComponent(JSON.stringify(cursor));
const today=api.tehranDateKey(),date=n=>new Date(Date.parse(today+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);

async function fixture(t,{paired=false}={}){
 const {sql,db}=database();t.after(()=>sql.close());
 const cookies={};
 for(const [i,id] of ['a','b','unrelated'].entries()){
  sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run(id,id+'@fixture.example.test',id,'unused');
  sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(id);
  sql.prepare("INSERT INTO mu_members VALUES(?,?,'solo')").run(id,id);
  const token=String(i+1).repeat(64);cookies[id]=api.sessionCookie+'='+token;
  sql.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').run(await api.digest(token),id,Date.now()+600000);
 }
 if(paired)sql.exec("INSERT INTO mu_spaces(id,kind) VALUES('pair','couple');INSERT INTO mu_members VALUES('a','pair','couple'),('b','pair','couple')");
 const env={DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:origin};
 const goal=(id,owner='a',space=owner,title='Synthetic goal')=>sql.prepare(`INSERT INTO mu_goals(id,owner_id,space_id,title,target,start_date,deadline,period,session_minutes,mode,created_at,updated_at) VALUES(?,?,?,?,100000,?,?,'custom',30,'manual',0,0)`).run(id,owner,space,title,date(-100),date(7));
 const session=(id,g,day,start='23:00',end='23:30',owner='a',status='scheduled')=>sql.prepare('INSERT INTO mu_goal_sessions(id,goal_id,date,start,end,status,source,created_by,created_at) VALUES(?,?,?,?,?,?,\'manual\',?,0)').run(id,g,day,start,end,status,owner);
 const read=(url=path,owner='a',expected=undefined)=>{
  const scope=sql.prepare("SELECT s.id FROM mu_spaces s JOIN mu_members m ON m.space_id=s.id WHERE s.active=1 AND m.kind='couple' AND m.user_id=?").get(owner)?.id||'';
  const headers=expected===undefined&&url.includes('goalAfter=')?{'X-Rooz-Account':owner,'X-Rooz-Space':scope}:expected||{};
  return api.dataRequest(new Request(origin+url,{headers:{Cookie:cookies[owner],...headers}}),env);
 };
 const json=async(...args)=>{const response=await read(...args);assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'private, no-store');return await response.json()};
 function history(n){
  goal('history');
  // Valid 30-minute sessions at nine non-overlapping times per past day.
  for(let i=0;i<n;i++){
   const d=1+Math.floor(i/9),hour=String(6+i%9).padStart(2,'0');
   session('old-'+i,'history',date(-d),hour+':00',hour+':30');
  }
 }
 function disconnect(){sql.exec("UPDATE mu_spaces SET active=0 WHERE id='pair';DELETE FROM mu_members WHERE space_id='pair'")}
 return {sql,db,env,goal,session,read,json,history,disconnect};
}
async function readWithFetch(f,owner='a',before=()=>{}){
 const fetch=globalThis.fetch;
 const trace=[];
 globalThis.fetch=async (url,options)=>{
  assert.equal(options.credentials,'include');assert.equal(options.cache,'no-store');
  trace.push(url);await before(url,trace);
  return f.read(url,typeof owner==='function'?owner():owner,options.headers||{});
 };
 try{const data=await api.readCalendar(()=>trace.push('redact'));return {data,trace}}
 finally{globalThis.fetch=fetch}
}

test('calendar reads all 501 expired scheduled rows plus today and future without refreshing/mutating schedule, alongside record pages',async t=>{
 const f=await fixture(t);f.history(501);
 f.session('today','history',today);f.session('future','history',date(1));
 f.session('completed','history',date(2),'23:00','23:30','a','completed');
 f.session('cancelled','history',date(3),'23:00','23:30','a','cancelled');
 f.goal('other-goal','unrelated');f.session('unrelated-id','other-goal',today,'18:00','18:30','unrelated');
 const record=f.sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES(?,'a','a','personal_tasks','{}',?)");
 for(let i=0;i<501;i++)record.run('task-'+i,i);
 const first=await f.json();
 assert.equal(first.goal_sessions.length,500);assert.equal(first.goal_sessions.some(s=>s.id==='today'),false);
 assert.deepEqual(first.nextGoalCursor,[first.goal_sessions.at(-1).date,first.goal_sessions.at(-1).start,first.goal_sessions.at(-1).end,'a']);
 const recordPage=await f.json(path+'?before='+first.nextCursor.updated+'&beforeId='+first.nextCursor.id);
 assert.deepEqual(recordPage.goal_sessions,[]);assert.equal(recordPage.nextGoalCursor,null);
 const tail=await f.json(pageUrl(first.nextGoalCursor));assert.deepEqual(Object.keys(tail).sort(),['couple','goal_sessions','me','nextGoalCursor']);
 assert.deepEqual(tail.goal_sessions.map(s=>s.id),['old-8','today','future']);assert.equal(tail.nextGoalCursor,null);
 const before=f.sql.prepare("SELECT COUNT(*) n FROM mu_goal_sessions WHERE status='scheduled'").get().n;
 const {data,trace}=await readWithFetch(f);
 assert.deepEqual(trace,[path,path+'?before='+first.nextCursor.updated+'&beforeId='+first.nextCursor.id,pageUrl(first.nextGoalCursor)]);
 assert.equal(data.goal_sessions.length,503);
 assert.equal(new Set(data.goal_sessions.map(s=>s.id)).size,503);
 assert.equal(data.personal_tasks.length,501);
 assert.ok(data.goal_sessions.some(s=>s.id==='old-500'));
 assert.ok(data.goal_sessions.some(s=>s.id==='today'&&s.date===today));
 assert.ok(data.goal_sessions.some(s=>s.id==='future'));
 assert.ok(api.snapshot(data).goal_sessions.some(s=>s.id==='today'),'personal current session survives creation of offline snapshot');
 assert.ok(!data.goal_sessions.some(s=>['completed','cancelled','unrelated-id'].includes(s.id)));
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM mu_goal_sessions WHERE status='scheduled'").get().n,before,'reader never refreshes or mutates goals');
});

test('boundary ties stay on one page, busy aliases remain opaque, and forged valid cursors cannot expand scope',async t=>{
 const f=await fixture(t,{paired:true});f.history(499);
 f.goal('private-goal-1','b','b','PRIVATE_TITLE_ONE');f.goal('private-goal-2','b','b','PRIVATE_TITLE_TWO');
 f.session('PRIVATE_ID_ONE','private-goal-1',today,'09:00','09:30','b');
 f.session('PRIVATE_ID_TWO','private-goal-2',today,'09:00','09:30','b');
 // Additional shared/details and unrelated data ensure the page is scoped.
 f.goal('shared','b','pair','Shared goal');f.session('shared-session','shared',today,'10:00','10:30','b');
 f.goal('other-goal','unrelated');f.session('unrelated-id','other-goal',today,'11:00','11:30','unrelated');
 const first=await f.json();assert.equal(first.goal_sessions.length,499);
 const {data}=await readWithFetch(f);assert.equal(data.goal_sessions.length,502);
 const busy=data.goal_sessions.filter(s=>s.visibility==='busy');assert.equal(busy.length,2);
 assert.equal(new Set(busy.map(s=>s.id)).size,2);assert.ok(busy.every(s=>s.id.startsWith('busy:')&&s.title==='زمان مشغول'&&s.goal_id===undefined&&s.source===undefined&&s.revision===undefined));
 assert.ok(data.goal_sessions.some(s=>s.id==='shared-session'&&s.shared===1&&s.visibility==='details'));
 assert.doesNotMatch(JSON.stringify(data),/PRIVATE_(?:ID|TITLE)|private-goal-|unrelated-id/);
 const offline=api.snapshot(data);
 assert.equal(offline.goal_sessions.length,499);
 assert.ok(offline.goal_sessions.every(s=>s.owner_id==='a'&&s.shared===0));
 assert.doesNotMatch(JSON.stringify(offline),/Shared goal|shared-session|busy:/);

 const own=await f.json(pageUrl(first.nextGoalCursor),'b');assert.ok(own.goal_sessions.some(s=>s.id==='PRIVATE_ID_ONE'));
 const unrelated=await f.json(pageUrl(first.nextGoalCursor),'unrelated');
 assert.deepEqual(unrelated.goal_sessions.map(s=>s.id),['unrelated-id']);
 f.disconnect();
 const deniedPartner=await f.json(pageUrl(first.nextGoalCursor));assert.equal(deniedPartner.couple,null);assert.deepEqual(deniedPartner.goal_sessions,[]);
});

test('a 501-row pathological equal public tuple cannot silently truncate or return any private cursor',async t=>{
 const f=await fixture(t,{paired:true});
 for(let n=0;n<501;n++){
  f.goal('private-goal-'+n,'b','b','PRIVATE_'+n);f.session('private-id-'+n,'private-goal-'+n,today,'09:00','09:30','b');
 }
 const response=await f.read();assert.equal(response.status,503);assert.doesNotMatch(await response.text(),/private-id|private-goal|PRIVATE_|nextGoalCursor/);
});

test('malformed, oversized, repeat and mixed record/goal cursors fail; continuation query errors are not empty success',async t=>{
 const f=await fixture(t);f.history(501);
 for(const value of [null,[],[today,'09:00','09:30'],[today,'25:00','25:30','a'],['2026-02-30','09:00','09:30','a'],[today,'09:00','09:00','a'],[today,'09:00','09:30','x'.repeat(200)],[today,'09:00','09:30','DROP TABLE'],{date:today}]){
  assert.equal((await f.read(pageUrl(value))).status,400);
 }
 const first=await f.json(),url=pageUrl(first.nextGoalCursor);
 assert.equal((await f.read(url,'a',{})).status,400,'expected headers required for a continuation');
 const wrongAccount=await f.read(url,'a',{'X-Rooz-Account':'b','X-Rooz-Space':''});
 assert.equal(wrongAccount.status,401);assert.doesNotMatch(await wrongAccount.text(),/goal_sessions|old-/);
 const wrongScope=await f.read(url,'a',{'X-Rooz-Account':'a','X-Rooz-Space':'stale-pair'});
 assert.equal(wrongScope.status,200);assert.deepEqual(await wrongScope.json(),{me:'a',couple:null,goal_sessions:[],nextGoalCursor:null});

 for(const malformed of [path+'?goalAfter=',path+'?goalAfter=%7B',url+'&goalAfter='+encodeURIComponent(JSON.stringify(first.nextGoalCursor)),url+'&before=1',url+'&beforeId=x']){
  assert.equal((await f.read(malformed)).status,400);
 }
 const old=f.env.DB;f.env.DB={...old,prepare(query){if(query.includes('FROM mu_goal_sessions s JOIN mu_goals g'))throw Error('synthetic unavailable query');return old.prepare(query)}};
 assert.equal((await f.read(url)).status,503);
});

test('disconnect between initial and goal continuation redacts and retries without mixing prior partner pages',async t=>{
 const f=await fixture(t,{paired:true});f.history(501);f.goal('partner-secret','b','b','PRIVATE');f.session('secret-session','partner-secret',today,'10:00','10:30','b');
 // Partner details present on initial page to test discard rather than
 // relying only on a partner item that would have been on the tail.
 f.goal('shared-old','b','pair','SHARED_OLD');f.session('shared-old-session','shared-old',date(-80),'10:00','10:30','b');
 let disconnected=false;
 const {data,trace}=await readWithFetch(f,'a',url=>{if(url.includes('goalAfter=')&&!disconnected){disconnected=true;f.disconnect()}});
 assert.equal(trace.filter(x=>x==='redact').length,1);
 assert.equal(trace.filter(x=>x===path).length,2);
 assert.equal(data.couple,null);
 assert.ok(data.goal_sessions.every(s=>s.owner_id==='a'&&s.shared===0));
 assert.equal(data.goal_sessions.length,501);
 assert.doesNotMatch(JSON.stringify(data),/SHARED_OLD|secret-session|partner-secret|busy:/);
});

test('membership changing during a continuation query returns the new scope with no stale rows',async t=>{
 const f=await fixture(t,{paired:true});f.history(501);f.goal('shared','b','pair','SHARED_PRIVATE');f.session('shared-session','shared',today,'10:00','10:30','b');
 const first=await f.json();
 const old=f.env.DB;let changed=false;
 f.env.DB={...old,prepare(query){
  const stmt=old.prepare(query);
  if(query.includes('FROM mu_goal_sessions s JOIN mu_goals g')&&!changed){
   const all=stmt.all.bind(stmt);
   stmt.all=async()=>{const result=await all();changed=true;f.disconnect();return result};
  }
  return stmt;
 }};
 const tail=await f.json(pageUrl(first.nextGoalCursor));
 assert.equal(changed,true);assert.equal(tail.couple,null);assert.deepEqual(tail.goal_sessions,[]);assert.equal(tail.nextGoalCursor,null);
});

test('account change during goal continuation ends session and does not retry or publish the other account',async t=>{
 const f=await fixture(t);f.history(501);
 let owner='a';
 await assert.rejects(readWithFetch(f,()=>owner,url=>{if(url.includes('goalAfter='))owner='b'}),api.SessionEnded);
});
