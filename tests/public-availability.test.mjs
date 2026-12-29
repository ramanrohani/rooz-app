import assert from 'node:assert/strict';
import {test} from 'node:test';
import {publicPage} from './helpers/public-pages.mjs';

const origin='https://therealraman.shop',sha='a'.repeat(40);
const normal={APP_ENV:'staging',APP_ORIGIN:origin,AUTH_MODE:'multiuser'};
const deferred={...normal,ROOZ_RELEASE_SHA:sha,STAGING_GOOGLE_DISABLED:'true',STAGING_TELEGRAM_DISABLED:'true',STAGING_GOOGLE_DISABLED_APPROVED_SHA:sha,STAGING_TELEGRAM_DISABLED_APPROVED_SHA:sha};
const configured={...normal,TELEGRAM_BOT_TOKEN:'test-token',GOOGLE_CLIENT_ID:'test-id',GOOGLE_CLIENT_SECRET:'test-secret',GOOGLE_REDIRECT_URI:origin+'/api/google-calendar/callback'};
const page=(path,lang,env)=>publicPage(new Request(origin+path+'?lang='+lang),env,path).text();

for(const lang of ['fa','en'])test('availability and unverified contact stay truthful ('+lang+')',async()=>{
 const inactive=lang==='fa'?'یادآوری تلگرام در این محیط در دسترس نیست':'Telegram reminders are unavailable in this environment';
 const active=lang==='fa'?'در صورت فعال بودن سرویس، با اتصال اختیاری ربات':'Where the service is enabled, opt in to the bot';
 const notice=lang==='fa'?'وضعیت اتصال‌ها در این محیط':'Integration availability in this environment';
 for(const env of [normal,deferred,{...deferred,TELEGRAM_BOT_TOKEN:'invalid-mode-token',GOOGLE_CLIENT_ID:'invalid'}]){
  const landing=await page('/',lang,env);
  assert.ok(landing.includes(inactive));
  assert.ok(!landing.includes(active));
  const support=await page('/support',lang,env);
  assert.ok(support.includes(notice));
  assert.ok(support.includes(lang==='fa'?'تلگرام و Google Calendar در این محیط در دسترس نیست':'Telegram and Google Calendar: unavailable in this environment'));
  assert.ok(!support.includes('mailto:'));
  assert.ok(support.includes('support@roozama.ir'));
  assert.ok(support.includes(lang==='fa'?'فقط پس از تأیید دریافت پیام':'unless delivery has been confirmed'));
 }
 const landing=await page('/',lang,configured),support=await page('/support',lang,configured);
 assert.ok(landing.includes(active));
 assert.ok(!landing.includes(inactive));
 assert.ok(!support.includes(notice));
 assert.ok(!support.includes('mailto:'));
 assert.ok((await page('/support',lang,{...configured,SUPPORT_EMAIL:'support@example.test'})).includes('mailto:support@example.test'));
});
