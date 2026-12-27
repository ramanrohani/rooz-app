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
 const server=createServer(async(req,res)=>{
  if(req.url==='/settings.js'){res.setHeader('content-type','text/javascript');return res.end(outputFiles[0].contents)}
  if(req.url==='/account/deletion'||req.url==='/account/deletion.js'){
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
  for(const width of [320,390,430,1440]){
   const page=await browser.newPage({viewport:{width,height:900},isMobile:width<700,hasTouch:width<700,acceptDownloads:true,
    ...(width===390&&{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'})});
   const errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   let deletes=0,statusReads=0,exports=0;
   const collectCoverage=await captureBrowserCoverage(page,origin+'/settings.js',bundle);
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
     // The successful response navigates away and discards the settings script in V8.
     await collectCoverage();
     return route.fulfill({status:202,json:{state:'pending',receipt:body.receipt}});
    }
    statusReads++;
    assert.match(body.receipt,/^[a-f0-9]{64}$/);
    return route.fulfill({json:{state:statusReads===1?'pending':'manual_revoke'}});
   });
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
    if(shots&&width===390&&['green','black','light'].includes(theme))await card.screenshot({path:`${shots}/390-${theme}-${appearance}.png`});
   }
   if(shots&&width===1440)await card.screenshot({path:shots+'/1440-light-glass.png'});
   await card.getByLabel('رمز عبور فعلی').fill('synthetic-password');
   await card.getByLabel(/عبارت/).fill('حذف');
   assert.equal(await submit.isEnabled(),false);
   await card.getByLabel(/عبارت/).fill('حذف حساب');
   await submit.click();
   await page.getByText('حساب از روزاما حذف شده است. پاک‌سازی دسترسی گوگل هنوز در جریان است.').waitFor();
   await page.getByRole('button',{name:'بررسی وضعیت'}).click();
   await page.getByText('حذف روزاما کامل شد. لغو دسترسی در Google تأیید نشد. از پیوند زیر آن را بررسی کن.').waitFor();
   assert.equal(deletes,1);
   assert.deepEqual(errors,[]);
   await page.close();
  }
  console.log('PASS: account settings in RTL, all themes and modes at four widths, password feedback, JSON download, confirmation and deletion receipt');
 }finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
 }
});
