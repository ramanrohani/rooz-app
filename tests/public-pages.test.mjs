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
  }
 }
});

test('future domain is configurable',async()=>{
 const response=publicPage(new Request('https://therealraman.shop/privacy'),{APP_ENV:'staging',APP_ORIGIN:'https://therealraman.shop',PUBLIC_ORIGIN:'https://roozama.ir'},'/privacy');
 assert.match(await response.text(),/rel="canonical" href="https:\/\/roozama.ir\/privacy"/);
});
