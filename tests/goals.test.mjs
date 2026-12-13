import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {database} from './helpers/d1.mjs';
const dir=mkdtempSync(tmpdir()+'/rooz-goals-');
const {sql,db}=database();
try{
 await build({stdin:{contents:"export * from './lib/multiuser-goals';export * from './lib/multiuser-data';export * from './lib/multiuser-auth';export * from './lib/goal-scheduler';export * from './lib/goal-reminders';export * from './lib/telegram-assistant';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',outfile:dir+'/api.mjs'});
 const {goalsRequest,dataRequest,digest,sessionCookie,planGoals,runGoalReminders,telegramAssistantUpdate}=await import(pathToFileURL(dir+'/api.mjs'));
 const cookies={};for(const id of ['a','b','c']){const token=id.repeat(64);sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run(id,id+'@test.example',id,'unused');sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(id);sql.prepare("INSERT INTO mu_members VALUES(?,?,'solo')").run(id,id);sql.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').run(await digest(token),id,Date.now()+60000);cookies[id]=sessionCookie+'='+token}
 const env={DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser'};
 const request=(user,body)=>new Request('https://test.example/api/goals',{method:body?'POST':'GET',headers:{Cookie:cookies[user],Origin:'https://test.example','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 const post=async(user,body)=>{const r=await goalsRequest(request(user,body),env);return {status:r.status,...await r.json()}};
 const get=async(user)=>(await goalsRequest(request(user),env)).json();
 const refresh=async(user)=>post(user,{action:'refresh_schedule'});
 const deadline=new Date(Date.now()+30*86400000).toISOString().slice(0,10),start=new Date().toISOString().slice(0,10);
 const draft={title:'مطالعه',icon:'📚',color:'#ACC8B0',unit:'minute',target:900,start_date:start,deadline,period:'monthly',session_minutes:60,priority:'high',mode:'suggested',weekdays:[0,1,2,3,4,5,6],preferred_start:'09:00',preferred_end:'21:00',excluded_dates:[],excluded_ranges:[],daily_limit:180,break_minutes:15,reminders:false,shared:false};
 const createRequest={action:'save',...draft,account:'a',requestId:crypto.randomUUID()};
 assert.equal((await post('b',createRequest)).status,409);
 const created=await post('a',createRequest);
 assert.equal((await post('a',createRequest)).id,created.id);assert.equal(created.status,200);
 assert.equal((await get('b')).goals.length,0,'personal goal stays private');
 assert.equal((await post('b',{action:'progress',goal_id:created.id,amount:60,entry_id:'x'})).status,404);
 const first=await get('a');assert.equal(first.goals.length,1);assert.ok(first.suggestions.length>0);
 const suggestion=first.suggestions[0];await post('a',{action:'reject',...suggestion});assert.ok(!(await get('a')).suggestions.some(s=>s.date===suggestion.date&&s.start===suggestion.start));
 assert.equal((await post('a',{action:'progress',goal_id:created.id,amount:60,entry_id:'once'})).duplicate,false);
 assert.equal((await post('a',{action:'progress',goal_id:created.id,amount:60,entry_id:'once'})).duplicate,true);
 assert.equal((await post('a',{action:'progress',goal_id:created.id,amount:90,entry_id:'once'})).status,409);
 assert.equal((await get('a')).goals[0].completed,60);
 const accepted=(await get('a')).suggestions[0];const session=await post('a',{action:'session',...accepted,source:'suggested'});assert.equal(session.status,200);
 assert.equal((await post('a',{action:'session',...accepted,source:'suggested'})).status,409);
 const scheduled=(await get('a')).sessions[0];assert.equal((await post('a',{action:'session_status',goal_id:created.id,session_id:session.id,revision:scheduled.revision,status:'completed'})).status,200);
 assert.equal((await post('a',{action:'session_status',goal_id:created.id,session_id:session.id,revision:scheduled.revision,status:'completed'})).status,409);
 // Near the end of the available window, a valid suggestion can be shorter than the preferred session.
 const minutesOf=time=>Number(time.slice(0,2))*60+Number(time.slice(3,5));
 const completedSessionMinutes=minutesOf(accepted.end)-minutesOf(accepted.start);
 assert.ok(completedSessionMinutes>0);
 assert.equal((await get('a')).goals[0].completed,60+completedSessionMinutes);
 assert.equal((await post('a',{action:'status',goal_id:created.id,status:'archived',revision:(await get('a')).goals[0].revision})).status,200);
 assert.equal((await post('a',{action:'delete',goal_id:created.id,revision:(await get('a')).goals[0].revision})).status,200);
 assert.equal((await get('a')).goals.length,0);
 const reminderGoal=await post('a',{action:'save',...draft,reminders:true});sql.prepare("INSERT INTO mu_telegram(user_id,chat_id) VALUES('a','123')").run();sql.prepare("INSERT INTO mu_telegram(user_id,chat_id) VALUES('b','456')").run();const reminderSession='11111111-1111-4111-8111-111111111111';sql.prepare("INSERT INTO mu_goal_sessions(id,goal_id,date,start,end,status,source,created_by,created_at) VALUES(?,?,'2026-12-04','17:30','18:30','scheduled','manual','a',0)").run(reminderSession,reminderGoal.id);
 const sent=[];const at=Date.parse('2026-12-04T13:45:00Z');assert.equal(await runGoalReminders(env,async(chat,text)=>sent.push({chat,text}),at),1);assert.equal(await runGoalReminders(env,async(chat,text)=>sent.push({chat,text}),at),0);assert.equal(sent.length,1);assert.match(sent[0].text,/مطالعه/);
 const callback=chat=>({callback_query:{id:'cb'+chat,data:`g:${reminderSession}:done`,from:{id:Number(chat)},message:{chat:{id:Number(chat),type:'private'}}}}),responses=[];const send=async(method,body)=>{responses.push({method,body});return true};
 assert.equal(await telegramAssistantUpdate(env,callback('456'),send),true);assert.equal(sql.prepare('SELECT status FROM mu_goal_sessions WHERE id=?').get(reminderSession).status,'scheduled','other user callback cannot complete personal session');
 assert.equal(await telegramAssistantUpdate(env,callback('123'),send),true);assert.equal(await telegramAssistantUpdate(env,callback('123'),send),true);assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM mu_goal_progress WHERE session_id=?').get(reminderSession).n,1,'Telegram replay cannot duplicate progress');
 sql.prepare("INSERT INTO mu_goal_sessions(id,goal_id,date,start,end,status,source,created_by,created_at) VALUES('missed-session',?,'2026-12-04','15:00','16:00','scheduled','manual','a',0)").run(reminderGoal.id);
 sql.prepare("INSERT INTO mu_goal_progress(id,goal_id,user_id,amount,occurred_at,created_at) VALUES('milestone',?,'a',225,?,?)").run(reminderGoal.id,at,at);
 const notices=[];await runGoalReminders(env,async(chat,text)=>notices.push(text),at);await runGoalReminders(env,async(chat,text)=>notices.push(text),at);assert.equal(notices.filter(text=>text.includes('انجام نشد')).length,1,'missed notice is at-most-once');assert.equal(notices.filter(text=>text.includes('۲۵٪')||text.includes('25٪')).length,1,'milestone is at-most-once');
 const measurable=await post('a',{action:'save',...draft,title:'خواندن',unit:'صفحه',target:10,session_minutes:30,mode:'automatic'});assert.equal(measurable.status,200);
 assert.equal((await get('a')).sessions.filter(s=>s.goal_id===measurable.id).length,0,'GET does not write automatic sessions');
 const noOrigin=await goalsRequest(new Request('https://test.example/api/goals',{method:'POST',headers:{Cookie:cookies.a},body:JSON.stringify({action:'refresh_schedule'})}),env);
 assert.equal(noOrigin.status,403);
 const auto=(await refresh('a')).sessions.filter(s=>s.goal_id===measurable.id);assert.ok(auto.length>0,'owner refresh creates opted-in automatic sessions');assert.equal((await refresh('a')).sessions.filter(s=>s.goal_id===measurable.id).length,auto.length,'automatic scheduling is idempotent');assert.equal((await get('a')).goals.find(g=>g.id===measurable.id).scheduled,auto.length,'measurable scheduled amount counts sessions');
 const targetSession=auto.find(s=>s.date>start)||auto[0];sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES('blocking-event','a','a','events',?,0)").run(JSON.stringify({title:'رویداد تازه',date:targetSession.date,start:targetSession.start,end:targetSession.end,repeat_rule:'none',invitation_status:'none',shared:0}));assert.equal((await get('a')).sessions.find(s=>s.id===targetSession.id).status,'scheduled');assert.equal((await refresh('a')).sessions.find(s=>s.id===targetSession.id).status,'cancelled','owner refresh moves the conflicting automatic session');
 sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES('pair','couple')").run();for(const id of ['a','b'])sql.prepare("INSERT INTO mu_members VALUES(?,'pair','couple')").run(id);
 const shared=await post('a',{action:'save',...draft,shared:true});assert.equal(shared.status,200);assert.equal((await get('b')).goals.length,1);assert.equal((await get('c')).goals.length,0);
 const privatePartner=await post('b',{action:'save',...draft,title:'خصوصی'});const busyDay=new Date(Date.now()+86400000).toISOString().slice(0,10);assert.equal((await post('b',{action:'session',goal_id:privatePartner.id,date:busyDay,start:'10:00',end:'11:00'})).status,200);const sharedView=await get('a');assert.ok(!sharedView.goals.some(g=>g.id===privatePartner.id),'partner personal goal details remain private');assert.ok(!sharedView.suggestions.filter(s=>s.goal_id===shared.id&&s.date===busyDay).some(s=>s.start<'11:00'&&s.end>'10:00'),'shared suggestions respect partner private busy time');
 const partnerCalendar=await (await dataRequest(new Request('https://test.example/api/calendar',{headers:{Cookie:cookies.a}}),env)).json();const privateBusy=partnerCalendar.goal_sessions.find(s=>s.owner_id==='b'&&s.date===busyDay&&s.start==='10:00');assert.ok(privateBusy,'partner busy interval remains visible');assert.equal(privateBusy.title,'زمان مشغول');assert.equal(privateBusy.goal_id,undefined);assert.equal(privateBusy.source,undefined);assert.equal(privateBusy.revision,undefined);
 assert.notEqual(privateBusy.id,sql.prepare('SELECT id FROM mu_goal_sessions WHERE goal_id=?').get(privatePartner.id).id);
 const overlapping={title:'Synthetic shared event',date:busyDay,start:'10:00',end:'11:00',notes:'',category:'personal',visibility:'details',shared:true};
 const saveOverlap=extra=>dataRequest(new Request('https://test.example/api/calendar',{
  method:'POST',headers:{Origin:'https://test.example',Cookie:cookies.a},
  body:JSON.stringify({action:'save',event:overlapping,...extra}),
 }),env);
 const overlap=await saveOverlap({});
 assert.equal(overlap.status,409);
 const hidden=(await overlap.json()).goal_conflicts.find(c=>c.title==='زمان مشغول پارتنر');
 assert.deepEqual(Object.keys(hidden).sort(),['can_reschedule','date','end','start','title']);
 assert.equal(hidden.can_reschedule,false);
 assert.equal((await saveOverlap({allow_goal_conflict:true,reschedule_goal_sessions:true})).status,200);
 assert.equal(sql.prepare('SELECT status FROM mu_goal_sessions WHERE goal_id=?').get(privatePartner.id).status,'scheduled');
 const sharedSession=await post('a',{action:'session',goal_id:shared.id,date:busyDay,start:'06:00',end:'07:00'});assert.equal(sharedSession.status,200);
 sql.exec("INSERT INTO mu_spaces(id,kind,active) VALUES('archived-pair','couple',0)");
 sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES('old-partner-event','archived-pair','b','events',?,0)").run(JSON.stringify({
  title:'Archived synthetic event',date:busyDay,start:'06:00',end:'07:00',visibility:'details',shared:1,invitation_status:'accepted',
 }));
 assert.ok(!(await get('a')).conflicts.some(c=>c.session_id===sharedSession.id),'an archived partnership cannot contribute details to a current goal');
 const sharedAuto=await post('a',{action:'save',...draft,shared:true,mode:'automatic'});assert.equal(sharedAuto.status,200);
 assert.ok(!(await refresh('b')).sessions.some(s=>s.goal_id===sharedAuto.id),'a partner cannot run the owner’s automatic scheduler');
 sql.prepare("DELETE FROM mu_members WHERE space_id='pair'").run();sql.prepare("UPDATE mu_spaces SET active=0 WHERE id='pair'").run();assert.ok(!(await get('b')).goals.some(g=>g.id===shared.id),'disconnect revokes shared access');
 const plan=planGoals([{id:'x',deadline:start,target:300,completed:0,scheduled:0,session_minutes:60,priority:'high',weekdays:'[0,1,2,3,4,5,6]',preferred_start:'09:00',preferred_end:'10:00',excluded_dates:'[]',daily_limit:60,break_minutes:15,unit:'minute',mode:'suggested',status:'active'}],[],[],[],[{start:'09:00',end:'10:00'}],new Date(start+'T00:00:00Z'));assert.ok(plan.impossible.includes('x'));
 const plans=['urgent','other'].map(id=>({id,start_date:'2026-12-05',deadline:'2026-12-06',target:120,completed:0,scheduled:0,session_minutes:60,priority:id==='urgent'?'high':'low',weekdays:'[0,1,2,3,4,5,6]',preferred_start:'09:00',preferred_end:'13:00',excluded_dates:'[]',daily_limit:120,break_minutes:15,unit:'minute',mode:'suggested',status:'active'}));
 const recurring={id:'calendar',owner_id:'a',title:'busy',date:'2026-12-05',start:'09:00',end:'10:00',category:'personal',notes:'',visibility:'busy',shared:0,revision:1,repeat_rule:'daily',repeat_until:'2026-12-06'};
 const competition=planGoals(plans,[],[recurring],[],[{start:'09:00',end:'13:00'}],new Date('2026-12-05T03:00:00Z'));
 assert.ok(competition.suggestions.every(s=>s.start>='10:00'),'recurring calendar event blocks the slot');
 const excludedPlan=planGoals([{...plans[0],excluded_ranges:'[{"start":"09:00","end":"12:00"}]'}],[],[],[],[{start:'09:00',end:'13:00'}],new Date('2026-12-05T03:00:00Z'));assert.ok(excludedPlan.suggestions.every(s=>s.start>='12:00'),'excluded time range blocks suggestions');
 const breakPlan=planGoals([{...plans[0],id:'p25',session_minutes:25,break_minutes:10,daily_limit:60,target:100,preferred_start:'09:00',preferred_end:'13:00'}],[],[],[],[{start:'09:00',end:'13:00'}],new Date('2026-12-05T03:00:00Z'));
 assert.deepEqual(breakPlan.suggestions.slice(0,2).map(s=>[s.start,s.end]),[['09:00','09:25'],['09:35','10:00']],'multi-session scheduler honors custom duration and break interval');
 for(let i=0;i<competition.suggestions.length;i++)for(let j=i+1;j<competition.suggestions.length;j++){const a=competition.suggestions[i],b=competition.suggestions[j];if(a.date===b.date)assert.ok(a.end<=b.start||b.end<=a.start,'competing goals cannot overlap')}
 // Bidirectional calendar <-> goal session integration & conflict protection
 const calReq=(user,body)=>new Request('https://test.example/api/calendar',{method:body?'POST':'GET',headers:{Cookie:cookies[user],Origin:'https://test.example','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 const calGoal=await post('a',{action:'save',...draft,title:'یکپارچه',mode:'suggested'});assert.equal(calGoal.status,200);
 const futureDay=new Date(Date.now()+2*86400000).toISOString().slice(0,10);
 const booked=await post('a',{action:'session',goal_id:calGoal.id,date:futureDay,start:'14:00',end:'15:00',source:'suggested'});assert.equal(booked.status,200);
 const calData=await (await dataRequest(calReq('a'),env)).json();
 assert.ok(calData.goal_sessions.some(s=>s.id===booked.id&&s.start==='14:00'),'GET /api/calendar exposes scheduled goal sessions');
 const overlapPayload={action:'save',event:{title:'تداخل',date:futureDay,start:'14:30',end:'15:30',notes:'',category:'personal',color:'#baa6da',visibility:'details',shared:false,repeat_rule:'none',repeat_until:'',reminder_minutes:15}};
 const blocked=await dataRequest(calReq('a',overlapPayload),env);assert.equal(blocked.status,409,'calendar save blocks double-booking over a goal session by default');
 const blockedBody=await blocked.json();assert.equal(blockedBody.goal_conflicts.length,1);
 const allowed=await dataRequest(calReq('a',{...overlapPayload,allow_goal_conflict:true}),env);assert.equal(allowed.status,200,'explicit allow_goal_conflict saves event');
 const afterConflict=await get('a');assert.ok(afterConflict.conflicts.some(c=>c.session_id===booked.id&&c.event_title==='تداخل'),'GET /api/goals reports conflict on manual/suggested session');
 const conflictingSession=afterConflict.sessions.find(s=>s.id===booked.id);
 const moved=await post('a',{action:'reschedule',goal_id:calGoal.id,session_id:booked.id,revision:conflictingSession.revision,date:futureDay,start:'16:00',end:'17:00'});assert.equal(moved.status,200,'reschedule moves conflicting session to free slot');
 const staleMove=await post('a',{action:'reschedule',goal_id:calGoal.id,session_id:booked.id,revision:conflictingSession.revision,date:futureDay,start:'17:30',end:'18:00'});
 assert.equal(staleMove.status,409);
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM mu_goal_sessions WHERE goal_id=? AND date=? AND start='17:30'").get(calGoal.id,futureDay).n,0);
 assert.ok(!(await get('a')).conflicts.some(c=>c.session_id===moved.id),'rescheduled session has no conflict');
 const staleEventId=(await allowed.json()).id;
 const staleRelease=await dataRequest(calReq('a',{action:'save',event:{...overlapPayload.event,id:staleEventId,revision:0,start:'16:15',end:'16:45'},allow_goal_conflict:true,reschedule_goal_sessions:true}),env);
 assert.equal(staleRelease.status,409);
 assert.equal(sql.prepare('SELECT status FROM mu_goal_sessions WHERE id=?').get(moved.id).status,'scheduled','a failed event write cannot release a goal session');
 const autoRelease=await dataRequest(calReq('a',{action:'save',event:{...overlapPayload.event,title:'آزادسازی',start:'16:15',end:'17:15'},allow_goal_conflict:true,reschedule_goal_sessions:true}),env);assert.equal(autoRelease.status,200);
 assert.equal((await get('a')).sessions.find(s=>s.id===moved.id).status,'cancelled','reschedule_goal_sessions releases conflicting session');
}finally{sql.close();rmSync(dir,{recursive:true,force:true})}
