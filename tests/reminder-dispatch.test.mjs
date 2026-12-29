import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {database} from './helpers/d1.mjs';
const dir=mkdtempSync(tmpdir()+'/rooz-dispatch-'),originalFetch=globalThis.fetch,originalNow=Date.now;
try{
 await build({stdin:{contents:"export {runTelegram} from './lib/telegram';export {runTelegramReminders} from './lib/multiuser-telegram';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',outfile:dir+'/reminders.mjs'});
 const {runTelegram,runTelegramReminders}=await import(pathToFileURL(dir+'/reminders.mjs'));
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran'}).format(new Date());
 let checks=0;
 for(const kind of ['legacy-event','legacy-task','event','task','snooze','digest','anniversary'])for(const outcome of ['success','lost-response','crash','concurrent']){
  let now=Date.parse(day+'T08:01:00+03:30'),sent=0,crash=outcome==='crash';Date.now=()=>now;
  const {sql,db}=database({legacy:true,onWrite(query,params,result){if(crash&&result.changes&&(/INSERT OR IGNORE INTO (mu_deliveries|telegram_deliveries)/.test(query)||query.includes('SET editing=4'))){crash=false;throw Error('crash after durable claim')}}});
  try{
   sql.exec("CREATE TABLE events(id TEXT PRIMARY KEY,owner_id TEXT,title TEXT,date TEXT,start TEXT,end TEXT,reminder_minutes INTEGER,repeat_rule TEXT,visibility TEXT,shared INTEGER); INSERT INTO telegram_accounts VALUES('a','111'); INSERT INTO mu_users(id,email,name,password,verified) VALUES('a','a@example.test','Synthetic','unused',1); INSERT INTO mu_spaces(id,kind) VALUES('a','solo'); INSERT INTO mu_members VALUES('a','a','solo'); INSERT INTO mu_telegram(user_id,chat_id) VALUES('a','111')");
   const event={title:'synthetic event',date:day,start:'08:16',end:'09:00',reminder_minutes:15,repeat_rule:'none',visibility:'details',shared:0};
   if(kind==='legacy-event')sql.prepare('INSERT INTO events VALUES(?,?,?,?,?,?,?,?,?,?)').run('e','a',...Object.values(event));
   if(kind==='legacy-task')sql.prepare('INSERT INTO personal_tasks(id,owner_id,title,remind_at,reminder_count,interval_minutes) VALUES(?,?,?,?,1,15)').run('t','a','synthetic task',new Date(now).toISOString());
   if(kind==='event'||kind==='task')sql.prepare('INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES(?,?,?,?,?,0)').run('r','a','a',kind==='event'?'events':'personal_tasks',JSON.stringify(kind==='event'?event:{title:'synthetic task',done:0,reminder_count:1,interval_minutes:15,remind_at:new Date(now).toISOString()}));
   if(kind==='snooze'){
    sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES('source','a','a','events',?,0)").run(JSON.stringify({...event,reminder_minutes:0}));
    sql.prepare('INSERT INTO mu_telegram_drafts(id,user_id,chat_id,body,expires,editing) VALUES(?,?,?,?,?,3)').run('s','a','111',JSON.stringify({text:'synthetic snooze',due:now,source_record_id:'source'}),now+86400000);
   }
   if(kind==='digest')sql.exec("INSERT INTO mu_limits VALUES('telegram-digest:a',1,0)");
   if(kind==='anniversary'){
    sql.exec("INSERT INTO mu_spaces(id,kind) VALUES('pair','couple'); INSERT INTO mu_members VALUES('a','pair','couple')");
    sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES('m','pair','a','milestones',?,0)").run(JSON.stringify({title:'synthetic anniversary',date:day,calendar:'gregory',annual:false}));
   }
   let started,release;const waiting=new Promise(r=>started=r),gate=new Promise(r=>release=r);
   globalThis.fetch=async(url,init)=>{
    if(url.endsWith('/getUpdates'))return Response.json({ok:true,result:[]});
    assert.ok(url.endsWith('/sendMessage'));assert.equal(init.redirect,kind.startsWith('legacy')?'error':'manual');sent++;
    if(outcome==='concurrent'){started();await gate}
    if(outcome==='lost-response')throw Error('accepted but response lost');
    return Response.json({ok:true,result:{}});
   };
   const env={DB:db,APP_ENV:'staging',TELEGRAM_BOT_TOKEN:'synthetic'};
   const run=()=>kind.startsWith('legacy')?runTelegram(env,now):runTelegramReminders(env);
   if(outcome==='concurrent'){
    const first=run();await Promise.race([waiting,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('transport did not start: '+kind)),5000);timer.unref()})]);now+=181000;
    await run();release();await first;
   }else await run().catch(error=>{assert.ok(['lost-response','crash'].includes(outcome),error.message)});
   await run();assert.equal(sent,outcome==='crash'?0:1,kind+' '+outcome);checks++;
  }finally{sql.close()}
 }
 console.log('PASS: '+checks+' dispatch cases across legacy events/tasks, multiuser events/tasks, snooze, digest and anniversary; lost responses, post-claim crashes and expired overlapping leases');
}finally{Date.now=originalNow;globalThis.fetch=originalFetch;rmSync(dir,{recursive:true,force:true})}
