import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {unstable_dev} from 'wrangler';

const root=fileURLToPath(new URL('../',import.meta.url));
const stage=JSON.parse(readFileSync(join(root,'deployment/wrangler.staging.json'),'utf8'));
const dir=mkdtempSync(join(tmpdir(),'rooz-built-worker-'));
const config=join(dir,'wrangler.json');
const entry=join(root,'dist/server/index.js');
const revision='a'.repeat(40);
writeFileSync(config,JSON.stringify({
 name:'rooz-release-fixture',main:entry,compatibility_date:stage.compatibility_date,
 compatibility_flags:stage.compatibility_flags,
 vars:{...stage.vars,ROOZ_RELEASE_SHA:revision},
 d1_databases:[{binding:'DB',database_name:'rooz-release-fixture',database_id:'00000000-0000-4000-8000-000000000000'}],
 assets:{directory:join(root,'dist/client')},
}));
let server;
try{
 server=await unstable_dev(entry,{config,ip:'127.0.0.1',port:0,local:true,persist:false,
  logLevel:'error',experimental:{disableDevRegistry:true,disableExperimentalWarning:true,forceLocal:true}});
 const origin=`http://127.0.0.1:${server.port}`;
 const health=await fetch(origin+'/health');
 assert.equal(health.status,503);
 assert.equal(health.headers.get('cache-control'),'no-store');
 const readiness=await health.json();
 assert.equal(readiness.code,'STAGING_MIGRATION_REQUIRED');
 assert.equal(readiness.revision,revision);
 assert.equal(readiness.accountDeletion,false);
 const exp=await fetch(origin+'/api/account/export',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'});
 assert.equal(exp.status,401);
 assert.match(exp.headers.get('cache-control'),/no-store/);
 const page=await fetch(origin+'/data-deletion');
 assert.equal(page.status,200);
 assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
 for(const lang of ['en','fa']){
  const entry=await fetch(origin+'/?lang='+lang);
  assert.equal(entry.status,200);
  const landing=await entry.text(),markup=landing.match(/href="(\/account\?mode=register[^"]*)"/)?.[1];
  assert.ok(markup,'guest page must contain the registration link');
  const accountUrl=new URL(markup.replaceAll('&amp;','&'),origin);
  assert.equal(accountUrl.searchParams.get('lang'),lang==='en'?'en':null);
  const destination=await fetch(accountUrl);assert.equal(destination.status,200);
  const rendered=await destination.text();
  assert.ok(rendered.includes('<html lang="'+lang+'" dir="'+(lang==='en'?'ltr':'rtl')+'">'));
  assert.ok(rendered.includes(lang==='en'?'Prefer not to say':'ترجیح می‌دهم نگویم'));
 }
 console.log('Built Staging Worker responds in local workerd with isolated D1, readiness, privacy and security headers.');
}finally{
 try{await server?.stop()}finally{rmSync(dir,{recursive:true,force:true})}
}
