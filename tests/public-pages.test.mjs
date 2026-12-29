import assert from 'node:assert/strict';
import {test} from 'node:test';
import {publicPage} from './helpers/public-pages.mjs';

test('staging public pages and language navigation',async()=>{
 for(const path of ['/','/privacy','/terms','/support','/data-deletion']){
  for(const lang of ['fa','en']){
   const response=publicPage(new Request(`https://therealraman.shop${path}?lang=${lang}`),{APP_ENV:'staging',APP_ORIGIN:'https://therealraman.shop'},path);
   const html=await response.text();
   assert.equal(response.status,200);
   assert.match(response.headers.get('content-type'),/text\/html/);
   assert.equal(response.headers.get('x-robots-tag'),'noindex, nofollow');
   assert.ok(html.includes('<meta name="robots" content="noindex,nofollow">'));
   if(path==='/'){
    assert.match(response.headers.get('cache-control'),/no-store/);
    assert.equal(response.headers.get('vary'),'Cookie');
   }else assert.match(response.headers.get('cache-control'),/public/);
   assert.ok(html.includes(`<html lang="${lang}" dir="${lang==='fa'?'rtl':'ltr'}">`));
   assert.ok(html.includes('/account?mode=login'));
   assert.ok(html.includes('/account?mode=register'));
   for(const link of ['/privacy','/terms','/support','/data-deletion'])assert.ok(html.includes(`href="${link}${lang==='en'?'?lang=en':''}"`));
   assert.ok(html.includes('hreflang="fa"'));
   assert.ok(html.includes('hreflang="en"'));
   const expectedCanonical=`https://therealraman.shop${path}${lang==='en'?'?lang=en':''}`;
   assert.ok(html.includes(`rel="canonical" href="${expectedCanonical}"`));
   assert.ok(html.includes(`property="og:url" content="${expectedCanonical}"`));
  }
 }
});

test('future domain is configurable and indexable outside staging',async()=>{
 const response=publicPage(
  new Request('https://therealraman.shop/privacy?lang=en'),
  {APP_ENV:'production',APP_ORIGIN:'https://roozama.ir',PUBLIC_ORIGIN:'https://roozama.ir'},
  '/privacy',
 );
 const html=await response.text();
 assert.equal(response.headers.get('x-robots-tag'),null);
 assert.ok(html.includes('<meta name="robots" content="index,follow">'));
 assert.match(html,/rel="canonical" href="https:\/\/roozama\.ir\/privacy\?lang=en"/);
 assert.match(html,/property="og:url" content="https:\/\/roozama\.ir\/privacy\?lang=en"/);
});

test('privacy disclosures match actual Google OAuth, offline, cookie, analytics and cycle behavior',async()=>{
 for(const lang of ['fa','en']){
  const response=publicPage(
   new Request(`https://roozama.ir/privacy?lang=${lang}`),
   {APP_ENV:'staging',APP_ORIGIN:'https://therealraman.shop',PUBLIC_ORIGIN:'https://roozama.ir'},
   '/privacy',
  );
  const html=await response.text();
  const scopes=new Set(Array.from(html.matchAll(/<code>([^<]+)<\/code>/g),match=>match[1]));
  assert.ok(scopes.has('https://www.googleapis.com/auth/calendar.calendarlist.readonly'));
  assert.ok(scopes.has('https://www.googleapis.com/auth/calendar.events'));
  const destinations=new Set(Array.from(html.matchAll(/<a\s+href="([^"]+)"/g),match=>match[1]));
  assert.ok(destinations.has('https://developers.google.com/terms/api-services-user-data-policy'));
  assert.ok(destinations.has('https://myaccount.google.com/permissions'));
  assert.ok(html.includes('Limited Use'));
  assert.ok(html.includes('AES-256-GCM'));
  assert.ok(html.includes('IndexedDB'));
  assert.ok(html.includes('__Host-rooz_staging'));
  assert.ok(html.includes('__Host-rooz_local'));
  assert.ok(html.includes('Sec-GPC'));
  assert.ok(html.includes('DNT'));
 }
});

test('optional support email renders safely when configured and falls back cleanly when unset',async()=>{
 const withEmail=await publicPage(
  new Request('https://roozama.ir/support?lang=en'),
  {APP_ENV:'staging',APP_ORIGIN:'https://therealraman.shop',SUPPORT_EMAIL:'support@roozama.ir'},
  '/support',
 ).text();
 assert.ok(withEmail.includes('href="mailto:support@roozama.ir"'));

 const withoutEmail=await publicPage(
  new Request('https://roozama.ir/support?lang=en'),
  {APP_ENV:'staging',APP_ORIGIN:'https://therealraman.shop'},
  '/support',
 ).text();
 assert.ok(!withoutEmail.includes('mailto:'));
 assert.ok(withoutEmail.includes('Delivery to the selected support address is not verified yet'));
 const fa=await publicPage(new Request('https://roozama.ir/support?lang=fa'),{APP_ENV:'staging',APP_ORIGIN:'https://therealraman.shop'},'/support').text();
 assert.ok(fa.includes('دریافت پیام در نشانی انتخاب‌شده هنوز تأیید نشده است.'));
 assert.ok(!fa.includes('mailto:'));
});


test('bilingual legal pages distinguish Google data, retained copies, rights and acceptable use',async()=>{
 for(const lang of ['fa','en']){
  const env={APP_ENV:'staging',APP_ORIGIN:'https://therealraman.shop',SUPPORT_EMAIL:'support@example.test'};
  const get=async path=>publicPage(new Request(`https://therealraman.shop${path}?lang=${lang}`),env,path).text();
  const privacy=await get('/privacy');
  for(const heading of lang==='fa'
   ?['داده‌های دریافتی و ذخیره‌شده از گوگل','دریافت‌کنندگان و خدمات متصل','حفاظت و کنترل دسترسی','قطع دسترسی، نگهداری کپی و تغییر کاربرد','انتخاب‌ها، درخواست‌های حریم خصوصی و تغییر سیاست']
   :['Google data accessed and stored','Recipients and connected services','Protection and access controls','Revocation, retained copies and changes in use','Privacy choices, requests and policy changes']){
    assert.ok(privacy.includes(heading),heading);
  }
  assert.ok(privacy.includes('ETag'));
  assert.ok(privacy.includes(lang==='fa'?'عنوان و ساعت رویدادهای واردشده از گوگل':'event titles and times from Google Calendar'));
  assert.ok(privacy.includes(lang==='fa'?'آن را در حساب ذخیره نمی‌کنیم':'we do not save it to the account'));
  const destinations=new Set(Array.from(privacy.matchAll(/<a\s+href="([^"]+)"/g),match=>match[1]));
  assert.ok(destinations.has('https://myaccount.google.com/permissions'));
  assert.ok(privacy.includes('Limited Use'));
  const terms=await get('/terms');
  for(const heading of lang==='fa'?['استفاده مجاز و ممنوع','مالکیت نرم‌افزار و محتوای کاربر','تصمیم‌های باز پیش از انتشار عمومی']:['Acceptable use','Software and user content','Open decisions before public launch'])assert.ok(terms.includes(heading),heading);
  const deletion=await get('/data-deletion');
  assert.ok(deletion.includes(lang==='fa'?'حذف یا حفظ رویدادهای واردشده بدون حذف حساب':'Remove or retain imported events without deleting your account'));
  const support=await get('/support');
  assert.ok(support.includes(lang==='fa'?'درخواست حریم خصوصی و دسترسی به داده‌ها':'Privacy and data access requests'));
  assert.ok(support.includes('mailto:support@example.test'));
 }
});


test('owner-approved launch decisions are bilingual and remain draft pending enforcement',async()=>{
 for(const lang of ['fa','en']){
  const env={APP_ENV:'staging',APP_ORIGIN:'https://therealraman.shop'};
  const get=async path=>publicPage(new Request(`https://therealraman.shop${path}?lang=${lang}`),env,path).text();
  const terms=await get('/terms');
  for(const heading of lang==='fa'?['شرایط سنی و محدوده ارائه','هزینه و امکانات آینده','تغییر شرایط و تاریخ اجرا','رسیدگی به اختلاف']:['Eligibility and intended market','Pricing and future features','Changes and effective date','Dispute resolution'])assert.ok(terms.includes(heading),heading);
  assert.ok(terms.includes(lang==='fa'?'۱۸ سال':'18 or older'));
  assert.ok(terms.includes(lang==='fa'?'پیش‌نویس':'draft'));
  const privacy=await get('/privacy');
  assert.ok(privacy.includes(lang==='fa'?'سن کاربران و رضایت پردازش داده حساس':'Age eligibility and sensitive-data consent'));
  assert.ok(privacy.includes(lang==='fa'?'دسترسی محدود کارکنان و مدیران':'Limited staff and administrator access'));
  assert.ok((await get('/support')).includes('support@roozama.ir'));
 }
});

test('support contact keeps established address grammar and rejects oversized or ambiguous addresses',async()=>{
 const render=async email=>publicPage(new Request('https://therealraman.shop/support?lang=en'),{APP_ENV:'staging',APP_ORIGIN:'https://therealraman.shop',SUPPORT_EMAIL:email},'/support').text();
 for(const email of ['a@b.c.','a@.b.c','a@b..',' support@example.test ']){
  assert.ok((await render(email)).includes(`href="mailto:${email.trim()}"`),email);
 }
 assert.ok((await render('a&b@example.test')).includes('href="mailto:a&amp;b@example.test"'));
 for(const email of ['a@.b','a@b.','a@@b.c','a b@c.d','a@b\tc.d','a@'+'b'.repeat(100000)+'.c']){
  assert.ok(!(await render(email)).includes('mailto:'),'invalid or oversized address must not produce a mailto link');
 }
});
