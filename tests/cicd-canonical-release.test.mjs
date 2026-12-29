import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {REPO,REPO_ID,BRANCH,ACCOUNT,TARGETS,canonical,digest} from '../deployment/release/policy.mjs';
import {verifyCanonicalContext,verifyCanonicalReceipt,verifyCanonicalPrior,verifyCanonicalTopology,verifyCanonicalPreserved,verifyCanonicalHealth,verifyCanonicalTelegram,scopeHash,SHA_VARS,SCOPE_SHA256,ROLES} from '../deployment/release/canonical-release-policy.mjs';
import {verifyCanonicalSignedRecord,verifyCanonicalApproval,verifyProtectedEnvironmentReceipt,selectCanonicalRecordMode,verifyCanonicalPolicyDispatch,ENV_RECEIPT_SIGNER_SHA256,canonicalUploadConfig,runCanonicalRelease} from '../deployment/release/canonical-release-control.mjs';
import {releaseWorkflowFiles,verifyCanonicalActionlintRun} from '../deployment/release/control.mjs';
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const sha='a'.repeat(40),old='b'.repeat(40),hash='c'.repeat(64),now=Date.now(),clone=structuredClone;
function fixture(){
 const r={format:'rooz-release/canonical-deferred/v1',controlRepo:REPO,controlSha:sha,sourceRepo:REPO,sourceSha:sha,target:'staging',action:'release',account:ACCOUNT,hostname:TARGETS.staging.host,workerName:'rooz-staging-fresh-abc0',workerId:'1'.repeat(32),databaseIds:Object.fromEntries(ROLES.map((x,i)=>[x,uuid(i+1)])),issuedAt:new Date(now-1000).toISOString(),expiresAt:new Date(now+10000).toISOString(),previousDeployment:uuid(4),previousVersion:uuid(5),reviewedRollbackVersion:uuid(5),previousSourceSha:old,buildRunId:1,buildAttempt:1,artifactId:2,normalHealthReady:false,externalProofRequired:true};
 for(const k of ['archiveSha256','artifactSha256','lockfileSha256','schemaSha256','recoveryManifestSha256','terminalDeletionWitnessSha256','exclusiveWriterProofSha256','oldWorkerBotProofSha256','unrelatedWorkerProofSha256','routeSha256','activeBindingSha256','retainedKeyringProofSha256','checkpointProofSha256','rollbackPlanSha256','escrowScrubProofSha256'])r[k]=hash;
 for(const k of ['schemaCompatible','nonDestructive','offlineRestoreVerified','retainedKeyringVerified','checkpointVerified','ownerApprovedExactScope','noMigration','oldWorkerBotPreserved','productionUntouched','googleDeferred','telegramDeferred','exclusiveWriterVerified','preserveOldDbAndKeys','encryptedExportKeyRecovered','deletionKeysRecovered'])r[k]=true;
 r.backup=Object.fromEntries(ROLES.map((role,i)=>[role,{databaseId:r.databaseIds[role],timeTravelBookmark:'1234-abcd',capturedAt:new Date(now-3000).toISOString(),retainedVersionSha256:('e'+i).repeat(32),restoreMethod:'off-provider-immutable-reread-age-decrypt-offline-sqlite',cipherSha256:('f'+i).repeat(32),restoredCipherSha256:('f'+i).repeat(32),inventorySha256:hash,restoredInventorySha256:hash,integrity:'ok',foreignKeyViolations:0,restoredAt:new Date(now-2000).toISOString()}]));
 const plain={APP_ORIGIN:'https://'+r.hostname,APP_ENV:'staging',AUTH_MODE:'multiuser',ACCOUNT_DELETION_ENABLED:'true',ACCOUNT_DELETION_DEDICATED_CRON:'true',STAGING_GOOGLE_DISABLED:'true',STAGING_TELEGRAM_DISABLED:'true',MAIL_FROM:'Rooz <no-reply@therealraman.shop>',...Object.fromEntries(SHA_VARS.map(x=>[x,old]))};
 const b=[...Object.entries(plain).map(([name,text])=>({name,text,type:'plain_text'})),...Object.entries(r.databaseIds).map(([name,id])=>({name,id,type:'d1'})),...['ADMIN_TOTP_KEY','DELETION_LEDGER_DATA_KEYS','DELETION_LEDGER_ENCRYPTION_KEY','GOOGLE_TOKEN_ENCRYPTION_KEY','MAIL_API_KEY','PUSH_ENCRYPTION_KEY'].map(name=>({name,type:'secret_text'})),{name:'ASSETS',type:'assets'}];
 const v={id:r.previousVersion,resources:{bindings:b,script:{handlers:['fetch','scheduled']},script_runtime:{compatibility_date:'2026-05-15',compatibility_flags:['nodejs_compat'],usage_model:'standard',assets:{base_path:'/',serve_directly:false,raw_run_worker_first:true,html_handling:'none',not_found_handling:'none'}}}};
 const s={worker:{id:r.workerId,name:r.workerName,references:{domains:[{hostname:r.hostname}]}},domain:{service:r.workerName,hostname:r.hostname,environment:'production',zone_id:TARGETS.staging.zone},subdomain:{enabled:false,previews_enabled:false},builds:[],routes:[{pattern:'https://'+r.hostname+'/api/telegram/webhook',script:TARGETS.staging.name}],schedules:[{cron:'* * * * *'},{cron:'*/2 * * * *'}],active:{id:r.previousDeployment,versions:[{version_id:v.id,percentage:100}]},version:v,versions:[{id:v.id}]};
 r.routeSha256=digest(canonical(s.routes));r.activeBindingSha256=digest(canonical(Object.fromEntries(b.map(x=>[x.name,x]))));
 const c=clone(v);c.id=uuid(6);for(const binding of c.resources.bindings)if(SHA_VARS.includes(binding.name))binding.text=sha;
 return {r,s,c,pin:scopeHash(r)};
}
test('receipt must be signed, exact scoped, time-limited and independently restored',()=>{
 const {r,pin}=fixture(),{privateKey,publicKey}=generateKeyPairSync('ed25519');
 const envelope={record:r,signature:sign(null,Buffer.from(canonical(r)),privateKey).toString('base64')};
 const pem=publicKey.export({type:'spki',format:'pem'});assert.equal(verifyCanonicalSignedRecord(JSON.stringify(envelope),pem,sha,now,pin).sourceSha,sha);
 assert.notEqual(pin,SCOPE_SHA256);assert.throws(()=>verifyCanonicalReceipt(r,sha,now),/pin/);
 for(const mutate of [x=>x.format='rooz-release/v1',x=>x.target='production',x=>x.databaseIds.DB=uuid(99),x=>x.backup.DB.restoredCipherSha256='d'.repeat(64),x=>x.backup.DB.foreignKeyViolations=1,x=>x.backup.DB.restoreMethod='time-travel-only',x=>x.reviewedRollbackVersion=uuid(99),x=>{x.backup.DB.cipherSha256=x.backup.DELETION_LEDGER_DB.cipherSha256;x.backup.DB.restoredCipherSha256=x.backup.DB.cipherSha256;},x=>x.terminalDeletionWitnessSha256='',x=>x.normalHealthReady=true,x=>x.exclusiveWriterVerified=false,x=>x.sourceSha=old,x=>x.expiresAt=new Date(now-1).toISOString()]){
 const m=clone(r);mutate(m);assert.throws(()=>verifyCanonicalReceipt(m,sha,now,pin));}
 envelope.record.sourceSha=old;assert.throws(()=>verifyCanonicalSignedRecord(JSON.stringify(envelope),pem,sha,now,pin),/signature/);
});
test('manual first-attempt exact workflow and separate non-bypassable owner approval',()=>{
 const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:REPO,GITHUB_REPOSITORY_ID:REPO_ID,GITHUB_REF:'refs/heads/'+BRANCH,GITHUB_REF_PROTECTED:'true',GITHUB_SHA:sha,GITHUB_WORKFLOW_REF:REPO+'/.github/workflows/managed-release.yml@refs/heads/'+BRANCH,GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_RUN_ATTEMPT:'1',ROOZ_CANONICAL_RELEASES:'enabled'};
 verifyCanonicalContext(env);
 for(const o of [{GITHUB_EVENT_NAME:'push'},{GITHUB_RUN_ATTEMPT:'2'},{ROOZ_CANONICAL_RELEASES:'disabled'},{GITHUB_REF_PROTECTED:'false'}])assert.throws(()=>verifyCanonicalContext({...env,...o}));
 const owner={login:'ramanrohani',id:77896455},e={id:11,name:'staging-canonical',deployment_branch_policy:{custom_branch_policies:true},can_admins_bypass:false,protection_rules:[{type:'required_reviewers',reviewers:[{type:'User',reviewer:owner}]}]},policies=[{name:BRANCH,type:'branch'}],approved=[{state:'approved',user:owner,environments:[{id:11,name:e.name}]}];
 verifyCanonicalApproval(e,policies,approved);
 assert.throws(()=>verifyCanonicalApproval({...e,can_admins_bypass:true},policies,approved));assert.throws(()=>verifyCanonicalApproval(e,policies,[]));assert.throws(()=>verifyCanonicalApproval(e,[...policies,{name:'*',type:'branch'}],approved));
 // Real CLI entry point rejects untrusted context before reading secrets or contacting APIs.
 assert.throws(()=>execFileSync(process.execPath,['deployment/release/canonical-release-control.mjs','policy'],{env:{...env,GITHUB_EVENT_NAME:'push'},stdio:'pipe'}),e=>String(e.stderr).includes('canonical release needs explicit'));
});
test('canonical snapshots reject routes, public previews, cron, binding, secret and SHA drift',()=>{
 const {r,s,c}=fixture();verifyCanonicalPrior(r,s);verifyCanonicalPreserved(r,s.version,c);
 for(const mutate of [x=>x.routes[0].script=r.workerName,x=>x.routes.push(x.routes[0]),x=>x.subdomain.enabled=true,x=>x.schedules.pop(),x=>x.builds.push({}),x=>x.worker.id='2'.repeat(32),x=>x.version.resources.bindings.find(b=>b.name==='DB').id=uuid(99),x=>x.version.resources.bindings.push({name:'TELEGRAM_BOT_TOKEN',type:'secret_text'}),x=>x.version.resources.script_runtime.assets.raw_run_worker_first=false]){
 const m=clone(s);mutate(m);assert.throws(()=>verifyCanonicalPrior(r,m));}
 for(const mutate of [x=>x.resources.bindings.find(b=>b.name===SHA_VARS[1]).text=old,x=>x.resources.bindings.push({name:'EXTRA',type:'plain_text',text:'bad'}),x=>x.resources.bindings.find(b=>b.name==='APP_ENV').text='production']){
 const m=clone(c);mutate(m);assert.throws(()=>verifyCanonicalPreserved(r,s.version,m));}
 const conf=canonicalUploadConfig(r,'/tmp/test-dist');assert.deepEqual(conf.vars,Object.fromEntries(SHA_VARS.map(x=>[x,sha])));assert.equal(conf.keep_vars,true);assert.equal(conf.workers_dev,false);assert.equal(conf.assets.run_worker_first,true);for(const k of ['routes','triggers','migrations','secrets'])assert.ok(!(k in conf));
});
function healthFixture(r){return [{status:503,noStore:true,body:{status:'error',environment:'staging',revision:r.sourceSha,code:'STAGING_INTEGRATION_NOT_CONFIGURED',googleCalendar:false,cycleJournal:true,accountDeletion:true,feedback:true,feedbackStorage:true,accountDeletionEnabled:true,deletionLedgerReady:true}},{status:503,noStore:true,noIndex:true,body:{environment:'staging',revision:r.sourceSha,status:'limited-runtime-only',mode:'integration-deferred',code:'STAGING_GOOGLE_DEFERRED_RUNTIME_ONLY',runtimeReady:true,dedicatedDeletionReady:true,externalProofRequired:true,mailConfigured:true,adminConfigured:true,telegramDeferred:true,googleCalendar:false,normalHealthReady:false,telegramConfigured:false}}];}
test('503 never counts as generic healthy; both exact deferred states and deletion proof mandatory',()=>{
 const {r}=fixture(),h=healthFixture(r);verifyCanonicalHealth(r,...h);
 for(const mutate of [x=>x[0].status=200,x=>x[0].body.deletionLedgerReady=false,x=>x[1].body.dedicatedDeletionReady=false,x=>x[1].body.code='STAGING_LIMITED_READINESS_UNAVAILABLE',x=>x[1].body.externalProofRequired=false,x=>x[1].noIndex=false,x=>x[1].body.revision=old]){
 const m=clone(h);mutate(m);assert.throws(()=>verifyCanonicalHealth(r,...m));}
});
function mock(){const {r,s,c}=fixture();let state=clone(s),uploads=0,activations=0,checks=0;const io={inventory:async()=>clone(state),unrelatedDigest:async()=>r.unrelatedWorkerProofSha256,schemaDigest:async()=>r.schemaSha256,health:async()=>{},fence:async()=>{checks++;},upload:async()=>{uploads++;state.versions.unshift({id:c.id});return c.id;},version:async()=>clone(c),activate:async()=>{activations++;state.version=c;state.active={id:uuid(7),versions:[{version_id:c.id,percentage:100}]};return uuid(7);},delay:async()=>{}};return {r,io,stats:()=>({uploads,activations,checks})};}
test('orchestration confirms limited state without ever reporting normal health',async()=>{
 const {r,io,stats}=mock(),checked=[];io.health=async r=>checked.push(r.sourceSha);const report=await runCanonicalRelease(r,io);assert.deepEqual(checked,[old,sha]);assert.deepEqual(report,{health:'limited-runtime-verified',normalHealthReady:false,externalProofRequired:true});assert.deepEqual(stats(),{uploads:1,activations:1,checks:3});
});
test('schema, unrelated Worker, stale approval, unknown upload or post-activation health fail closed',async()=>{
 for(const bad of ['schema','unrelated','fence','candidate','newer','health']){
 const {r,io,stats}=mock();
 if(bad==='schema')io.schemaDigest=async()=>hash+'x';
 if(bad==='unrelated')io.unrelatedDigest=async()=>hash+'x';
 if(bad==='fence')io.fence=async()=>{throw Error('review drift');};
 if(bad==='candidate'){const orig=io.version;io.version=async()=>{const c=await orig();c.resources.bindings.find(b=>b.name===SHA_VARS[2]).text=old;return c;};}
 if(bad==='newer'){const orig=io.upload;io.upload=async()=>{await orig();return uuid(99);};}
 if(bad==='health')io.health=async r=>{if(r.sourceSha===sha)throw Error('health failed');};
 await assert.rejects(runCanonicalRelease(r,io));
 assert.equal(stats().activations,bad==='health'?1:0);assert.ok(stats().uploads<=1);
 }
});

test('legacy workflow and direct publisher cannot write while canonical mode is enabled; dry checks stay available',()=>{
 const y=readFileSync('.github/workflows/deploy-cloudflare.yml','utf8');
 assert.match(y,/if: inputs\.publish && vars\.ROOZ_CANONICAL_RELEASES == 'enabled'/);
 assert.match(y,/!inputs\.publish \|\| \(vars\.ROOZ_MANAGED_RELEASES != 'enabled' && vars\.ROOZ_CANONICAL_RELEASES != 'enabled'\)/);
 assert.match(y,/ROOZ_CANONICAL_RELEASES: \$\{\{ vars\.ROOZ_CANONICAL_RELEASES \}\}/);
 const env={ROOZ_CANONICAL_RELEASES:'enabled',ROOZ_PUBLISH_STAGING:'true'};
 assert.throws(()=>execFileSync(process.execPath,['deployment/deploy-staging.mjs'],{env,stdio:'pipe'}),e=>String(e.stderr).includes('Legacy Staging publication is disabled'));
 assert.throws(()=>execFileSync(process.execPath,['deployment/deploy-staging.mjs'],{env:{...env,ROOZ_PUBLISH_STAGING:'false'},stdio:'pipe'}),e=>String(e.stderr).includes('Use the verified GitHub Actions deployment workflow')&&!String(e.stderr).includes('Legacy Staging publication is disabled'));
});

test('protected environment receipt requires source-enrolled signer, exact digest, exact first workflow run and distinct mode',()=>{
 const {r,pin}=fixture(),{privateKey,publicKey}=generateKeyPairSync('ed25519');
 const pem=publicKey.export({type:'spki',format:'pem'}),fingerprint=digest(publicKey.export({type:'spki',format:'der'}));
 const metadata={name:'ROOZ_CANONICAL_SIGNED_RECEIPT',created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z'};
 const record={...r,recordMode:'protected-environment-secret',releaseRunNumber:123,releaseRunAttempt:1};
 const signed=rec=>JSON.stringify({record:rec,signature:sign(null,Buffer.from(canonical(rec)),privateKey).toString('base64')});
 const raw=signed(record);
 const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:REPO,GITHUB_REPOSITORY_ID:REPO_ID,GITHUB_REF:'refs/heads/'+BRANCH,GITHUB_REF_PROTECTED:'true',GITHUB_SHA:sha,GITHUB_WORKFLOW_REF:REPO+'/.github/workflows/managed-release.yml@refs/heads/'+BRANCH,GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_NUMBER:'123',ROOZ_CANONICAL_RELEASES:'enabled',ROOZ_CANONICAL_RECORD_MODE:'protected-environment-secret',CANONICAL_DISPATCH_MODE:'protected-environment-secret',EXPECTED_CANONICAL_RECEIPT_DIGEST:digest(raw),ROOZ_CANONICAL_SIGNED_RECEIPT:raw,RELEASE_APPROVAL_PUBLIC_KEY:pem};
 assert.equal(ENV_RECEIPT_SIGNER_SHA256,null);
 assert.throws(()=>verifyProtectedEnvironmentReceipt(env,sha,metadata,now),/enrollment/);
 const result=verifyProtectedEnvironmentReceipt(env,sha,metadata,now,fingerprint,pin);
 assert.equal(result.recordDigest,digest(raw));assert.equal(result.record.releaseRunNumber,123);
 const repeat=verifyProtectedEnvironmentReceipt(env,sha,metadata,now,fingerprint,pin);assert.equal(repeat.anchor,result.anchor);
 assert.notEqual(verifyProtectedEnvironmentReceipt(env,sha,{...metadata,updated_at:'2026-01-02T00:00:00Z'},now,fingerprint,pin).anchor,result.anchor);
 assert.throws(()=>verifyProtectedEnvironmentReceipt(env,sha,metadata,now,'d'.repeat(64),pin),/fingerprint/);
 for(const changed of [{GITHUB_RUN_ATTEMPT:'2'},{GITHUB_RUN_NUMBER:'124'},{GITHUB_EVENT_NAME:'push'},{EXPECTED_CANONICAL_RECEIPT_DIGEST:'a'.repeat(64)},{ROOZ_CANONICAL_SIGNED_RECEIPT:raw+' '},{ROOZ_CANONICAL_RECORD_MODE:'private-repository'},{CANONICAL_DISPATCH_MODE:'private-repository'},{ROOZ_CANONICAL_SIGNED_RECEIPT:''}]){
 assert.throws(()=>verifyProtectedEnvironmentReceipt({...env,...changed},sha,metadata,now,fingerprint,pin));}
 const stale=signed({...record,expiresAt:new Date(now-1).toISOString()});
 assert.throws(()=>verifyProtectedEnvironmentReceipt({...env,ROOZ_CANONICAL_SIGNED_RECEIPT:stale,EXPECTED_CANONICAL_RECEIPT_DIGEST:digest(stale)},sha,metadata,now,fingerprint,pin),/expired/);
 const wrongMode=signed({...record,recordMode:'private-repository'});
 assert.throws(()=>verifyProtectedEnvironmentReceipt({...env,ROOZ_CANONICAL_SIGNED_RECEIPT:wrongMode,EXPECTED_CANONICAL_RECEIPT_DIGEST:digest(wrongMode)},sha,metadata,now,fingerprint,pin),/run binding/);
 const wrongRun=signed({...record,releaseRunAttempt:2});
 assert.throws(()=>verifyProtectedEnvironmentReceipt({...env,ROOZ_CANONICAL_SIGNED_RECEIPT:wrongRun,EXPECTED_CANONICAL_RECEIPT_DIGEST:digest(wrongRun)},sha,metadata,now,fingerprint,pin),/run binding/);
 assert.throws(()=>verifyProtectedEnvironmentReceipt(env,sha,{...metadata,name:'OTHER'},now,fingerprint,pin),/metadata/);
 const malformed='private-sensitive-synthetic-text';
 assert.throws(()=>verifyProtectedEnvironmentReceipt({...env,ROOZ_CANONICAL_SIGNED_RECEIPT:malformed,EXPECTED_CANONICAL_RECEIPT_DIGEST:digest(malformed)},sha,metadata,now,fingerprint,pin),e=>e.message==='invalid canonical signed envelope'&&!e.message.includes(malformed));
 assert.equal(selectCanonicalRecordMode({CANONICAL_DISPATCH_MODE:'private-repository'}),'private-repository');
 assert.throws(()=>selectCanonicalRecordMode({CANONICAL_DISPATCH_MODE:'private-repository',EXPECTED_CANONICAL_RECEIPT_DIGEST:digest(raw)}));
});
test('signed receipt secret only reaches owner-reviewed canonical jobs, never policy or Production',()=>{
 const y=readFileSync('.github/workflows/managed-release.yml','utf8');
 const before=y.split('  prepare-canonical:')[0],canonical=y.split('  prepare-canonical:')[1].split('  apply-production:')[0],prod=y.split('  apply-production:')[1];
 assert.ok(!before.includes('secrets.ROOZ_CANONICAL_SIGNED_RECEIPT')&&!prod.includes('secrets.ROOZ_CANONICAL_SIGNED_RECEIPT'));
 assert.equal(canonical.split('secrets.ROOZ_CANONICAL_SIGNED_RECEIPT').length-1,2);
 assert.equal(canonical.split('environment: staging-canonical').length-1,2);
 assert.ok(canonical.includes('EXPECTED_CANONICAL_RECEIPT_DIGEST:')&&canonical.includes('CANONICAL_DISPATCH_MODE:'));
 const c=readFileSync('deployment/release/canonical-release-control.mjs','utf8');
 assert.ok(c.indexOf("await canonicalGate(sha,{ownerRun:true});const mode=")<c.indexOf("const {record:r,anchor,recordDigest}=await getRecord(sha)"));
 assert.ok(c.includes("must(selectCanonicalRecordMode(process.env)===mode,'canonical record profile drift')"));
});

test('policy rejects unconfigured Free-plan signer before environment approval, even before contacting CI',()=>{
 const env={CANONICAL_DISPATCH_MODE:'protected-environment-secret',EXPECTED_CANONICAL_RECEIPT_DIGEST:hash};
 assert.throws(()=>verifyCanonicalPolicyDispatch(env),/enrollment/);
 assert.equal(verifyCanonicalPolicyDispatch(env,hash),'protected-environment-secret');
 assert.throws(()=>verifyCanonicalPolicyDispatch({...env,EXPECTED_CANONICAL_RECEIPT_DIGEST:''},hash),/digest/);
 assert.equal(verifyCanonicalPolicyDispatch({CANONICAL_DISPATCH_MODE:'private-repository'}),'private-repository');
 assert.throws(()=>verifyCanonicalPolicyDispatch({CANONICAL_DISPATCH_MODE:'invalid'}));
 const context={...env,GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:REPO,GITHUB_REPOSITORY_ID:REPO_ID,GITHUB_REF:'refs/heads/'+BRANCH,GITHUB_REF_PROTECTED:'true',GITHUB_SHA:sha,GITHUB_WORKFLOW_REF:REPO+'/.github/workflows/managed-release.yml@refs/heads/'+BRANCH,GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_RUN_ATTEMPT:'1',ROOZ_CANONICAL_RELEASES:'enabled'};
 assert.throws(()=>execFileSync(process.execPath,['deployment/release/canonical-release-control.mjs','policy'],{env:context,stdio:'pipe'}),e=>String(e.stderr).includes('signer enrollment is not configured'));
});
test('Actionlint exact push gate is canonical-only and runs for code-only protected source pushes',()=>{
 assert.ok(releaseWorkflowFiles('staging','release',{canonicalActionlint:true}).includes('actionlint.yml'));
 for(const [target,action] of [['staging','release'],['staging','rollback'],['production','release'],['production','rollback']])assert.ok(!releaseWorkflowFiles(target,action).includes('actionlint.yml'));
 assert.throws(()=>releaseWorkflowFiles('production','release',{canonicalActionlint:true}));
 const run={path:'.github/workflows/actionlint.yml',status:'completed',conclusion:'success',head_sha:sha,head_branch:BRANCH,event:'push',head_repository:{id:Number(REPO_ID)}};
 verifyCanonicalActionlintRun(run,sha);
 for(const change of [{path:'.github/workflows/ci.yml'},{status:'in_progress'},{conclusion:'failure'},{head_sha:old},{head_branch:'main'},{event:'pull_request'},{head_repository:{id:2}}])assert.throws(()=>verifyCanonicalActionlintRun({...run,...change},sha));
 const y=readFileSync('.github/workflows/actionlint.yml','utf8'),push=y.split('  push:')[1].split('  workflow_dispatch:')[0];
 assert.ok(push.includes('branches: [feature/multiuser-staging]')&&!push.includes('paths:'));
});
test('old webhook GET 405 and new Telegram status GET 503 must both match expected state',()=>{
 const webhook={status:405},limited={status:503,noStore:true,noIndex:true,body:{code:'STAGING_LIMITED_TELEGRAM_DEFERRED',configured:false,connected:false}};
 verifyCanonicalTelegram(webhook,limited);
 for(const status of [200,403,404,503])assert.throws(()=>verifyCanonicalTelegram({status},limited));
 for(const change of [{status:200},{noStore:false},{noIndex:false},{body:{...limited.body,connected:true}},{body:{...limited.body,configured:true}},{body:{...limited.body,code:'STAGING_NON_GOOGLE_GATE_FAILED'}}])assert.throws(()=>verifyCanonicalTelegram(webhook,{...limited,...change}));
 const source=readFileSync('deployment/release/canonical-release-control.mjs','utf8');
 assert.ok(source.includes("method:'GET',redirect:'error'")&&source.includes("get('/api/telegram/webhook')")&&source.includes("read('/api/telegram/status')"));
});
