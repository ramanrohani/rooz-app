import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
const temp=mkdtempSync(tmpdir()+'/rooz-config-');
try{
 const baseline=JSON.parse(readFileSync('deployment/wrangler.staging.json','utf8'));
 writeFileSync(temp+'/check-staging.mjs',readFileSync('deployment/check-staging.mjs'));
 const check=config=>{
  writeFileSync(temp+'/wrangler.staging.json',JSON.stringify(config));
  const result=spawnSync(process.execPath,[temp+'/check-staging.mjs'],{encoding:'utf8'});
  assert.ifError(result.error);return result.status;
 };
 assert.equal(check(baseline),0);
 const mutations=[
  c=>c.keep_vars=true,
  c=>delete c.secrets,
  c=>c.secrets.required=['RESEND_API_KEY'],
  c=>c.secrets.required=['MAIL_API_KEY'],
  c=>c.secrets.required=c.secrets.required.filter(name=>name!=='GOOGLE_TOKEN_ENCRYPTION_KEY'),
  c=>c.observability.logs.invocation_logs=true,
  c=>c.observability.redact_query_string=false,
  c=>c.observability.traces.enabled=true,
  c=>c.triggers.crons=[],
  c=>c.vars.RESEND_API_KEY='synthetic-test-value',
  c=>c.vars.MAIL_API_KEY='synthetic-test-value',
  c=>c.name='rooz-together',
  c=>c.routes=[{pattern:'therealraman.shop',custom_domain:true}],
  c=>c.routes=[{pattern:'raman.life',custom_domain:true}],
  c=>c.routes=[{pattern:'*.therealraman.shop',custom_domain:false}],
  c=>c.routes=[],
  c=>c.domains=[{pattern:'therealraman.shop'}],
  c=>c.services=[{binding:'UNAPPROVED',service:'other-worker'}],
  c=>c.route='raman.life/*',
  c=>c.env={production:{name:'rooz-together'}},
  c=>c.vars.APP_ORIGIN='https://raman.life',
  c=>c.vars.GOOGLE_REDIRECT_URI='https://example.test/api/google-calendar/callback',
  c=>c.vars.APP_ENV='production',
  c=>c.d1_databases[0].database_id='00000000-0000-0000-0000-000000000000',
  c=>c.d1_databases[0].binding='OTHER',
  c=>c.d1_databases[0].database_name='rooz',
  c=>c.d1_databases[0].migrations_dir='../migrations',
  c=>c.r2_buckets=[{binding:'BUCKET',bucket_name:'rooz'}],
 ];
 for(const mutate of mutations){const config=structuredClone(baseline);mutate(config);assert.notEqual(check(config),0)}
 console.log('PASS: approved staging configuration and '+mutations.length+' unsafe domain/Worker/D1/secret mutations rejected');
}finally{rmSync(temp,{recursive:true,force:true})}
