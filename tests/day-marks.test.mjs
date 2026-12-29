import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './helpers/d1.mjs';
import {importTestBundle} from './helpers/coverage.mjs';
const {campaignContent,publishCampaignBatch,campaignRequest,suggestionsRequest,dataRequest,digest}=await importTestBundle(`
 export {campaignContent} from './lib/campaigns';export {publishCampaignBatch} from './lib/campaign-delivery';
 export {campaignRequest} from './lib/admin/campaigns';export {suggestionsRequest} from './lib/suggestions';
 export {dataRequest} from './lib/multiuser-data';export {digest} from './lib/multiuser-auth';
`);
const marks=[{date:'2027-03-21',kind:'holiday'},{date:'2027-03-22',kind:'occasion'},{date:'2027-03-23',kind:'holiday'}];
const content={type:'date_marks',fa:{title:'نوروز',message:'پیشنهاد برای تقویم'},en:{title:'Nowruz',message:'Calendar suggestions'},
 audience:'selected',users:['a','b','c','d','e','f','g','h'],channels:['inApp'],action:'',timezone:'Asia/Tehran',marks};
test('date-mark drafts validate a bounded list of unique real civil days and cannot send outside the app',()=>{
 for(const change of [{marks:[]},{marks:null},{marks:[null]},{marks:[marks[0],marks[0]]},{marks:[{date:'2027-02-29',kind:'holiday'}]},
  {marks:[{date:'2027-03-21T00:00:00Z',kind:'holiday'}]},{marks:[{date:'2027-03-21',kind:'event'}]},
  {marks:Array.from({length:25},(_,i)=>({date:'2027-03-'+String(i+1).padStart(2,'0'),kind:'occasion'}))},
  {channels:['inApp','telegram']},{channels:['push']},{event:{}},{type:'suggestion'},{type:'general'},{audience:''},{action:'/?page=calendar'}])
  assert.equal(campaignContent({...content,...change}),null);
 const value=campaignContent({...content,marks:[...marks].reverse()});
 assert.deepEqual(value.marks,marks);assert.ok(!('event'in value));
 assert.ok(campaignContent({...content,marks:[{date:'2028-02-29',kind:'occasion'}]}));
});

test('private day badges require review, in-app delivery and individual consent, and never reserve time',async t=>{
 const {db,sql}=database();t.after(()=>sql.close());
 const now=Date.now(),origin='https://synthetic.invalid',actor={id:'ops',role:'super',hash:'admin-fixture',authenticated_at:now};
 const env={APP_ENV:'staging',NOTIFICATIONS_ENABLED:'true',CAMPAIGNS_ENABLED:'true',APP_ORIGIN:origin,DB:db};
 const run=(q,...args)=>sql.prepare(q).run(...args),row=(q,...args)=>sql.prepare(q).get(...args);
 const tokens={};
 for(const id of 'abcdefghi'){
  run("INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,'fixture',1)",id,id+'@synthetic.invalid',id);
  run("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')",id);
  run("INSERT INTO mu_members VALUES(?,?,'solo')",id,id);
  tokens[id]=await digest('synthetic-'+id);
  run('INSERT INTO mu_sessions VALUES(?,?,?)',await digest(tokens[id]),id,now+3600000);
 }
 sql.exec("INSERT INTO mu_spaces(id,kind) VALUES('pair','couple'); INSERT INTO mu_members VALUES('a','pair','couple'),('b','pair','couple'); UPDATE ops_user_state SET suspended=1 WHERE user_id='c'");
 run('INSERT INTO mu_notice_preferences(user_id,settings) VALUES(?,?)','d',JSON.stringify({inApp:false,categories:[]}));
 run("INSERT INTO ops_admins(id,handle,role,password_hash,totp_envelope,created_at) VALUES('ops','fixture','super','fixture','fixture',?)",now);
 run('INSERT INTO ops_sessions VALUES(?,?,?,?,?)',actor.hash,actor.id,now,now+3600000,now+3600000);
 const admin=(body,who=actor)=>campaignRequest(new Request(origin+'/api/admin/campaigns',{method:'POST',body:JSON.stringify(body)}),env,who);
 const request=(user,body,path='suggestions',account=user)=>new Request(origin+'/api/'+path,{method:body?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json',Cookie:'__Host-rooz_staging='+tokens[user],'X-Rooz-Account':account},body:body&&JSON.stringify(body)});
 const act=(user,body)=>suggestionsRequest(request(user,body),env);
 const list=async user=>(await (await suggestionsRequest(request(user,null,'suggestions?marks=2027-03-01'),env)).json()).marks;
 assert.equal((await admin({action:'preview',content},{...actor,role:'read'})).status,403);
 const saved=await admin({action:'save',name:'Synthetic',content,publishAt:now,expires:now+3600000});
 assert.equal(saved.status,200);const {id}=await saved.json();
 const {estimate}=await (await admin({action:'preview',content})).json();
 assert.equal(estimate,6);
 const publish={action:'publish',id,revision:1,estimate};
 assert.equal((await admin(publish)).status,403);
 assert.equal((await admin({...publish,confirm:true})).status,200);
 assert.equal((await admin({...publish,confirm:true})).status,409);
 await publishCampaignBatch(env,Date.now());await publishCampaignBatch(env,Date.now());
 assert.equal(row("SELECT COUNT(*) n FROM mu_notices WHERE category='suggestions' AND in_app=1 AND push_allowed=0").n,6);
 assert.equal(row("SELECT COUNT(*) n FROM ops_campaign_recipients WHERE telegram_status IS NOT NULL").n,0);
 const offer=(await (await act('a')).json()).campaigns[0];
 assert.deepEqual(offer.marks,marks);assert.ok(!offer.users&&!offer.event);
 const eventPath=await dataRequest(request('a',{action:'save',suggestion:id,suggestionAccount:'a',event:{date:marks[0].date,title:'Nowruz',all_day:true,category:'personal'}},'calendar'),env);
 assert.equal(eventPath.status,409);
 const accept={action:'accept_marks',id,dates:[marks[0].date,marks[2].date]};
 assert.equal((await act('a',{action:'view',id})).status,200);
 assert.deepEqual(await list('a'),[]);
 assert.equal((await suggestionsRequest(request('a',accept,'suggestions','b'),env)).status,409);
 assert.equal((await act('c',accept)).status,401);
 assert.equal((await act('i',accept)).status,409);
 assert.equal((await act('a',{...accept,dates:['2027-04-01']})).status,409);
 assert.equal((await act('a',{...accept,dates:['2027-03-21','2027-03-21']})).status,400);
 await act('b',{action:'dismiss',id});assert.equal((await act('b',accept)).status,409);
 run("UPDATE mu_notices SET hidden=1 WHERE user_id='e'");assert.equal((await act('e',accept)).status,409);
 run("UPDATE mu_notices SET expires=? WHERE user_id='f'",now-10);assert.equal((await act('f',accept)).status,409);
 assert.equal(row("SELECT COUNT(*) n FROM mu_records").n,0);
 assert.equal((await act('a',accept)).status,200);
 assert.equal((await (await act('a',accept)).json()).alreadyResponded,true);
 assert.equal((await (await act('a')).json()).campaigns.length,0);
 assert.equal(row("SELECT COUNT(*) n FROM ops_campaign_recipients WHERE state='accepted' AND event_id IS NULL").n,1);
 assert.equal(row("SELECT COUNT(*) n FROM mu_records WHERE kind='calendar_mark' AND space_id='a' AND owner_id='a'").n,2);
 assert.equal(row("SELECT COUNT(*) n FROM mu_records WHERE kind<>'calendar_mark'").n,0);
 assert.equal(row("SELECT COUNT(*) n FROM mu_notice_schedule").n,0);
 assert.equal(row("SELECT COUNT(*) n FROM mu_push_jobs").n,0);
 assert.equal(row("SELECT COUNT(*) n FROM mu_gcal_outbox").n,0);
 assert.equal(row("SELECT COUNT(*) n FROM mu_gcal_event_mappings").n,0);
 assert.equal(row("SELECT COUNT(*) n FROM mu_notices WHERE seen IS NOT NULL AND user_id IN ('a','b')").n,2);
 assert.deepEqual(await list('b'),[]);
 for(const user of ['a','b']){
  const data=await (await dataRequest(request(user,null,'calendar'),env)).json();
  assert.deepEqual(data.events,[]);assert.deepEqual(data.milestones,[]);assert.doesNotMatch(JSON.stringify(data),/Nowruz|calendar_mark/);
 }
 run("UPDATE ops_campaigns SET state='cancelled' WHERE id=?",id);assert.equal((await act('g',accept)).status,409);
 run("UPDATE ops_campaigns SET state='published',expires=? WHERE id=?",now-10,id);assert.equal((await act('h',accept)).status,409);
 run('DELETE FROM mu_notices');
 const remove={action:'remove_mark',...marks[0]};
 assert.equal((await act('b',remove)).status,200);
 assert.deepEqual(await list('a'),[marks[0],marks[2]].map(m=>({...m,fa:'نوروز',en:'Nowruz'})));
 assert.equal((await act('a',remove)).status,200);
 assert.equal((await act('a',remove)).status,200);
 assert.equal((await act('a',accept)).status,200);
 assert.deepEqual(await list('a'),[{...marks[2],fa:'نوروز',en:'Nowruz'}]);
 // Private marker rows must never consume the generic calendar page or become its cursor.
 sql.exec(`WITH RECURSIVE seq(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM seq WHERE x<501)
  INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated)
  SELECT 'fixture-mark:'||x,'a','a','calendar_mark','{}',x FROM seq`);
 const page=await (await dataRequest(request('a',null,'calendar'),env)).json();
 assert.equal(page.nextCursor,null);
 assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(),[]);
});
