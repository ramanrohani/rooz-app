import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:https';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright';
import {accountPage,accountScript} from '../lib/multiuser-pages.ts';

const dir=mkdtempSync(tmpdir()+'/rooz-journey-');
let browser,server;
try{
 for(const name of ['cycle-processing','calendar','features','staging-integration-mode','multiuser-auth','multiuser-data','notifications','campaigns','event-reminders','onboarding','appearance']){
  const source=readFileSync('lib/'+name+'.ts','utf8').replace(/from '(\.\/[\w-]+)'/g,"from '$1.mjs'");
  writeFileSync(dir+'/'+name+'.mjs',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
 }
 const load=name=>import(pathToFileURL(dir+'/'+name+'.mjs').href);
 const {authRequest,currentUser}=await load('multiuser-auth');
 const {onboardingRequest,needsOnboarding}=await load('onboarding');
 const {dataRequest}=await load('multiuser-data');
 const sql=new DatabaseSync(':memory:');
 for(const name of ['0001_multiuser.sql','0002_signup_wizard.sql','0004_period_cycles.sql','0007_smart_goals.sql'])sql.exec(readFileSync('staging-migrations/'+name,'utf8'));
 const DB={prepare(query){let args=[];return {bind(...values){args=values;return this},async first(){return sql.prepare(query).get(...args)||null},async all(){return {results:sql.prepare(query).all(...args)}},async run(){const result=sql.prepare(query).run(...args);return {meta:{changes:Number(result.changes)}}}}},async batch(statements){sql.exec('BEGIN IMMEDIATE');try{const results=[];for(const statement of statements)results.push(await statement.run());sql.exec('COMMIT');return results}catch(error){sql.exec('ROLLBACK');throw error}}};
 const env={DB,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:'https://therealraman.shop',MAIL_API_KEY:'synthetic-key',MAIL_FROM:'test@example.test'};
 const mail=new Map();
 globalThis.fetch=async(url,init)=>{assert.equal(url,'https://api.resend.com/emails');const body=JSON.parse(init.body);mail.set(body.to[0],body.text.match(/\d{6}/)?.[0]);return Response.json({id:'synthetic'})};
 const bundle=async(name,entry,plugins=[])=>build({absWorkingDir:process.cwd(),stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import App from './${entry}';createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',outfile:dir+'/'+name+'.js',plugins});
 await bundle('onboard','app/onboarding/page',[{name:'link-stub',setup(b){b.onResolve({filter:/^next\/link$/},()=>({path:'link',namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:"import React from 'react';export default function Link({children,...props}){return React.createElement('a',props,children)}",loader:'js',resolveDir:process.cwd()}))}}]);
 await bundle('app','app/calendar-app');
 const css=readFileSync('app/globals.css','utf8').replace(/^@import[^\n]*\n/m,'')+readFileSync('app/onboarding/onboarding.css','utf8');
 const html=script=>'<html lang="fa" dir="rtl"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><div id="root"></div><script src="/'+script+'.js"></script></html>';
 const localKey=join(dir,'fixture.key');
 const localCert=join(dir,'fixture.crt');
 const gitOpenSsl=join(process.env.ProgramFiles||'C:/Program Files','Git','usr','bin','openssl.exe');
 const openssl=process.env.ROOZ_TEST_OPENSSL||(process.platform==='win32'?gitOpenSsl:'openssl');
 // The ephemeral certificate is for this loopback fixture only; WebKit requires HTTPS for Secure cookies.
 execFileSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-keyout',localKey,'-out',localCert,
  '-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost'],{stdio:'ignore'});
 let origin='';
 server=createServer({key:readFileSync(localKey),cert:readFileSync(localCert)},async(req,res)=>{
  try{
   const url=new URL(req.url,origin),path=url.pathname,cookie=req.headers.cookie||'';
   let response;
   if(path==='/multiuser-account.js')response=new Response(accountScript,{headers:{'Content-Type':'text/javascript'}});
   else if(path==='/onboard.js'||path==='/app.js')response=new Response(readFileSync(dir+path),{headers:{'Content-Type':'text/javascript'}});
   else if(path.startsWith('/api/auth/'))response=await authRequest(new Request(url,{method:req.method,headers:req.headers,body:req.method==='POST'?req:undefined,duplex:'half'}),env);
   else if(path==='/api/onboarding')response=await onboardingRequest(new Request(url,{method:req.method,headers:req.headers,body:req.method==='POST'?req:undefined,duplex:'half'}),env);
   else if(path==='/api/calendar'||path==='/api/partner/invite-preview')response=await dataRequest(new Request(url,{method:req.method,headers:req.headers,body:req.method==='POST'?req:undefined,duplex:'half'}),env);
   else if(path==='/account'){response=accountPage(url.searchParams.get('mode')||'login')}
   else if(path==='/onboarding'){
    const user=await currentUser(cookie,env);response=!user?Response.redirect(origin+'/account?mode=login',302):!await needsOnboarding(env,user.id)?Response.redirect(origin+'/',302):new Response(html('onboard'),{headers:{'Content-Type':'text/html'}});
   }else if(path==='/'){
    const user=await currentUser(cookie,env);response=!user?new Response('Guest landing',{headers:{'Content-Type':'text/html'}}):await needsOnboarding(env,user.id)?Response.redirect(origin+'/onboarding',302):new Response(html('app'),{headers:{'Content-Type':'text/html'}});
   }else response=new Response('',{status:404});
   res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
   }catch{console.error('Synthetic journey server error');res.writeHead(500,{'Content-Type':'text/plain'});res.end('Synthetic server error')}
 });
 await new Promise(resolve=>server.listen(0,'localhost',resolve));origin='https://localhost:'+server.address().port;
 const engine=process.env.BROWSER==='webkit'?webkit:chromium;
 const executablePath=process.env.BROWSER==='webkit'?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH;
 browser=await engine.launch({headless:true,...(executablePath?{executablePath}:{})});
 const context=await browser.newContext({viewport:{width:390,height:844},ignoreHTTPSErrors:true}),page=await context.newPage(),email='journey@example.test';
 const screenshots=process.env.ROOZ_AUTH_SCREENSHOT_DIR;
 if(screenshots)mkdirSync(screenshots,{recursive:true});
 const capture=label=>screenshots?page.screenshot({path:join(screenshots,label+'.png'),animations:'disabled'}):Promise.resolve();
 await page.goto(origin+'/account?mode=register');
 await page.locator('#signup-email').waitFor();
 await capture('registration-390');
 assert.equal(await page.locator('.steps i').count(),3);assert.equal(await page.locator('#period').count(),0);
 assert.equal(await page.locator('html').getAttribute('dir'),'rtl');
 assert.equal(await page.locator('meta[name=viewport]').getAttribute('content'),'width=device-width,initial-scale=1,viewport-fit=cover');
 await page.locator('#signup-email').fill(email);await page.locator('#wizard-submit').click();await page.waitForFunction(()=>!document.querySelector('#code').closest('label').hidden||!!document.querySelector('#status').textContent);assert.equal(await page.locator('#code').isVisible(),true,await page.locator('#status').innerText());
 assert.match(mail.get(email),/^\d{6}$/);await page.locator('#code').fill(mail.get(email));await page.locator('#wizard-submit').click();await page.locator('#signup-name').waitFor({state:'visible'});
 await page.locator('#signup-name').fill('کاربر آزمایشی');
 assert.equal(await page.locator('#signup-birth').inputValue(),'','No birthdate is preselected');
 await page.locator('[data-birth-calendar="gregory"]').click();
 for(const [field,value] of [['year','2000'],['month','8'],['day','8']])await page.locator('#birth-'+field+' [data-value="'+value+'"]').click();
 assert.equal(await page.locator('#signup-birth').inputValue(),'2000-08-08');
 assert.equal(await page.locator('#signup-gender').inputValue(),'');
 await page.locator('#signup-gender').selectOption('undisclosed');
 await page.locator('#signup-password').fill('A strong passphrase 123');await page.locator('#signup-confirm').fill('A strong passphrase 123');
 const signupResponse=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/auth/signup-complete');
 await page.locator('#wizard-submit').click();
 const cookieHeader=await (await signupResponse).headerValue('set-cookie');
 assert.ok(cookieHeader?.includes('SameSite=Lax'),'Registration issues the SameSite=Lax session cookie');
 await page.waitForURL(origin+'/onboarding');
 assert.deepEqual({...sql.prepare('SELECT gender,birth_date,period_tracker FROM mu_private_preferences WHERE user_id=(SELECT id FROM mu_users WHERE email=?)').get(email)},{gender:'undisclosed',birth_date:null,period_tracker:0});
 const cookies=await context.cookies(origin);const session=cookies.find(c=>c.name==='__Host-rooz_staging');assert.ok(session);assert.equal(session.httpOnly,true);assert.equal(session.secure,true);if(engine===chromium)assert.equal(session.sameSite,'Lax');
 await page.getByRole('heading',{name:/به روزاما خوش اومدی/}).waitFor();await capture('onboarding-390');await page.goto(origin+'/');await page.waitForURL(origin+'/onboarding');
 await page.getByRole('button',{name:/ادامه/}).click();await page.getByRole('button',{name:/برای خودم و پارتنرم/}).click();await page.getByRole('button',{name:/ادامه/}).click();await page.getByRole('button',{name:'روشن'}).click();await page.getByRole('switch',{name:/Liquid Glass/}).check();await page.getByRole('button',{name:/ادامه/}).click();
 await page.getByRole('heading',{name:/چه چیزهایی/}).waitFor();
 await page.reload();await page.getByRole('heading',{name:/چه چیزهایی/}).waitFor();assert.equal(await page.locator('html').getAttribute('data-theme'),'light');await page.getByRole('button',{name:/رد کردن این مرحله/}).click();await page.getByRole('button',{name:/ورود به روزاما/}).click();await page.waitForURL(origin+'/');
 await page.locator('.loading').waitFor({state:'hidden'});assert.ok((await page.locator('.sidebar-profile').innerText()).includes('کاربر آزمایشی'));await page.locator('.getting-started').waitFor({state:'attached'});
 assert.equal(await page.locator('.getting-started').count(),1);
 await page.reload();await page.locator('.getting-started').waitFor({state:'attached'});
 assert.equal(await page.locator('.getting-started').count(),1);assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
 const logout=await page.evaluate(async()=>fetch('/api/auth/logout',{method:'POST'}).then(r=>r.status));assert.equal(logout,200);
 await page.goto(origin+'/');assert.equal(await page.locator('body').innerText(),'Guest landing');
 await page.goto(origin+'/account?mode=login');await page.locator('#email').waitFor();await capture('login-390');await page.locator('#email').fill(email);await page.locator('#password').fill('An incorrect passphrase 123');await page.locator('#submit').click();await page.getByRole('alert').waitFor();assert.match(await page.getByRole('alert').innerText(),/معتبر نیست/);
 await page.locator('#password').fill('A strong passphrase 123');await page.locator('#submit').click();await page.waitForURL(origin+'/');await page.locator('.getting-started').waitFor({state:'attached'});
 assert.equal(await page.locator('.getting-started').count(),1);
 console.log('PASS: browser registration code verification, secure session, root gate, onboarding resume/completion, dashboard, logout and login');
 // Use a second synthetic account and generate a real invitation in the local fixture.
 const inviter='inviter@example.test';
 const request=(path,body,cookie='')=>new Request(origin+path,{method:'POST',headers:{'Content-Type':'application/json',origin,cookie},body:JSON.stringify(body)});
 const signup=async(action,details={})=>{
  const response=await authRequest(request('/api/auth/signup-'+action,{email:inviter,...details}),env);
  assert.equal(response.status,200,'signup-'+action);
  return response;
 };
 await signup('start');
 const {ticket}=await (await signup('verify',{code:mail.get(inviter)})).json();
 const inviterResponse=await signup('complete',{ticket,name:'همراه آزمایشی',password:'Another strong passphrase 123',confirmPassword:'Another strong passphrase 123',gender:'female',birthDate:'2000-08-08'});
 const invite=await dataRequest(request('/api/calendar',{action:'invite'},inviterResponse.headers.get('set-cookie').split(';')[0]),env);
 assert.equal(invite.status,200);
 // Only use the fragment; all requests stay on the loopback server.
 const invitePage=origin+'/account?mode=invite'+new URL((await invite.json()).url).hash;
 const members=()=>sql.prepare("SELECT COUNT(*) n FROM mu_members WHERE kind='couple'").get().n;
 for(const accept of [false,true]){
  await page.goto(invitePage);
  await page.locator('#subhead bdi').waitFor({timeout:8000});
  assert.equal(await page.locator('#subhead bdi').innerText(),'همراه آزمایشی');
  assert.equal(members(),0,'preview does not create a partnership');
  await page.locator(accept?'#submit':'#invite-cancel').click();
  await page.waitForURL(origin+'/',{timeout:8000});
  assert.equal(members(),accept?2:0);
 }
 console.log('PASS: invitation identifies sender, cancellation leaves accounts single and explicit consent creates the pair');
 await context.close();
}finally{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true})}
