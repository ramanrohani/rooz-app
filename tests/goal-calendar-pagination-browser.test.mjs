import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:https';
import {createHash,X509Certificate} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright';
import {database} from './helpers/d1.mjs';
import {importTestBundle} from './helpers/coverage.mjs';

test('mobile day and week/month/agenda display late paginated goal sessions without refresh or privacy regression',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'rooz-goal-calendar-pages-'));
 const {sql,db}=database();
 let browser,server;
 t.after(async()=>{await browser?.close();await new Promise(resolve=>server?server.close(resolve):resolve());sql.close();rmSync(dir,{recursive:true,force:true})});
 const api=await importTestBundle(`export * from './lib/multiuser-data';export * from './lib/multiuser-auth';export * from './lib/offline-key';export {tehranDateKey} from './lib/calendar';`);
 const today=api.tehranDateKey(),date=n=>new Date(Date.parse(today+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
 const ownTitle='جلسه امروز آزمون',oldTitle='جلسه قدیمی آزمون',futureTitle='جلسه آینده آزمون',sharedTitle='تمرین مشترک آزمون',privateTitle='PARTNER_PRIVATE_TITLE';
 const tokens={a:'1'.repeat(64),b:'2'.repeat(64)};
 for(const [id,name] of [['a','کاربر آزمون'],['b','همراه آزمون']]){
  sql.prepare("INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)").run(id,id+'@fixture.example.test',name,'unused');
  sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(id);
  sql.prepare("INSERT INTO mu_members VALUES(?,?,'solo')").run(id,id);
  sql.prepare("INSERT INTO mu_sessions VALUES(?,?,?)").run(await api.digest(tokens[id]),id,Date.now()+600000);
  sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES(?,?,?,'onboarding',?,1)").run('onboarding:'+id,id,id,JSON.stringify({step:4,completed:true,mode:'couple',features:['calendar','goals','tasks','couple','free-time']}));
 }
 sql.exec("INSERT INTO mu_spaces(id,kind) VALUES('pair','couple');INSERT INTO mu_members VALUES('a','pair','couple'),('b','pair','couple')");
 const goal=(id,owner,space,title)=>sql.prepare(`INSERT INTO mu_goals(id,owner_id,space_id,title,target,start_date,deadline,period,session_minutes,mode,created_at,updated_at) VALUES(?,?,?,?,100000,?,?,'custom',30,'manual',0,0)`).run(id,owner,space,title,date(-60),date(7));
 const session=(id,g,d,start,end,owner)=>sql.prepare("INSERT INTO mu_goal_sessions(id,goal_id,date,start,end,status,source,created_by,created_at) VALUES(?,?,?,?,?,'scheduled','manual',?,0)").run(id,g,d,start,end,owner);
 goal('old','a','a',oldTitle);goal('own','a','a',ownTitle);goal('future','a','a',futureTitle);goal('shared','b','pair',sharedTitle);goal('private-goal','b','b',privateTitle);
 for(let n=0;n<501;n++){
  const hour=String(6+n%9).padStart(2,'0');
  session('historical-'+n,'old',date(-1-Math.floor(n/9)),hour+':00',hour+':30','a');
 }
 session('today-own','own',today,'14:00','14:30','a');
 session('tomorrow-own','future',date(1),'14:00','14:30','a');
 session('today-shared','shared',today,'16:00','16:30','b');
 session('today-private-raw-id','private-goal',today,'18:00','18:30','b');
 const {outputFiles}=await build({stdin:{contents:"import {createRoot} from 'react-dom/client';import CalendarApp from './app/calendar-app';createRoot(document.getElementById('root')).render(<CalendarApp/>);",resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',write:false});
 const css=readFileSync('app/globals.css','utf8').replace(/^@import[^\n]*\n/m,'');
 const windowsSSL='C:/Program Files/Git/usr/bin/openssl.exe';
 execFileSync(existsSync(windowsSSL)?windowsSSL:'openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-keyout','key.pem','-out','cert.pem'],{cwd:dir,stdio:'pipe'});
 const cert=new X509Certificate(readFileSync(dir+'/cert.pem')),fingerprint=createHash('sha256').update(cert.publicKey.export({type:'spki',format:'der'})).digest('base64');
 let origin,env,keyReads=0;
 const reads=[],posts=[],failed=[],unexpected=[];
 server=createServer({key:readFileSync(dir+'/key.pem'),cert:readFileSync(dir+'/cert.pem')},async(req,res)=>{
  const url=new URL(req.url,origin);
  try{
   if(url.pathname==='/app.js'){res.setHeader('Content-Type','text/javascript');return res.end(outputFiles[0].contents)}
   if(url.pathname==='/'){
    if(api.needsDevice(req.headers.cookie||''))res.setHeader('Set-Cookie',api.localCookie(new Response(),true).headers.get('Set-Cookie'));
    res.setHeader('Content-Type','text/html; charset=utf-8');return res.end('<!doctype html><html lang="fa" dir="rtl"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><div id="root"></div><script src="/app.js"></script></html>');
   }
   const handler={'/api/calendar':api.dataRequest,'/api/offline-key':api.offlineKey,'/api/auth/status':api.authRequest}[url.pathname];
   if(!handler){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(url.pathname==='/api/cycle'?null:url.pathname==='/api/notifications'?{history:[],unread:0,preferences:{}}:{ok:true,connected:false,configured:false}))}
   let body='';for await(const chunk of req)body+=chunk;
   const cookie=(req.headers.cookie||'')+'; '+api.sessionCookie+'='+tokens.a;
   const response=await handler(new Request(url,{method:req.method,headers:{...req.headers,cookie},body:body||undefined}),env);
   const result=await response.text();
   if(url.pathname==='/api/calendar'){
    if(req.method==='GET'&&response.ok){
     const data=JSON.parse(result);
     reads.push({continuation:url.searchParams.has('goalAfter'),n:data.goal_sessions?.length,more:!!data.nextGoalCursor,privateLeak:/PARTNER_PRIVATE_TITLE|today-private-raw-id|private-goal/.test(result)});
    }else if(req.method==='POST')posts.push(url.pathname);
   }
   if(url.pathname==='/api/offline-key'&&response.ok)keyReads++;
   res.writeHead(response.status,Object.fromEntries(response.headers));res.end(result);
  }catch(error){failed.push(error.message);res.writeHead(500);res.end('{}')}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 origin='https://127.0.0.1:'+server.address().port;
 env={DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:origin,ROOZ_RELEASE_SHA:'a'.repeat(40),NOTIFICATIONS_ENABLED:'false'};
 const isWebKit=process.env.BROWSER==='webkit';
 browser=await (isWebKit?webkit:chromium).launch({executablePath:isWebKit?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH,args:isWebKit?[]:['--ignore-certificate-errors-spki-list='+fingerprint]});
 const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:375,height:812},isMobile:true,hasTouch:true,timezoneId:'Asia/Tehran'});
 await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():(unexpected.push(new URL(route.request().url()).origin),route.abort()));
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);
 try{
  await page.goto(origin);
  const card=title=>page.locator('.event-list .goal-session-card').filter({hasText:title});
  await card(ownTitle).waitFor();await card(sharedTitle).waitFor();
  assert.ok(await page.locator('.timeline-busy').evaluateAll((els,title)=>els.some(e=>e.getAttribute('aria-label')?.includes(title)),ownTitle));
  assert.ok(keyReads>0,'actual local device key/snapshot path');
  assert.deepEqual(reads.slice(0,2),[{continuation:false,n:500,more:true,privateLeak:false},{continuation:true,n:5,more:false,privateLeak:false}]);
  await page.getByRole('button',{name:'هردومون',exact:true}).tap();
  await card('زمان مشغول').waitFor();
  assert.ok(!(await page.locator('body').innerText()).includes(privateTitle));
  await page.locator('.bottom-nav').getByRole('button',{name:'تقویم',exact:true}).tap();
  await page.locator('.calendar-panel').waitFor();
  for(const view of ['هفته','ماه','برنامه‌ها']){
   await page.getByRole('button',{name:view,exact:true}).tap();
   await card(ownTitle).waitFor();await card(sharedTitle).waitFor();await card('زمان مشغول').waitFor();
   t.diagnostic('Synthetic goal session visible in '+view);
   assert.ok(!(await page.locator('body').innerText()).includes(privateTitle));
   if(view==='ماه')assert.equal(await page.locator('.month-day.selected .day-dots i').count(),3);
  }
  await page.getByRole('button',{name:'ماه قبل',exact:true}).tap();
  await card(oldTitle).first().waitFor();
  assert.deepEqual(posts,[]);assert.equal(sql.prepare("SELECT count(*) n FROM mu_goal_sessions WHERE status='scheduled'").get().n,505);
  assert.deepEqual(errors,[]);assert.deepEqual(failed,[]);assert.deepEqual(unexpected,[]);
 }catch(error){t.diagnostic(JSON.stringify({reads,errors,failed,unexpected,view:await page.locator('.segments button.active').allTextContents(),selected:await page.locator('.selected-date-title').allTextContents(),cardCount:await page.locator('.event-list .goal-session-card').count(),ownCardCount:await page.locator('.event-list .goal-session-card').filter({hasText:ownTitle}).count()}));throw error}
 finally{await context.close()}
});
