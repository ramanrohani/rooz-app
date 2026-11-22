import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import ts from 'typescript';

const temp=mkdtempSync(tmpdir()+'/rooz-cycle-');
try{
 for(const name of ['calendar','features','multiuser-auth','multiuser-data','period-cycle','cycle-sharing','multiuser-cycle']){
  const source=readFileSync('lib/'+name+'.ts','utf8').replace(/from '(\.\/[\w-]+)'/g,"from '$1.mjs'");
  writeFileSync(temp+'/'+name+'.mjs',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
 }
 const {cycleMarks,validCycleDate,countdown}=await import(temp+'/period-cycle.mjs');
 const {parts,parse,tehranDateKey}=await import(temp+'/calendar.mjs');
 assert.equal(tehranDateKey(new Date('2025-03-20T20:29:59Z')),'2025-03-20');
 assert.equal(tehranDateKey(new Date('2025-03-20T20:30:00Z')),'2025-03-21');
 assert.equal(validCycleDate('2026-02-29'),false);
 const settings={enabled:true,show_dots:true,cycle_length:28,period_length:5};
 const log={id:'one',start_date:'2026-04-01',end_date:'2026-04-05',flow:'medium',symptoms:['درد'],mood:'خوب'};
 let result=cycleMarks([log],settings,'2026-04-01','2026-05-31');
 assert.deepEqual(result.marks['2026-04-01'],['period']);
 assert.deepEqual(result.marks['2026-04-29'],['predicted-period']);
 assert.equal(result.marks['2026-04-15'],undefined);
 assert.equal(parts(parse('2025-03-20')).day,30);assert.equal(parts(parse('2025-03-21')).day,1);
 assert.deepEqual(result.marks['2026-04-22'],['pms']);
 assert.deepEqual(cycleMarks([log],{...settings,enabled:false},'2026-04-01','2026-05-31').marks,{});
 assert.deepEqual(cycleMarks([log],{...settings,show_dots:false},'2026-04-01','2026-05-31').marks,{});
 assert.equal(typeof parts(parse('2026-04-15'),'persian').day,'number'); // marks use the same Gregorian date key in both calendar modes.
 const second={...log,id:'two',start_date:'2026-05-01',end_date:'2026-05-04'};
 result=cycleMarks([log,second],settings,'2026-05-01','2026-06-30');
 assert.deepEqual(result.marks['2026-05-01'],['period']);
 assert.deepEqual(result.marks['2026-05-31'],['predicted-period']);
 assert.equal(countdown([log],settings,'2026-04-10',true),null);
 assert.equal(countdown([log],settings,'2026-04-28',false),'2026-04-29');
 const irregular=cycleMarks([log,second,{...log,id:'three',start_date:'2026-06-13',end_date:'2026-06-16'}],settings,'2026-06-13','2026-08-31');
 assert.equal(irregular.uncertain,true);

 const sql=new DatabaseSync(':memory:');
 for(const migration of ['0001_multiuser.sql','0002_signup_wizard.sql','0003_telegram_drafts.sql','0004_period_cycles.sql','0005_private_cycle_journal.sql'])sql.exec(readFileSync('staging-migrations/'+migration,'utf8'));
 const db={prepare(query){let args=[];return {bind(...values){args=values;return this},async first(){return sql.prepare(query).get(...args)||null},async all(){return {results:sql.prepare(query).all(...args)}},async run(){const r=sql.prepare(query).run(...args);return {meta:{changes:Number(r.changes)}}}}},async batch(statements){sql.exec('BEGIN IMMEDIATE');try{const results=[];for(const s of statements)results.push(await s.run());sql.exec('COMMIT');return results}catch(e){sql.exec('ROLLBACK');throw e}}};
 const {digest,sessionCookie}=await import(temp+'/multiuser-auth.mjs');
 const {cycleRequest}=await import(temp+'/multiuser-cycle.mjs');
 const {dataRequest}=await import(temp+'/multiuser-data.mjs');
 const env={DB:db,AUTH_MODE:'multiuser',APP_ENV:'staging',APP_ORIGIN:'https://therealraman.shop'};
 const cookies=[];
 for(const [i,name] of ['Owner','Partner'].entries()){
  const id='user-'+i,solo='solo-'+i,token=(i+1).toString(16).repeat(64);cookies.push(sessionCookie+'='+token);
  sql.prepare("INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,'test',1)").run(id,id+'@example.test',name);
  sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(solo);
  sql.prepare("INSERT INTO mu_members(user_id,space_id,kind) VALUES(?,?,'solo')").run(id,solo);
  sql.prepare('INSERT INTO mu_sessions(hash,user_id,expires) VALUES(?,?,?)').run(await digest(token),id,Date.now()+600000);
 }
 sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES('couple','couple')").run();
 for(const id of ['user-0','user-1'])sql.prepare("INSERT INTO mu_members(user_id,space_id,kind) VALUES(?,'couple','couple')").run(id);
 const request=(cookie,body,method='POST',origin='https://therealraman.shop')=>new Request('https://therealraman.shop/api/cycle',{method,headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 const post=(cookie,body,origin)=>cycleRequest(request(cookie,body,'POST',origin),env);
 const get=async cookie=>(await cycleRequest(request(cookie,null,'GET'),env)).json();
 assert.equal((await cycleRequest(request('',null,'GET'),env)).status,401);
 assert.equal((await post(cookies[0],{action:'settings',...settings},'https://evil.test')).status,403);
 assert.equal((await post(cookies[0],{action:'settings',...settings})).status,403);
 for(const cookie of cookies)assert.equal((await post(cookie,{action:'gender',gender:'female'})).status,200);
 assert.equal((await post(cookies[0],{action:'settings',...settings})).status,200);
 assert.equal((await post(cookies[0],{action:'save',...log,id:undefined,start_date:'2026-03-01',end_date:''})).status,200);
 const open=(await get(cookies[0])).logs[0];
 assert.equal((await post(cookies[0],{action:'finish',id:open.id,end_date:'2026-02-28'})).status,409);
 assert.equal((await post(cookies[0],{action:'finish',id:open.id,end_date:'2026-03-04'})).status,200);
 assert.equal((await post(cookies[0],{action:'save',...log,id:undefined})).status,200);
 const saved=(await get(cookies[0])).logs[0];
 assert.equal((await get(cookies[1])).logs.length,0);
 assert.equal((await post(cookies[1],{action:'delete',id:saved.id})).status,404);
 assert.equal((await post(cookies[1],{action:'save',...log,id:saved.id})).status,404);
 assert.equal((await post(cookies[0],{action:'save',...log,start_date:'2026-02-30',id:saved.id})).status,400);
 assert.equal((await post(cookies[0],{action:'save',...log,start_date:'2026-04-02',id:saved.id})).status,200);
 const summary=async()=> (await cycleRequest(new Request(env.APP_ORIGIN+'/api/cycle?view=partner',{headers:{Cookie:cookies[1]}}),env)).json();
 assert.equal(await summary(),null);
 assert.equal((await post(cookies[0],{action:'share',enabled:true})).status,200);
 assert.equal((await get(cookies[0])).sharing,true);
 assert.deepEqual(Object.keys(await summary()).sort(),['activeDay','marks','ovulation','period']);
 await post(cookies[0],{action:'share',enabled:false});assert.equal(await summary(),null);
 await post(cookies[0],{action:'share',enabled:true});
 sql.prepare("UPDATE mu_spaces SET active=0 WHERE id='couple'").run();
 assert.equal(await summary(),null);
 sql.prepare("DELETE FROM mu_members WHERE space_id='couple'").run();
 sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES('new-couple','couple')").run();
 for(const id of ['user-0','user-1'])sql.prepare("INSERT INTO mu_members(user_id,space_id,kind) VALUES(?,'new-couple','couple')").run(id);
 assert.equal(await summary(),null,'sharing must be enabled again after reconnection');
 assert.equal((await post(cookies[0],{action:'share',enabled:true})).status,200);
 const disconnect=await dataRequest(new Request(env.APP_ORIGIN+'/api/calendar',{method:'POST',headers:{Cookie:cookies[1],Origin:env.APP_ORIGIN,'Content-Type':'application/json'},body:JSON.stringify({action:'disconnect',confirm:true})}),env);
 assert.equal(disconnect.status,200);
 assert.equal(await summary(),null);
 assert.equal(sql.prepare("SELECT count(*) AS n FROM mu_records WHERE kind='cycle_consent'").get().n,0);
 const calendar=await dataRequest(new Request('https://therealraman.shop/api/calendar',{headers:{Cookie:cookies[1]}}),env);
 assert.equal(JSON.stringify(await calendar.json()).includes('2026-04-02'),false);
 assert.equal((await post(cookies[0],{action:'erase',confirm:true})).status,200);
 assert.equal((await get(cookies[0])).logs.length,0);
 assert.equal((await get(cookies[0])).logs.length,0);
 console.log('PASS: cycle dates, projections, irregularity, disabled markers, owner-only CRUD, CSRF and erasure');
}finally{rmSync(temp,{recursive:true,force:true})}
