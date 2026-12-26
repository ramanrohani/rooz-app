import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {database} from './helpers/d1.mjs';
const dir=mkdtempSync(tmpdir()+'/rooz-consent-');
const {sql,db}=database();
try{
 await build({stdin:{contents:"export * from './lib/multiuser-cycle';export * from './lib/multiuser-data';export * from './lib/multiuser-auth';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',outfile:dir+'/api.mjs'});
 const {cycleRequest,dataRequest,digest,sessionCookie}=await import(pathToFileURL(dir+'/api.mjs'));
 const cookies={};
 for(const [id,token] of [['a','a'.repeat(64)],['b','b'.repeat(64)]]){
  sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run(id,id+'@example.test',id,'unused');
  sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(id);
  sql.prepare("INSERT INTO mu_members VALUES(?,?,'solo')").run(id,id);
  sql.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').run(await digest(token),id,Date.now()+60000);
  cookies[id]=sessionCookie+'='+token;
 }
 sql.exec("INSERT INTO mu_private_preferences(user_id,gender) VALUES('a','female'),('b','male'); INSERT INTO mu_cycle_settings VALUES('a',1,1,28,5); INSERT INTO mu_period_cycles(id,user_id,start_date,end_date,start_only,note,created_at) VALUES('observed','a','2026-11-20','',1,'private note',0)");
 sql.exec("UPDATE mu_private_preferences SET period_tracker=1 WHERE user_id='a'");
 sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES('cycle-processing:a','a','a','cycle_processing',?,0)").run(JSON.stringify({version:'cycle-v1',active:true,grantedAt:0}));
 const pair=id=>{sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'couple')").run(id);for(const user of ['a','b'])sql.prepare("INSERT INTO mu_members VALUES(?,?,'couple')").run(user,id)};
 const env={DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser'};
 const request=(user,path,body)=>new Request('https://test.example'+path,{method:body?'POST':'GET',headers:{Cookie:cookies[user],Origin:'https://test.example','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 for(const body of [undefined,{action:'erase',confirm:true}]){
  const stale=request('a','/api/cycle',body);
  stale.headers.set('X-Rooz-Account','b');
  assert.equal((await cycleRequest(stale,env)).status,409);
 }
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM mu_period_cycles WHERE user_id='a'").get().n,1);
 const post=body=>cycleRequest(request('a','/api/cycle',body),env);
 const shared=async()=>{const response=await cycleRequest(request('b','/api/cycle?view=partner'),env);assert.match(response.headers.get('Cache-Control'),/no-store/);return response.json()};
 const owner=async()=>(await cycleRequest(request('a','/api/cycle'),env)).json();
 pair('first');assert.equal((await owner()).sharing,false);assert.equal(await shared(),null);
 assert.equal((await post({action:'share',enabled:'true',space:'first'})).status,400);
 assert.equal((await post({action:'share',enabled:true})).status,409,'a stale/unbound toggle cannot grant consent');
 assert.equal((await post({action:'share',enabled:true,space:'first'})).status,200);
 assert.equal((await owner()).sharing,true);assert.ok(await shared());assert.ok(!JSON.stringify(await shared()).includes('private note'));
 await post({action:'share',enabled:false});assert.equal(await shared(),null);
 await post({action:'share',enabled:true,space:'first'});
 assert.equal((await dataRequest(request('b','/api/calendar',{action:'disconnect',confirm:true}),env)).status,200);
 assert.equal(await shared(),null);assert.equal((await owner()).sharing,false);
 assert.equal(sql.prepare('SELECT note FROM mu_period_cycles').get().note,'private note','disconnect preserves owner data');
 pair('second');assert.equal(await shared(),null);
 assert.equal((await post({action:'share',enabled:true,space:'first'})).status,409,'delayed consent cannot transfer to a new pair');
 assert.equal(await shared(),null);
 await post({action:'share',enabled:true,space:'second'});assert.ok(await shared());
 assert.equal((await cycleRequest(request('b','/api/cycle',{action:'erase',confirm:true}),env)).status,200,'partner may erase only their own data');
 assert.ok(await shared(),'partner action cannot erase owner data');
 assert.equal((await post({action:'erase'})).status,400,'confirmation is required');
 assert.equal((await post({action:'erase',confirm:true})).status,200);
 assert.equal(await shared(),null,'deletion revokes partner access');
 assert.equal((await owner()).logs.length,0,'deletion returns owner to onboarding');
 assert.equal((await owner()).sharing,false);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM mu_period_cycles WHERE user_id=?').get('a').n,0);
 console.log('PASS: explicit boolean consent, default off, private fields, immediate server revocation, preserved history and reconnect/stale-request isolation');
}finally{sql.close();rmSync(dir,{recursive:true,force:true})}
