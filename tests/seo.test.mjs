import assert from 'node:assert/strict';
import {test} from 'node:test';
import {publicPage} from '../lib/public-pages.ts';
import {discoveryResponse, pageSeo, publicPaths} from '../lib/seo.ts';

const staging = 'https://therealraman.shop';
const production = 'https://roozama.ir';
const launch = {
 APP_ENV:'production', AUTH_MODE:'multiuser', APP_ORIGIN:production,
 SEO_INDEXING:'enabled', GOOGLE_SITE_VERIFICATION:'site_token',
};

test('staging and invalid production configurations fail closed on every public page', async()=>{
 const cases = [
  [staging, {...launch, APP_ENV:'staging'}],
  [staging, launch],
  [production, {...launch, SEO_INDEXING:'true'}],
  [production, {...launch, APP_ORIGIN:staging}],
  [production, {...launch, AUTH_MODE:'internal'}],
  [production, {}],
  ['http://roozama.ir', launch],
  ['https://www.roozama.ir', launch],
 ];
 for(const [origin,env] of cases){
  const robots=await discoveryResponse(new Request(origin+'/robots.txt'),env).text();
  assert.match(robots,/Allow: \//);
  assert.doesNotMatch(robots,/Sitemap:/);
  assert.equal(discoveryResponse(new Request(origin+'/sitemap.xml'),env).status,404);
  for(const path of publicPaths){
   const response=publicPage(new Request(origin+path),env,path);
   const html=await response.text();
   assert.match(response.headers.get('x-robots-tag'),/^noindex/);
   assert.match(html,/name="robots" content="noindex, follow"/);
   assert.doesNotMatch(html,/google-site-verification/);
  }
 }
});

test('production SEO policy advertises only the two homepage language URLs', async()=>{
 const robots=await discoveryResponse(new Request(production+'/robots.txt'),launch).text();
 assert.match(robots,/Sitemap: https:\/\/roozama\.ir\/sitemap\.xml/);
 const sitemap=discoveryResponse(new Request(production+'/sitemap.xml'),launch);
 assert.equal(sitemap.status,200);
 assert.match(sitemap.headers.get('content-type'),/^application\/xml/);
 const xml=await sitemap.text();
 assert.match(xml,/<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
 assert.deepEqual([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(([,loc])=>loc),
  [production+'/',production+'/?lang=en']);
 for(const path of publicPaths.slice(1)){
  assert.match(pageSeo(new URL(production+path),launch,path,'fa').robots,/noindex/);
 }
 assert.equal(await discoveryResponse(new Request(production+'/sitemap.xml',{method:'HEAD'}),launch).text(),'');
 assert.equal(discoveryResponse(new Request(production+'/robots.txt',{method:'POST'}),launch).status,405);
});

test('initial homepage HTML has unique metadata, canonical variants, social image and JSON-LD', async()=>{
 for(const lang of ['fa','en']){
  const url=production+'/?utm_source=example&lang='+lang;
  const response=publicPage(new Request(url),launch,'/');
  assert.equal(response.status,200);
  assert.equal(response.headers.get('x-robots-tag'),'index, follow');
  assert.match(response.headers.get('cache-control'),/no-store/);
  assert.equal(response.headers.get('cloudflare-cdn-cache-control'),'no-store');
  const html=await response.text();
  const canonical=production+'/'+(lang==='en'?'?lang=en':'');
  assert.ok(html.includes('rel="canonical" href="'+canonical+'"'));
  assert.ok(html.includes('property="og:url" content="'+canonical+'"'));
  assert.ok(html.includes('name="twitter:image" content="'+production+'/icons/icon-512.png"'));
  assert.match(html,/name="google-site-verification" content="site_token"/);
  assert.equal((html.match(/<title>/g)||[]).length,1);
  assert.equal((html.match(/<h1>/g)||[]).length,1);
  assert.ok(html.includes(lang==='fa'?'تقویم شمسی آنلاین':'Make room for your days'));
  assert.doesNotMatch(html,/utm_source/);
  const json=JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1]);
  assert.equal(json['@context'],'https://schema.org');
  assert.deepEqual(json['@graph'].map(node=>node['@type']),['Organization','WebSite','WebApplication']);
  assert.ok(json['@graph'].every(node=>node.url===production+'/'));
  assert.doesNotMatch(JSON.stringify(json),/"(rating|offers|review)"/i);
 }
 assert.equal(pageSeo(new URL(production),{...launch,GOOGLE_SITE_VERIFICATION:'<invalid>'},'/','fa').verification,undefined);
});
