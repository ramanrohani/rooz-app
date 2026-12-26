import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdirSync,readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright';

const {outputFiles}=await build({
 stdin:{contents:`import {createRoot} from 'react-dom/client';
 import Settings from './app/google-calendar-settings';
 import TelegramSettings from './app/telegram-settings';
 createRoot(document.getElementById('root')).render(location.search==='?telegram=1'?<TelegramSettings/>:<Settings toast={()=>{}}/>);`,
 resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',write:false,
});
const css=readFileSync('app/globals.css','utf8').replace(/^@import[^\n]*\n/m,'');
const server=createServer((req,res)=>{
 if(req.url==='/settings.js'){
  res.setHeader('Content-Type','text/javascript');
  return res.end(outputFiles[0].contents);
 }
 res.setHeader('Content-Type','text/html; charset=utf-8');
 res.end('<!doctype html><html lang="fa" dir="rtl" data-theme="green" data-appearance="normal"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'\n#root{max-width:850px;margin:auto;padding:12px}</style><main id="root"></main><script src="/settings.js"></script>');
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
const url='http://127.0.0.1:'+server.address().port;
const shots=process.env.ROOZ_GCAL_SCREENSHOT_DIR;
if(shots)mkdirSync(shots,{recursive:true});
const themes=['green','navy','violet','rose','ocean','teal','amber','wine','slate','indigo','black','light'];
let browser;
try{
 const useWebKit=process.env.BROWSER==='webkit';
 const executablePath=useWebKit?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH;
 browser=await (useWebKit?webkit:chromium).launch({headless:true,...(executablePath&&{executablePath})});
 const retryPage=await browser.newPage();
 let statusRequests=0;
 await retryPage.route('**/api/google-calendar/status',route=>{
  statusRequests++;
  return statusRequests===1?route.fulfill({status:503,json:{error:'Temporary unavailable'}}):route.fulfill({json:{configured:true,connected:false}});
 });
 await retryPage.goto(url);
 await retryPage.getByRole('alert').filter({hasText:'وضعیت اتصال تقویم گوگل دریافت نشد.'}).waitFor();
 await retryPage.getByRole('button',{name:'بررسی دوباره'}).click();
 await retryPage.getByRole('button',{name:'اتصال به گوگل کلندر'}).waitFor();
 assert.equal(await retryPage.getByRole('button',{name:'اتصال به گوگل کلندر'}).isEnabled(),true);
 assert.equal(statusRequests,2);
 await retryPage.close();
 const limitedPage=await browser.newPage();
 const limitedRequests=[];
 await limitedPage.route('**/api/google-calendar/**',route=>{limitedRequests.push(route.request().url());return route.fulfill({json:{configured:false,connected:false,syncEnabled:false,status:'disconnected',statusReason:'STAGING_LIMITED_GOOGLE_DEFERRED',configError:'تقویم گوگل در این نسخهٔ استیجینگ موقتاً غیرفعال است.'}})});
 await limitedPage.goto(url);
 await limitedPage.getByText('تقویم گوگل در این نسخهٔ استیجینگ موقتاً غیرفعال است.',{exact:true}).waitFor();
 assert.equal(await limitedPage.getByRole('button',{name:'اتصال به گوگل کلندر'}).count(),0);
 assert.equal(await limitedPage.getByRole('button',{name:'قطع اتصال'}).count(),0);
 assert.equal(limitedRequests.length,1);
 await limitedPage.close();
 const telegramPage=await browser.newPage();let telegramChecks=0;
 await telegramPage.route('**/api/telegram',route=>{assert.deepEqual(route.request().postDataJSON(),{action:'check'});telegramChecks++;return route.fulfill({status:503,json:{error:'تلگرام در این نسخهٔ استیجینگ موقتاً غیرفعال است.',configured:false,connected:false,code:'STAGING_LIMITED_TELEGRAM_DEFERRED'}})});
 await telegramPage.goto(url+'?telegram=1');await telegramPage.getByText('تلگرام موقتاً غیرفعال است',{exact:true}).waitFor();assert.equal(await telegramPage.getByRole('button',{name:'اتصال تلگرام من'}).count(),0);assert.equal(await telegramPage.getByRole('button',{name:'ارسال پیام آزمایشی'}).count(),0);assert.equal(telegramChecks,1);await telegramPage.close();
 for(const width of [320,375,390,430,1366]){
  const page=await browser.newPage({viewport:{width,height:900},isMobile:width<768,hasTouch:width<768,reducedMotion:'reduce'});
  const requests=[],errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const version=title=>({title,date:'2026-12-06',start:'10:00',end:'11:00'});
  let status={configured:true,connected:true,status:'connected',accountEmail:'synthetic-calendar@example.test',
   syncMode:'two_way',syncEnabled:true,exportCalendarId:'owner',calendars:[
    {id:'owner',summary:'تقویم اصلی',writable:true,primary:true,selectedImport:true},
    {id:'reader',summary:'تقویم فقط‌خواندنی',writable:false,selectedImport:false}],
   conflicts:['local','remote'].map(mappingId=>({mappingId,local:version('نسخهٔ روزاما'),remote:version('نسخهٔ گوگل')}))};
  await page.route('**/api/google-calendar/**',async route=>{
   const action=new URL(route.request().url()).pathname.split('/').at(-1);
   if(route.request().method()==='POST'){
    const body=route.request().postDataJSON();
    requests.push({action,body});
    if(action==='sync')status={...status,conflicts:status.conflicts.filter(c=>c.mappingId!==body.mappingId)};
    if(action==='disconnect')status={configured:true,connected:false};
   }
   await route.fulfill({json:{...status,ok:true,revoked:true}});
  });
  await page.goto(url);
  const card=page.locator('.gcal-settings');
  await card.getByRole('combobox',{name:'نوع همگام‌سازی'}).waitFor();
  for(const requiredLabel of ['حساب گوگل متصل‌شده','آخرین همگام‌سازی','همگام‌سازی اکنون','قطع اتصال']){
   assert.ok(await card.getByText(requiredLabel).count()>=1,`Missing required Persian label: ${requiredLabel}`);
  }
  assert.equal(await card.locator('.gcal-conflict-versions bdi[dir=ltr]').filter({hasText:'10:00–11:00'}).count(),4);
  const destination=card.getByRole('combobox',{name:'تقویم مقصد ارسال'});
  assert.equal(await destination.locator('option[value=reader]').count(),0);
  assert.equal(await destination.inputValue(),'owner');
  assert.equal(await card.getByRole('checkbox',{name:/تقویم فقط‌خواندنی/}).count(),1);
  for(const theme of themes){
   for(const appearance of ['normal','glass']){
    await page.evaluate(({theme,appearance})=>Object.assign(document.documentElement.dataset,{theme,appearance}),{theme,appearance});
    const geometry=await card.evaluate(el=>({page:document.documentElement.scrollWidth,viewport:innerWidth,card:el.scrollWidth,client:el.clientWidth}));
    assert.ok(geometry.page<=geometry.viewport+1&&geometry.card<=geometry.client+1,`${theme}/${appearance} overflow at ${width}px`);
    if(shots&&width===390)await card.screenshot({path:`${shots}/390-${theme}-${appearance}.png`});
   }
  }
  if(shots&&width===1366)await card.screenshot({path:shots+'/1366-light-glass.png'});
  await card.getByRole('button',{name:'نگه‌داشتن نسخهٔ روزاما'}).first().click();
  await card.getByRole('button',{name:'نگه‌داشتن نسخهٔ روزاما'}).nth(1).waitFor({state:'detached'});
  await card.getByRole('button',{name:'نگه‌داشتن نسخهٔ گوگل'}).click();
  await card.getByRole('region',{name:'تداخل‌های همگام‌سازی'}).waitFor({state:'hidden'});
  assert.deepEqual(requests.map(r=>r.body.resolution),['keep_local','keep_google']);
  const disconnect=card.getByRole('button',{name:'قطع اتصال',exact:true});
  await disconnect.click();
  const dialog=page.getByRole('alertdialog',{name:'قطع اتصال تقویم گوگل'});
  assert.equal(await dialog.getByRole('radio',{name:/نگه‌داشتن/}).isChecked(),true);
  await dialog.getByRole('radio',{name:/حذف رویدادها/}).check();
  if(shots&&width===390)await dialog.screenshot({path:shots+'/390-disconnect.png'});
  await dialog.getByRole('button',{name:'انصراف'}).click();
  assert.equal(requests.length,2);
  await disconnect.click();
  await dialog.getByRole('radio',{name:width===320?/حذف رویدادها/:/نگه‌داشتن/}).check();
  await dialog.getByRole('button',{name:'تأیید قطع اتصال'}).click();
  await disconnect.waitFor({state:'hidden'});
  assert.ok(await card.getByRole('button',{name:'اتصال به گوگل کلندر'}).isVisible(),'Disconnected state must render connect button');
  assert.deepEqual(requests.at(-1),{action:'disconnect',body:{confirm:true,importedEventsAction:width===320?'delete':'keep'}});
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log('PASS: Google Calendar settings at 5 widths, 12 themes × 2 appearances, conflict choices and both disconnect actions');
}finally{
 await browser?.close();
 await new Promise(resolve=>server.close(resolve));
}
