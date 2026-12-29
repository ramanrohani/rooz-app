import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {publicPage} from './helpers/public-pages.mjs';
import {accountPage,accountScript} from '../lib/multiuser-pages.ts';

// All requests are intercepted. No credentials, accounts, mail delivery or external services.
test('guest language is preserved through account navigation, validation and generic replies',async t=>{
 const wk=process.env.BROWSER==='webkit';
 const browser=await (wk?webkit:chromium).launch({headless:true,executablePath:wk?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH});
 try{
 for(const lang of ['en','fa']){
  await t.test(lang,async()=>{
   const page=await browser.newPage({viewport:{width:390,height:844}});
   const actions=[];const origin='https://guest.example.invalid';
   try{
    await page.route('**/*',async route=>{
     const req=route.request(),u=new URL(req.url());
     if(u.origin!==origin)throw Error('Unexpected network destination');
     let r;
     if(u.pathname==='/')r=publicPage(new Request(u),{APP_ENV:'staging',APP_ORIGIN:origin},'/');
     else if(u.pathname==='/account')r=accountPage(u.searchParams.get('mode')||'login',u.searchParams.get('lang')==='en'?'en':'fa');
     else if(u.pathname==='/multiuser-account.js')r=new Response(accountScript,{headers:{'Content-Type':'text/javascript'}});
     else if(u.pathname.startsWith('/api/auth/')){actions.push(u.pathname);const login=u.pathname==='/api/auth/login';r=Response.json(login?{error:'ایمیل یا رمز معتبر نیست یا حساب تأیید نشده است.'}:{message:'اگر حساب واجد شرایط باشد، ایمیل ارسال می‌شود.'},{status:login?401:200});}
     else{await route.fulfill({status:404,body:''});return}
     await route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:await r.text()});
    });
    await page.goto(origin+'/?lang='+lang);
    await page.locator('a[href*="mode=register"]').first().click();
    const en=lang==='en',wizard=page.locator('#wizard-submit');
    await page.waitForFunction(({h})=>document.querySelector('#heading')?.textContent===h,{h:en?'Create an account':'ساخت حساب جدید'});
    assert.equal(await page.locator('html').getAttribute('lang'),lang);assert.equal(await page.locator('html').getAttribute('dir'),en?'ltr':'rtl');
    assert.equal(await page.locator('#signup-gender option[value=undisclosed]').textContent(),en?'Prefer not to say':'ترجیح می‌دهم نگویم');
    await wizard.click();assert.equal(await page.locator('#status').textContent(),en?'Enter a valid email address.':'لطفاً یک نشانی ایمیل معتبر وارد کن.');
    assert.equal(actions.length,0);
    await page.locator('a[data-tab=login]').click();
    await page.waitForFunction(h=>document.querySelector('#heading')?.textContent===h,en?'Welcome back':'خوش برگشتی');
    await page.locator('#email').fill('synthetic@example.invalid');await page.locator('#password').fill('not-a-real-password');
    await page.locator('#submit').click();
    const expected=en?'The email or password is incorrect, or the account has not been verified.':'ایمیل یا رمز معتبر نیست یا حساب تأیید نشده است.';
    await page.waitForFunction(e=>document.querySelector('#status').textContent===e,expected);
    await page.locator('#inline-forgot').click();await page.locator('#email').fill('synthetic@example.invalid');await page.locator('#submit').click();
    const neutral=en?'If the account is eligible, an email will be sent.':'اگر حساب واجد شرایط باشد، ایمیل ارسال می‌شود.';
    await page.waitForFunction(e=>document.querySelector('#status').textContent===e,neutral);
    assert.deepEqual(actions,['/api/auth/login','/api/auth/forgot']);
    if(en)assert.equal(new URL(page.url()).searchParams.get('lang'),'en');
   }finally{await page.close()}
  });
 }
 }finally{await browser.close()}
});
