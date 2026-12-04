import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {publicPage} from '../lib/public-pages.ts';

const worker=readFileSync('worker/index.ts','utf8');
assert.match(worker,/if\(path==='\/'\)\{\s*const user=await currentUser\([\s\S]*?if\(!user\)return publicPage\(request,multi,path\);\s*if\(await needsOnboarding\(multi,user.id\)\)return Response.redirect\(new URL\('\/onboarding'/);
assert.match(worker,/\['\/privacy','\/terms','\/support','\/data-deletion'\].*publicPage/);
for(const lang of ['fa','en']){
 const page=publicPage(new Request(`https://therealraman.shop/?lang=${lang}`),{APP_ENV:'staging',APP_ORIGIN:'https://therealraman.shop'},'/');
 const html=await page.text();
 assert.equal(page.status,200);
 assert.match(html,/href="\/account\?mode=login"/);
 assert.match(html,/href="\/account\?mode=register"/);
 assert.ok(html.includes(`lang="${lang}" dir="${lang==='fa'?'rtl':'ltr'}"`));
 assert.match(html,/id="features"/);
 assert.match(html,/id="modes"/);
 assert.ok(!html.includes('Google Calendar'));
}
console.log('PASS: guest route and bilingual landing with current auth links');
