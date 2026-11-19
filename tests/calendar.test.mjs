import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
const temp=mkdtempSync(tmpdir()+'/rooz-test-'),dbfile=temp+'/test.sqlite';
function sql(query,params=[],script=false){let r=spawnSync('python',['-c',`import sqlite3,json,sys
x=json.load(sys.stdin); db=sqlite3.connect(x['file']); db.row_factory=sqlite3.Row; db.execute('PRAGMA foreign_keys=ON')
if x['script']: db.executescript(x['query']); rows=[]; changes=0
else:
 c=db.execute(x['query'],x['params']); rows=[dict(r) for r in c.fetchall()]; changes=max(0,c.rowcount)
db.commit(); print(json.dumps({'results':rows,'meta':{'changes':changes}}))`,],{input:JSON.stringify({file:dbfile,query,params,script}),encoding:'utf8'});if(r.status)throw Error(r.stderr);return JSON.parse(r.stdout)}
function transpile(s){return ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText}
const db={prepare(query){let params=[];return {bind(...p){params=p;return this},async first(){return sql(query,params).results[0]||null},async all(){return sql(query,params)},async run(){return sql(query,params)}}}};
globalThis.__roozTest={env:{DB:db},user:null};
let src=readFileSync('app/api/calendar/route.ts','utf8').replace("import { env } from 'cloudflare:workers';",'const env=globalThis.__roozTest.env;').replace("import { getChatGPTUser } from '../../chatgpt-auth';",'const getChatGPTUser=async()=>globalThis.__roozTest.user;');
const api=await import('data:text/javascript;base64,'+Buffer.from(transpile(src)).toString('base64'));
const c=await import('data:text/javascript;base64,'+Buffer.from(transpile(readFileSync('lib/calendar.ts','utf8'))).toString('base64'));
const post=body=>api.POST(new Request('https://test.local/api/calendar',{method:'POST',headers:{origin:'https://test.local','content-type':'application/json'},body:JSON.stringify(body)}));
try{
 sql(readFileSync('drizzle/0000_wandering_joshua_kane.sql','utf8'),[],true);
 sql(readFileSync('drizzle/0001_open_hobgoblin.sql','utf8'),[],true);
 sql(readFileSync('deployment/telegram.sql','utf8'),[],true);
 assert.equal((await api.GET()).status,401);
 globalThis.__roozTest.user={userId:'owner-test',email:'ramanspo2i@gmail.com'};
 let d=await (await api.GET()).json();assert.equal(d.members.length,1);assert.equal(d.members[0].slot,1);

 assert.equal((await post({action:'personal_save',title:'فقط من',date:'2099-01-01',time:'09:00',reminder_count:3,interval_minutes:30})).status,200);
 const personal=(await (await api.GET()).json()).personal_tasks[0];
 globalThis.__roozTest.user={userId:'partner-test',email:'partner@example.test'};
 assert.equal((await (await api.GET()).json()).personal_tasks.length,0);
 assert.equal((await post({action:'personal_delete',id:personal.id,revision:1})).status,409);
 globalThis.__roozTest.user={userId:'owner-test',email:'ramanspo2i@gmail.com'};
 assert.equal((await post({action:'personal_toggle',id:personal.id,revision:1,done:true})).status,200);
 assert.equal((await (await api.GET()).json()).personal_tasks[0].done,1);
 const event={id:'test-event',title:'Private title',notes:'Private note',date:'2099-11-18',start:'10:00',end:'11:00',category:'work',color:'#123456',visibility:'busy',shared:false};
 assert.equal((await post({action:'save',event})).status,200);
 assert.equal((await (await api.GET()).json()).events[0].color,'#123456');
 assert.equal((await post({action:'save',event:{...event,color:'invalid'}})).status,400);
 globalThis.__roozTest.user={userId:'partner-test',email:'partner@example.test'};
 d=await (await api.GET()).json();assert.equal(d.members.length,2);assert.equal(d.events[0].title,'زمان مشغول');assert.equal(d.events[0].notes,'');
 assert.equal((await post({action:'save',event:{...event,revision:1,title:'overwrite'}})).status,403);
 assert.equal((await post({action:'delete',id:event.id,revision:1})).status,403);
 globalThis.__roozTest.user={userId:'third-test',email:'third@example.test'};assert.equal((await api.GET()).status,403);
 globalThis.__roozTest.user={userId:'owner-test',email:'ramanspo2i@gmail.com'};
 assert.equal((await post({action:'save',event:{...event,revision:1,visibility:'details',shared:true}})).status,200);
 assert.equal((await post({action:'save',event:{...event,revision:1}})).status,409);
 assert.equal((await post({action:'save',event:{...event,id:'invalid',end:'09:00'}})).status,400);
 assert.equal((await post({action:'save',event:{...event,id:'invalid',date:'2099-02-31'}})).status,400);
 assert.equal((await post({action:'profile',name:'Owner',available_start:'22:00',available_end:'09:00'})).status,400);
 globalThis.__roozTest.user={userId:'partner-test',email:'partner@example.test'};d=await (await api.GET()).json();assert.equal(d.events[0].title,'Private title');assert.equal(d.events[0].shared,1);
 const ms=[{available_start:'09:00',available_end:'20:00'},{available_start:'10:00',available_end:'18:00'}];
 assert.deepEqual(c.freeSlots(ms,[{date:'2099-11-18',start:'10:00',end:'11:00'},{date:'2099-11-18',start:'10:30',end:'12:00'},{date:'2099-11-18',start:'14:00',end:'15:00'}],'2099-11-18',60),[[360,600],[720,840],[900,1440]]);
 assert.deepEqual(c.freeSlots(ms.slice(0,1),[],'2099-11-18'),[]);
 assert.deepEqual(c.freeSlots(ms,[{date:'2099-11-18',start:'09:00',end:'19:00'}],'2099-11-18'),[[360,540],[1140,1440]]);
 assert.equal(c.key(c.startMonth(c.parse('2026-11-18'),'persian')),'2026-10-23');
 assert.equal(c.key(c.startMonth(c.parse('2026-11-18'),'gregory')),'2026-11-01');

 // Invitation ownership, alternate proposal and acceptance.
 d=await (await api.GET()).json();let rev=d.events[0].revision;
 assert.equal((await post({action:'respond',id:event.id,revision:rev,response:'propose',date:'2099-11-19',start:'15:00',end:'16:00'})).status,200);
 assert.equal((await post({action:'respond',id:event.id,revision:rev+1,response:'accept'})).status,403);
 globalThis.__roozTest.user={userId:'owner-test',email:'ramanspo2i@gmail.com'};
 assert.equal((await post({action:'respond',id:event.id,revision:rev+1,response:'accept'})).status,200);
 d=await (await api.GET()).json();assert.equal(d.events[0].date,'2099-11-19');assert.equal(d.events[0].invitation_status,'accepted');
 assert.equal((await post({action:'comment_add',event_id:event.id,body:'See you there'})).status,200);
 globalThis.__roozTest.user={userId:'partner-test',email:'partner@example.test'};
 d=await (await api.GET()).json();assert.equal(d.comments[0].body,'See you there');
 assert.equal((await post({action:'comment_delete',id:d.comments[0].id})).status,403);
 globalThis.__roozTest.user={userId:'owner-test',email:'ramanspo2i@gmail.com'};
 assert.equal((await post({action:'task_save',title:'Pack a bag',assignee:'partner-test',due:'2099-11-19'})).status,200);
 d=await (await api.GET()).json();let task=d.tasks[0];
 globalThis.__roozTest.user={userId:'partner-test',email:'partner@example.test'};
 assert.equal((await post({action:'task_toggle',id:task.id,revision:1,done:true})).status,200);
 assert.equal((await post({action:'task_toggle',id:task.id,revision:1,done:false})).status,409);
 assert.equal((await post({action:'task_delete',id:task.id,revision:2})).status,403);
 assert.equal((await post({action:'free_now',minutes:60})).status,200);
 d=await (await api.GET()).json();assert.ok(Date.parse(d.members.find(m=>m.id==='partner-test').free_until)>Date.now());
 assert.equal((await post({action:'milestone_save',title:'Anniversary',date:'2026-11-18',calendar:'persian',annual:true})).status,200);
 const moduleSource=transpile(readFileSync('lib/features.ts','utf8')).replace(/from ['"]\.\/calendar['"]/, 'from '+JSON.stringify('data:text/javascript;base64,'+Buffer.from(transpile(readFileSync('lib/calendar.ts','utf8'))).toString('base64')));
 const f=await import('data:text/javascript;base64,'+Buffer.from(moduleSource).toString('base64'));
 const exceptFriday=f.expandEvents([{...event,date:'2026-11-20',repeat_rule:'daily_except_friday',repeat_until:'2026-11-27'}],'2026-11-20','2026-11-27');
 assert.deepEqual(exceptFriday.map(e=>e.date),['2026-11-21','2026-11-22','2026-11-23','2026-11-24','2026-11-25','2026-11-26']);
 const recurring={...event,owner_id:'owner-test',shared:0,revision:1,repeat_rule:'weekly',repeat_until:'2099-12-10'};
 assert.equal(f.expandEvents([recurring],'2099-11-18','2099-12-10').length,4);
 assert.equal(f.expandEvents([{...recurring,date:'2099-01-31',repeat_rule:'monthly',repeat_until:'2099-04-30'}],'2099-01-01','2099-04-30').length,2);
 assert.equal(f.quickParse('پنجشنبه ساعت ۷ تا ۹ شام با هم',c.parse('2026-11-18')).draft.start,'19:00');
 assert.equal(f.quickParse('سه شنبه ساعت ۱۸ تا ۲۰ پیاده روی',c.parse('2026-11-18')).draft.date,'2026-11-24');
 assert.ok(f.quickParse('فردا ساعت ۲۵ تا ۲۶ خرید').error);
 assert.equal(f.quickParse('۱۴۰۵/۰۸/۲۷ ساعت ۱۰ تا ۱۱ کلاس').draft.date,'2026-11-18');
 assert.equal(f.parsePlanner('هفته آینده دو ساعت عصر').duration,120);
 assert.equal(f.nextMilestone({date:'2025-11-18',calendar:'gregory',annual:1},c.parse('2026-11-18')).days,0);
 assert.equal(f.conflictsFor({...event,start:'10:30',end:'11:30',id:'new'},[{...event,owner_id:'owner-test'}],'owner-test').length,1);
 console.log('PASS: invitations, counter-proposals, comments privacy/ownership, task assignment/conflicts, free-now status, milestones, recurrence, Persian quick entry, and previous checks.');
 console.log('PASS: authentication, two-member limit, event ownership, private detail masking, cross-user sync reads, stale update conflict, date/time validation, free-slot overlap merging, both calendar systems.');
}finally{rmSync(temp,{recursive:true,force:true});delete globalThis.__roozTest}
