import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {build} from 'esbuild';
import {captureBrowserCoverage,coverageBundlePath} from './helpers/coverage.mjs';
import {chromium,webkit} from 'playwright';
import {deletionStatusPage,deletionStatusScript} from '../lib/account-deletion-page.ts';

test('account settings, export, and tracked deletion across browser widths and themes',async()=>{
 const bundle=coverageBundlePath('account-browser.js');
 const {outputFiles}=await build({
  stdin:{contents:`import {createRoot} from 'react-dom/client';import Settings from './app/account-data-settings';
  createRoot(document.getElementById('root')).render(<Settings/>);`,resolveDir:process.cwd(),loader:'tsx'},
  bundle:true,jsx:'automatic',write:false,...(bundle&&{outfile:bundle,sourcemap:'inline'}),
 });
 if(bundle)writeFileSync(bundle,outputFiles[0].contents);
 const css=readFileSync('app/globals.css','utf8').replace(/^@import[^\n]*\n/m,'');
 let coverageNavigation;
 const server=createServer(async(req,res)=>{
  if(req.url==='/settings.js'){res.setHeader('content-type','text/javascript');return res.end(outputFiles[0].contents)}
  if(req.url==='/account/deletion'||req.url==='/account/deletion.js'){
   if(req.url==='/account/deletion'&&coverageNavigation&&!coverageNavigation.sent){
    // Keep the measured document active after its genuine automatic request.
    // The unmodified journey independently verifies automatic navigation.
    const navigation=coverageNavigation;
    navigation.sent=true;
    // 205, like 204, retains the current document; Chromium/Playwright
    // also reports the aborted navigation so actionability can settle.
    res.writeHead(205,{'Cache-Control':'no-store','Content-Length':'0'});
    res.once('finish',()=>navigation.finish({method:req.method,navigate:req.headers['sec-fetch-mode']==='navigate',document:req.headers['sec-fetch-dest']==='document'}));
    return res.end();
   }
   const response=req.url.endsWith('.js')?deletionStatusScript():deletionStatusPage();
   for(const [key,value] of response.headers)res.setHeader(key,value);
   return res.end(await response.text());
  }
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end('<!doctype html><html lang="fa" dir="rtl" data-theme="green" data-appearance="normal"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'\n#root{margin:auto;max-width:620px;padding:12px}</style><main id="root"></main><script src="/settings.js"></script>');
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 const origin='http://127.0.0.1:'+server.address().port;
 const shots=process.env.ROOZ_ACCOUNT_SCREENSHOT_DIR;
 if(shots)mkdirSync(shots,{recursive:true});
 let browser;
 try{
  const isWebKit=process.env.BROWSER==='webkit';
  const executablePath=isWebKit?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH;
  browser=await (isWebKit?webkit:chromium).launch({headless:true,...(executablePath&&{executablePath})});
  const themes=['green','navy','violet','rose','ocean','teal','amber','wine','slate','indigo','black','light'];
  // Chromium may discard previous-document V8 counters on navigation. Keep
  // all original automatic journeys, plus measure the same settings actions
  // in separate coverage-only contexts whose first navigation returns 205.
  for(const capture of bundle?[false,true]:[false])for(const width of [320,390,430,1440]){
   const page=await browser.newPage({viewport:{width,height:900},isMobile:width<700,hasTouch:width<700,acceptDownloads:true,
    ...(width===390&&{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'})});
   const errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   let deletes=0,statusReads=0,exports=0,deletionCommits=0,expectedReceipt;
   page.on('framenavigated',frame=>{if(frame===page.mainFrame()&&frame.url()===origin+'/account/deletion')deletionCommits++});
   await page.route('**/api/account/**',async route=>{
    const body=route.request().postDataJSON();
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith('/export')){
     exports++;
     if(body.password!=='synthetic-password')return route.fulfill({status:403,json:{error:'رمز عبور درست نیست.'}});
     return route.fulfill({headers:{'Content-Type':'application/json','Content-Disposition':'attachment; filename="roozama-data.json"'},body:'{"version":1}'});
    }
    if(path.endsWith('/delete')){
     deletes++;
     assert.equal(body.confirmation,'حذف حساب');
     assert.equal(body.password,'synthetic-password');
     assert.match(body.receipt,/^[a-f0-9]{64}$/);
     expectedReceipt=body.receipt;
     return route.fulfill({status:202,json:{state:'pending',receipt:body.receipt}});
    }
    statusReads++;
    assert.match(body.receipt,/^[a-f0-9]{64}$/);
    assert.ok(body.receipt===expectedReceipt,'status lookup uses the exact issued receipt');
    return route.fulfill({json:{state:statusReads===1?'pending':'manual_revoke'}});
   });
   const collectCoverage=capture?await captureBrowserCoverage(page,origin+'/settings.js',bundle):async()=>{};
   await page.goto(origin);
   const card=page.getByRole('region',{name:'مدیریت حساب و اطلاعات'});
   await card.waitFor();
   await card.getByText('مدیریت اطلاعات ذخیره‌شده',{exact:true}).click();
   await card.getByRole('link',{name:'راهنمای نگهداری و حذف اطلاعات'}).waitFor();
   const exportButton=card.getByRole('button',{name:'دریافت نسخه اطلاعات من'});
   await exportButton.click();
   await card.getByLabel('رمز عبور فعلی').fill('wrong');
   await card.getByRole('button',{name:'دریافت فایل JSON'}).click();
   await card.getByText('رمز عبور درست نیست.').waitFor();
   await card.getByLabel('رمز عبور فعلی').fill('synthetic-password');
   const downloadWait=page.waitForEvent('download');
   await card.getByRole('button',{name:'دریافت فایل JSON'}).click();
   assert.equal((await downloadWait).suggestedFilename(),'roozama-data.json');
   assert.equal(exports,2);
   await card.getByRole('button',{name:'حذف حساب کاربری'}).click();
   const submit=card.getByRole('button',{name:'تأیید حذف دائمی حساب'});
   assert.equal(await submit.isEnabled(),false);
   assert.ok(await card.getByRole('list').evaluate(list=>{
    const [first,second]=list.children;
    return second.getBoundingClientRect().top>=first.getBoundingClientRect().bottom;
   }),'deletion explanations are stacked and readable');
   for(const theme of themes)for(const appearance of ['normal','glass']){
    await page.evaluate(({theme,appearance})=>Object.assign(document.documentElement.dataset,{theme,appearance}),{theme,appearance});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${theme}/${appearance} at ${width}px`);
    if(shots&&!capture&&width===390&&['green','black','light'].includes(theme))await card.screenshot({path:`${shots}/390-${theme}-${appearance}.png`});
   }
   if(shots&&!capture&&width===1440)await card.screenshot({path:shots+'/1440-light-glass.png'});
   await card.getByLabel('رمز عبور فعلی').fill('synthetic-password');
   await card.getByLabel(/عبارت/).fill('حذف');
   assert.equal(await submit.isEnabled(),false);
   await card.getByLabel(/عبارت/).fill('حذف حساب');
   if(capture){
    const navigation={sent:false};
    const responded=new Promise(resolve=>{navigation.finish=resolve});
    coverageNavigation=navigation;
    const requested=page.waitForRequest(req=>req.url()===origin+'/account/deletion'&&req.isNavigationRequest()&&req.frame()===page.mainFrame());
    const failed=page.waitForEvent('requestfailed',{predicate:req=>req.url()===origin+'/account/deletion'&&req.isNavigationRequest()&&req.frame()===page.mainFrame()});
    const browserResponse=page.waitForResponse(response=>response.url()===origin+'/account/deletion'&&response.request().isNavigationRequest()&&response.status()===205);
    let timer;
    try{
     const [request,response,aborted,received]=await Promise.all([requested,Promise.race([responded,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Coverage navigation did not return HTTP 205.')),30000)})]),failed,browserResponse,submit.click()]);
     assert.equal(request.method(),'GET');
     assert.ok(aborted===request&&received.request()===request,'browser observed the same native navigation response and abort');
     assert.ok(/ERR_ABORTED/.test(aborted.failure()?.errorText||''),'native 205 response ended the navigation without committing');
     assert.deepEqual(response,{method:'GET',navigate:true,document:true});
     assert.equal(navigation.sent,true);
    }finally{clearTimeout(timer)}
    const fallback=card.getByRole('link',{name:'پیگیری حذف حساب',exact:true});
    await fallback.waitFor();
    assert.equal(page.url(),origin+'/');
    assert.equal(deletionCommits,0);
    assert.equal(deletes,1);
    assert.equal(statusReads,0);
    assert.ok(await card.locator('.account-receipt').textContent()===expectedReceipt,'the issued receipt remains visible in the original document');
    assert.ok(await page.evaluate(()=>sessionStorage.getItem('rooz-deletion-receipt'))===expectedReceipt,'the issued receipt remains in session storage');
    // Real V8 counters still belong to the exact original document, including
    // the successful deletion branch and its automatic location.assign call.
    let coverageTimer;
    try{await Promise.race([collectCoverage(),new Promise((_,reject)=>{coverageTimer=setTimeout(()=>reject(Error('Coverage collection did not complete.')),30000)})])}finally{clearTimeout(coverageTimer)}
    assert.equal(deletionCommits,0);
    assert.equal(page.url(),origin+'/');
    coverageNavigation=undefined;
    await fallback.click();
   }else await submit.click();
   await page.getByText('حساب از روزاما حذف شده است. پاک‌سازی دسترسی گوگل هنوز در جریان است.').waitFor();
   await page.getByRole('button',{name:'بررسی وضعیت'}).click();
   await page.getByText('حذف روزاما کامل شد. لغو دسترسی در Google تأیید نشد. از پیوند زیر آن را بررسی کن.').waitFor();
   assert.equal(deletes,1);
   assert.deepEqual(errors,[]);
   assert.equal(deletionCommits,1);
   console.log('PASS: account deletion',capture?'coverage companion (real 205, measured settings, fallback)':'automatic navigation',width);
   await page.close();
  }
  console.log('PASS: account settings in RTL, all themes and modes at four widths, password feedback, JSON download, confirmation and deletion receipt');
 }finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
 }
});
