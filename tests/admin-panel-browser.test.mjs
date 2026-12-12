import {buildAdminPicker} from '../scripts/build-admin-picker.mjs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:https';
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdtemp,readFile,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright';
import {database} from './helpers/d1.mjs';

const compiled=await build({
 stdin:{contents:`export {default as worker} from './worker/index.ts'; export * from './lib/admin/dashboard';
  export * from './lib/admin/totp'; export {passwordHash,digest} from './lib/multiuser-auth';`,resolveDir:process.cwd()},
 bundle:true,write:false,platform:'node',format:'esm',define:{'import.meta.env.DEV':'false'},
 plugins:[{name:'worker-fallback',setup(builder){
  builder.onResolve({filter:/^vinext\/server\/fetch-handler$/},args=>({path:args.path,namespace:'test-fallback'}));
  builder.onLoad({filter:/.*/,namespace:'test-fallback'},()=>({contents:'export default {fetch(){return new Response("Fallback",{status:404})}}'}));
 }}],
});
const app=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const key='dd'.repeat(32);
const password='browser-admin-synthetic-test';
const secret=Uint8Array.from(Buffer.from('local-test-seed-0001'));
const dayMs=86400000;
const widths=[320,375,390,430,768,1024,1440];
await buildAdminPicker();
const assets=new Set(['rooz-admin-picker.js','rooz-pickers.css','favicon.svg','rooz-ops.css','rooz-ops.js','rooz-ops-common.js','rooz-ops-dashboard.js','rooz-ops-views.js','rooz-ops-campaigns.js']);

async function serverFixture(t) {
 const {sql,db}=database();
 t.after(()=>sql.close());
 const tmp=await mkdtemp(join(tmpdir(),'rooz-ops-tls-'));
 t.after(()=>rm(tmp,{recursive:true,force:true}));
 const privateKey=join(tmp,'key.pem'),cert=join(tmp,'cert.pem');
 const gitOpenSSL='C:/Program Files/Git/usr/bin/openssl.exe';
 execFileSync(process.platform==='win32'&&existsSync(gitOpenSSL)?gitOpenSSL:'openssl',[
  'req','-x509','-newkey','rsa:2048','-nodes','-keyout',privateKey,'-out',cert,'-days','1','-subj','/CN=localhost',
 ],{stdio:'ignore'});
 const id=crypto.randomUUID();
 const secured=await app.sealTotp(secret,key,id);
 const verifier=await app.passwordHash(password);
 const now=Date.now(),today=Math.floor(now/dayMs);
 sql.prepare('INSERT INTO ops_admins(id,handle,role,password_hash,totp_envelope,created_at) VALUES(?,?,?,?,?,?)')
  .run(id,'staging-operator','super',verifier,secured,now);
 const user=sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,?)');
 const names=['آرزو احمدی','نیما بهرامی','سارا کیانی','مریم رضایی','شایان امینی'];
 for(let index=0;index<240;index++)user.run('synthetic-'+index,'person'+index+'@example.test',names[index%names.length]+' '+(index+1),verifier,index%9?1:0);
 sql.prepare("UPDATE ops_collection SET started_at=? WHERE name IN ('registrations','activity')").run((today-90)*dayMs);
 const growth=sql.prepare('INSERT OR REPLACE INTO ops_registrations VALUES(?,?)');
 const activity=sql.prepare('INSERT INTO ops_analytics_daily VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)');
 for(let index=0;index<90;index++){
  const day=today-89+index;
  growth.run(day,2+Math.round(index/7)+(index*9%11));
  activity.run(day,19+index%7,68+index%4,95+index%10,11+index%6,9,7,12,5,6,11,18,3+(index*9%7));
 }
 sql.prepare("INSERT INTO mu_feedback_reports(id,reference,idempotency_key,user_id,category,title,description,created_at,updated_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
  .run(crypto.randomUUID(),'RZ-TEST01','fixture-report','synthetic-0','bug','نمونهٔ گزارش رابط','<img src=x onerror=alert(1)>',now,now,now+dayMs);
 sql.prepare("INSERT INTO ops_health_latest(service,success_at,latency_ms) VALUES('worker',?,21)").run(now);
 await app.refreshPopulation(db);
 const ordinary='b'.repeat(64);
 sql.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').run(await app.digest(ordinary),'synthetic-0',now+dayMs);
 let origin;
 const bound=createServer({key:await readFile(privateKey),cert:await readFile(cert)},async(req,res)=>{
  try{
   const path=new URL(req.url,origin).pathname;
   if(assets.has(path.slice(1))){
    const type=path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'image/svg+xml';
    res.writeHead(200,{'Content-Type':type});res.end(await readFile('public'+path));return;
   }
   const chunks=[];
   for await(const chunk of req)chunks.push(chunk);
   const response=await app.worker.fetch(new Request(origin+req.url,{
    method:req.method,headers:req.headers,...(chunks.length?{body:Buffer.concat(chunks)}:{}),
   }),{DB:db,APP_ORIGIN:origin,APP_ENV:'staging',AUTH_MODE:'multiuser',ADMIN_TOTP_KEY:key,NOTIFICATIONS_ENABLED:'true',CAMPAIGNS_ENABLED:'true'},{waitUntil(){}});
   res.writeHead(response.status,Object.fromEntries(response.headers));
   res.end(Buffer.from(await response.arrayBuffer()));
  }catch(error){res.writeHead(500);res.end('Test server failed');console.error(error);}
 });
 await new Promise((resolve,reject)=>{bound.once('error',reject);bound.listen(0,'127.0.0.1',resolve);});
 origin='https://127.0.0.1:'+bound.address().port;
 t.after(()=>new Promise(resolve=>bound.close(resolve)));
 return {origin,sql,ordinary};
}

test('real admin Worker routes, MFA, RTL and responsive UI in both themes', {timeout:90000},async t=>{
 const {origin,sql,ordinary}=await serverFixture(t);
 const engine=process.env.BROWSER==='webkit'?'webkit':'chromium';
 const browser=await (engine==='webkit'?webkit.launch({executablePath:process.env.WEBKIT_EXECUTABLE_PATH}):chromium.launch({channel:process.env.ROOZ_ADMIN_BROWSER_CHANNEL??'chromium'}));
 t.after(()=>browser.close());
 const context=await browser.newContext({ignoreHTTPSErrors:true,colorScheme:'dark',viewport:{width:1440,height:1000}});
 const page=await context.newPage();
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await context.addCookies([{name:'__Host-rooz_staging',value:ordinary,url:origin,secure:true,httpOnly:true}]);
 for(const path of ['session','dashboard','users','feedback','health','flags','audit','administrators']){
  assert.equal((await context.request.get(origin+'/api/admin/'+path)).status(),401,path);
 }
 assert.equal((await page.goto(origin+'/admin')).status(),401);
 assert.equal(await page.locator('html').getAttribute('dir'),'rtl');
 await page.locator('[name=handle]').fill('staging-operator');
 await page.locator('[name=password]').fill(password);
 await page.locator('[name=otp]').fill(await app.totp(secret,Math.floor(Date.now()/30000)));
 await page.getByRole('button',{name:'ورود امن'}).click();
 await page.locator('.metric').first().waitFor();
 assert.equal((await context.cookies()).find(cookie=>cookie.name==='__Host-rooz_admin')?.httpOnly,true);
 assert.equal(await page.locator('.metric').count(),8);
 await page.getByLabel('بازهٔ زمانی به وقت UTC').selectOption('custom');
 await page.locator('rooz-date-range button').click();
 await page.getByRole('dialog').getByRole('button',{name:/شروع/}).click();
 assert.equal(await page.locator('dialog[open]').count(),2);
 await page.keyboard.press('Escape');
 assert.equal(await page.locator('dialog[open]').count(),1);
 await page.keyboard.press('Escape');
 await page.getByLabel('بازهٔ زمانی به وقت UTC').selectOption('30');
 await page.locator('svg.chart').first().waitFor();
 const screenshots=process.env.ROOZ_ADMIN_SCREENSHOTS;
 if(screenshots)await mkdir(screenshots,{recursive:true});
 for(const width of widths){
  await page.setViewportSize({width,height:width>=1024?1000:890});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'dashboard width '+width);
  assert.equal(await page.locator('svg.chart').count(),2);
  if(width<=430)assert.equal(await page.locator('#mobile-navigation').isVisible(),true);
  if(screenshots&&engine==='chromium'&&(width===390||width===1440)){
   await page.screenshot({path:join(screenshots,width===390?'mobile.png':'desktop.png'),fullPage:true,animations:'disabled'});
  }
 }
 await page.locator('nav a[href="#campaigns"]').click();
 await page.getByRole('heading',{name:'مرکز ارتباط با کاربران'}).waitFor();
 await page.getByLabel('نام',{exact:true}).fill('کارزار آزمایشی');
 await page.getByLabel('عنوان فارسی').fill('اطلاعیهٔ آزمایشی');
 await page.getByLabel('پیام فارسی').fill('متن آزمایشی');
 await page.getByLabel('عنوان انگلیسی').fill('Synthetic announcement');
 await page.getByLabel('پیام انگلیسی').fill('Synthetic content');
 await page.getByRole('button',{name:'ذخیره پیش‌نویس'}).click();
 await page.getByRole('button',{name:'پیش‌نمایش و انتشار'}).click();
 await page.getByRole('dialog',{name:'تأیید انتشار'}).waitFor({timeout:4000}).catch(async error=>{throw Error((await page.locator('#content').innerText()).slice(0,800),{cause:error})});
 if(screenshots&&engine==='chromium')await page.screenshot({path:join(screenshots,'campaign-desktop-fa.png'),fullPage:true,animations:'disabled'});
 await page.getByRole('dialog',{name:'تأیید انتشار'}).getByRole('button',{name:'انصراف'}).click();
 await page.locator('nav a[href="#overview"]').click();
 await page.locator('svg.chart').first().waitFor();
 const slider=page.getByRole('slider').first();
 await slider.focus();
 const initial=await slider.inputValue();
 await slider.press('ArrowLeft');
 assert.notEqual(await slider.inputValue(),initial);
 await page.getByRole('link',{name:'English'}).click();
 await page.getByRole('heading',{name:'Overview'}).waitFor();
 assert.equal(await page.locator('html').getAttribute('dir'),'ltr');
 await page.getByRole('button',{name:'Light mode'}).click();
 assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
 await page.setViewportSize({width:320,height:850});
 await page.locator('#mobile-navigation').selectOption('users');
 await page.getByRole('heading',{name:'Account directory'}).waitFor();
 for(const width of widths){
  await page.setViewportSize({width,height:890});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'users width '+width);
 }
 await page.getByRole('button',{name:'Suspend',exact:true}).first().click();
 await page.getByRole('dialog').getByRole('button',{name:'Confirm'}).click();
 await page.getByText('Change saved.').waitFor();
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM ops_user_state WHERE suspended=1').get().n,1);
 await page.getByRole('link',{name:'Feedback & Support'}).click();
 await page.getByRole('button',{name:'RZ-TEST01'}).click();
 await page.getByText('<img src=x onerror=alert(1)>',{exact:true}).waitFor();
 assert.equal(await page.locator('img[src=x]').count(),0);
 await page.getByRole('link',{name:'Campaign Center'}).click();
 await page.getByRole('heading',{name:'Campaign Center'}).waitFor();
 for(const width of [320,375,390,393,402,430,768,1024,1440]){
  await page.setViewportSize({width,height:890});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'campaign width '+width);
 }
 if(screenshots&&engine==='chromium'){
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:join(screenshots,'campaign-mobile-en.png'),fullPage:true,animations:'disabled'});
 }
 await page.getByRole('button',{name:'Sign out',exact:true}).click();
 await page.getByRole('heading',{name:'Administrator sign-in'}).waitFor();
 assert.equal((await context.request.get(origin+'/api/admin/dashboard')).status(),401);
 assert.deepEqual(errors,[]);
});
