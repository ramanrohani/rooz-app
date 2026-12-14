import assert from 'node:assert/strict';
import {test} from 'node:test';
import {publicPage} from '../lib/public-pages.ts';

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
 assert.ok(withoutEmail.includes('has not yet approved a public support email channel'));
});
