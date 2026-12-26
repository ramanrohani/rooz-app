import assert from 'node:assert/strict';
import {test} from 'node:test';
import {database} from './helpers/d1.mjs';
import {importTestBundle} from './helpers/coverage.mjs';

const {dataRequest,digest,snapshot}=await importTestBundle(`
 export {dataRequest} from './lib/multiuser-data';
 export {digest} from './lib/multiuser-auth';
 export {snapshot} from './lib/offline-operations';
`);
const legacyScope=ph=>`((r.space_id IN (${ph}) AND EXISTS(SELECT 1 FROM mu_members current WHERE current.user_id=? AND current.space_id=r.space_id)) OR (r.kind='events' AND r.owner_id IN (SELECT user_id FROM mu_members WHERE space_id=? AND EXISTS(SELECT 1 FROM mu_members viewer WHERE viewer.space_id=mu_members.space_id AND viewer.user_id=?)) AND r.space_id IN (SELECT space_id FROM mu_members WHERE kind='solo')))`;
const excludedKinds=['cycle_consent','cycle_processing','create_receipt','offline_key','calendar_mark'];
const origin='https://synthetic.invalid';
const event=(title,visibility='details',shared=0)=>JSON.stringify({title,date:'2027-01-02',start:'10:00',end:'11:00',visibility,shared,notes:title+' private note'});
test('solo indexed record reads match the previous bounded query under high volume, mixed ownership, cursors and membership revocation',async t=>{
 const {sql,db}=database();t.after(()=>sql.close());
 const users=['a','b','c'],tokens={};
 for(const id of users){
  sql.prepare("INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,'fixture',1)").run(id,id+'@synthetic.invalid',id);
  sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(id);
  sql.prepare("INSERT INTO mu_members VALUES(?,?,'solo')").run(id,id);
  tokens[id]=await digest('fixture-'+id);
  sql.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').run(await digest(tokens[id]),id,Date.now()+3600000);
 }
 const insert=sql.prepare('INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES(?,?,?,?,?,?)');
 for(let i=0;i<1205;i++)insert.run('own-'+String(i).padStart(4,'0'),'a','a','events',event('Own '+i),100+(i%3));
 // More than one page of PRIVATE metadata with newer timestamps; none may
 // consume a generic calendar cursor or become a visible event.
 for(let i=0;i<650;i++)insert.run('excluded-'+String(i).padStart(4,'0'),'a','a',excludedKinds[i%excludedKinds.length],'{}',200);
 sql.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<20000)
  INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated)
  SELECT 'foreign-'||i,'c','c','events','{"title":"Foreign record","visibility":"details","shared":0}',300 FROM n`);
 insert.run('partner-details','b','b','events',event('Partner visible'),101);
 insert.run('partner-busy','b','b','events',event('Partner secret','busy'),101);
 insert.run('partner-private-task','b','b','personal_tasks','{"title":"Partner task private"}',400);
 insert.run('partner-private-mark','b','b','calendar_mark','{"title":"Partner mark private"}',400);
 const observed=[];
 let revokeBeforeRecordQuery=null,paired=false;
 const wrapped={...db,prepare(query){
  const stmt=db.prepare(query);
  if(!query.startsWith('SELECT r.* FROM mu_records r WHERE '))return stmt;
  let params;
  return {
   ...stmt,
   bind(...args){params=args;stmt.bind(...args);return this},
   async all(){
    if(revokeBeforeRecordQuery){
     const revoked=revokeBeforeRecordQuery;
     revokeBeforeRecordQuery=null;
     const revokedSpace=revoked==='couple'?'pair':'a';
     sql.prepare("DELETE FROM mu_members WHERE user_id='a' AND space_id=? AND kind=?").run(revokedSpace,revoked);
    }
    const tail=query.indexOf(" AND (r.kind<>'comments'");
    assert.ok(tail>0);assert.match(query,/ORDER BY r.updated DESC,r.id LIMIT 501$/);
    for(const kind of excludedKinds)assert.ok(query.includes("'"+kind+"'"));
    const current=await stmt.all();
    const spaces=paired?['a','pair']:['a'],ph=spaces.map(()=>'?').join(',');
    const referenceQuery='SELECT r.* FROM mu_records r WHERE '+legacyScope(ph)+query.slice(tail);
    const referenceParams=[...spaces,'a',paired?'pair':'','a','a',...params.slice(-3)];
    const reference=sql.prepare(referenceQuery).all(...referenceParams);
    assert.deepEqual(current.results.map(x=>x.id),reference.map(x=>x.id),'exact ordered IDs, including the 501st sentinel');
    assert.deepEqual(current.results,reference,'exact rows and record values');
    const plan=sql.prepare('EXPLAIN QUERY PLAN '+query).all(...params).map(x=>x.detail);
    const referencePlan=sql.prepare('EXPLAIN QUERY PLAN '+referenceQuery).all(...referenceParams).map(x=>x.detail);
    assert.ok(current.results.length<=501);
    observed.push({query,params,plan,referencePlan,count:current.results.length,paired});
    return current;
   },
  };
 }};
 const env={APP_ENV:'staging',APP_ORIGIN:origin,DB:wrapped};
 const read=async(cursor,token=tokens.a)=>{
  const qs=cursor?new URLSearchParams({before:String(cursor.updated),beforeId:cursor.id}):'';
  return dataRequest(new Request(origin+'/api/calendar'+(qs?'?'+qs:''),{headers:{Cookie:'__Host-rooz_staging='+token,'X-Rooz-Account':'a'}}),env);
 };
 async function pages(){
  const results=[];let cursor=null;const seenCursors=new Set();
  do{
   assert.ok(results.length<5,'fixture paging remains bounded');
   const response=await read(cursor);assert.equal(response.status,200);
   const json=await response.json();results.push(json);
   if(json.nextCursor){const key=JSON.stringify(json.nextCursor);assert.ok(!seenCursors.has(key));seenCursors.add(key)}
   cursor=json.nextCursor;
  }while(cursor);
  return results;
 }
 assert.equal((await read(null,'bad-session')).status,401);
 const solo=await pages();
 assert.equal(solo.length,3);
 const own=solo.flatMap(p=>p.events);
 assert.equal(own.length,1205);
 assert.equal(new Set(own.map(x=>x.id)).size,1205);
 assert.ok(own.every(x=>x.owner_id==='a'&&x.offline_personal===true));
 assert.ok(solo.every(p=>p.couple===null&&!p.tasks.length&&!p.personal_tasks.length));
 assert.doesNotMatch(JSON.stringify(solo),/Foreign record|Partner (?:visible|secret|task|mark)|excluded-/);
 assert.deepEqual(observed.map(o=>o.count),[501,501,205]);
 for(const rec of observed){
  assert.equal(rec.params.length,6);
  assert.match(rec.query,/WHERE r\.space_id=\? AND EXISTS\(/);
  assert.ok(rec.plan.some(p=>p.includes('mu_records_scope')&&p.includes('space_id=?')),'direct space index is selected');
  assert.ok(!rec.plan.some(p=>/^SCAN r\b/.test(p)),'no solo mu_records scan in representative SQLite plan');
 }
 console.log('Synthetic 20,000 unrelated rows; solo plan:',observed[0].plan.join(' | '));
 console.log('Previous query plan:',observed[0].referencePlan.join(' | '));
 sql.exec("INSERT INTO mu_spaces(id,kind) VALUES('pair','couple'); INSERT INTO mu_members VALUES('a','pair','couple'),('b','pair','couple')");
 insert.run('pair-event','pair','b','events',event('Pair visible','details',1),101);
 insert.run('pair-task','pair','b','tasks','{"title":"Pair card"}',101);
 paired=true;
 const pair=await pages();
 const visible=pair.flatMap(p=>p.events);
 assert.equal(visible.filter(x=>x.owner_id==='a').length,1205);
 assert.equal(visible.filter(x=>x.owner_id==='b').length,3);
 assert.ok(visible.some(x=>x.id==='partner-details'&&x.title==='Partner visible'));
 assert.ok(visible.some(x=>x.id==='pair-event'&&x.title==='Pair visible'));
 const busy=visible.find(x=>x.owner_id==='b'&&x.visibility==='busy');
 assert.match(busy.id,/^busy:/);assert.equal(busy.title,'زمان مشغول');
 assert.doesNotMatch(JSON.stringify(pair),/Partner secret|Partner task private|Partner mark private|Foreign record|excluded-/);
 const privateSnapshots=pair.map(p=>snapshot(p));
 assert.ok(privateSnapshots.every(p=>p.couple===null&&p.members.every(m=>m.id==='a')&&p.events.every(e=>e.owner_id==='a'&&e.offline_personal===true)&&!p.tasks.length));
 // The couple lookup can become stale before SELECT. Both queries must recheck
 // viewer membership in SQL, and neither may return the disconnected partner records.
 revokeBeforeRecordQuery='couple';
 const race=await (await read(null)).json();
 assert.ok(race.events.every(x=>x.owner_id==='a'));
 assert.doesNotMatch(JSON.stringify(race.events),/Partner|Pair visible|Foreign record|excluded-/);
 paired=false;
 const after=await pages();
 assert.equal(after.flatMap(p=>p.events).length,1205);
 assert.ok(after.every(p=>p.couple===null));
 // The indexed solo branch must also fail closed if its own membership
 // disappears after the initial solo-space lookup but before record SELECT.
 revokeBeforeRecordQuery='solo';
 const soloRevoked=await (await read(null)).json();
 assert.deepEqual(soloRevoked.events,[]);assert.equal(soloRevoked.nextCursor,null);
 assert.equal((await read(null)).status,503);
 assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(),[]);
});
