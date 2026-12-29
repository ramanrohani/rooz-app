import {readFileSync,writeFileSync,appendFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {createPublicKey,verify} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {REPO,REPO_ID,BRANCH,ACCOUNT,TARGETS,SHA,DIGEST,UUID,must,canonical,digest,eq,treeHash,verifyProtection,verifyProposedBindingTypes} from './policy.mjs';
import {gate,json,buildProof} from './control.mjs';
import {verifyCanonicalContext,verifyCanonicalReceipt,verifyCanonicalPrior,verifyCanonicalTopology,verifyCanonicalPreserved,verifyCanonicalHealth,verifyCanonicalTelegram,SHA_VARS} from './canonical-release-policy.mjs';

// Intentionally unconfigured: separately reviewed protected-source key enrollment
// must replace null with the SHA-256 of the owner's Ed25519 SPKI DER public key.
export const ENV_RECEIPT_SIGNER_SHA256=null;
const ENV_MODE='protected-environment-secret',PRIVATE_MODE='private-repository';
const CANONICAL_RECORDS_REPO='ramanrohani/roozama-staging-release-records';
const GH='https://api.github.com',CF='https://api.cloudflare.com/client/v4',account='/accounts/'+ACCOUNT;
const gh=(p,token=process.env.GH_TOKEN)=>json(GH+p,token);
const cf=(p,opts={},token=process.env.CF_READ_TOKEN)=>json(CF+p,token,opts).then(x=>x.result);
const workerPath=r=>account+'/workers/scripts/'+r.workerName;
const sleep=t=>new Promise(r=>setTimeout(r,t));
export function verifyCanonicalSignedRecord(bytes,pem,sha,now=Date.now(),pin){
 let env;try{env=JSON.parse(bytes);}catch{throw Error('invalid canonical signed envelope');}must(env&&eq(Object.keys(env).sort(),['record','signature'])&&typeof env.signature==='string'&&/^[A-Za-z0-9+/]{86}==$/.test(env.signature),'invalid canonical signed envelope');
 const key=createPublicKey(pem);must(key.asymmetricKeyType==='ed25519'&&verify(null,Buffer.from(canonical(env.record)),key,Buffer.from(env.signature,'base64')),'canonical record signature not trusted');
 return verifyCanonicalReceipt(env.record,sha,now,pin);
}
async function getPrivateRecord(sha){
 const token=process.env.RECORDS_READ_TOKEN;
 const meta=await gh('/repos/'+CANONICAL_RECORDS_REPO,token);
 must(/^[1-9][0-9]*$/.test(process.env.RELEASE_CONTROL_REPO_ID||'')&&String(meta.id)===process.env.RELEASE_CONTROL_REPO_ID&&meta.full_name===CANONICAL_RECORDS_REPO&&meta.default_branch===process.env.RELEASE_CONTROL_BRANCH&&meta.private===true&&meta.owner?.login==='ramanrohani'&&!meta.archived,'private release control repository required');
 const branch=await gh('/repos/'+CANONICAL_RECORDS_REPO+'/branches/'+encodeURIComponent(meta.default_branch),token);
 must(branch.protected===true&&SHA.test(branch.commit?.sha),'unprotected private policy branch');
 const protection=await gh('/repos/'+CANONICAL_RECORDS_REPO+'/branches/'+encodeURIComponent(meta.default_branch)+'/protection',token);
 const review=protection.required_pull_request_reviews,skip=review?.bypass_pull_request_allowances;
 must(protection.enforce_admins?.enabled===true&&protection.allow_force_pushes?.enabled===false&&protection.allow_deletions?.enabled===false&&review?.required_approving_review_count>=1&&review.dismiss_stale_reviews===true&&review.require_code_owner_reviews===true&&(!skip||['users','teams','apps'].every(k=>Array.isArray(skip[k])&&skip[k].length===0)),'private approval branch protection insufficient');
 const rec=await gh('/repos/'+CANONICAL_RECORDS_REPO+'/contents/approvals/staging/canonical-deferred-release/'+sha+'.json?ref='+branch.commit.sha,token);
 must(rec.type==='file'&&rec.encoding==='base64'&&rec.size>0&&rec.size<65536,'invalid canonical release record');
 const bytes=Buffer.from(rec.content,'base64');must(bytes.length===rec.size,'invalid record length');
 const record=verifyCanonicalSignedRecord(bytes,process.env.RELEASE_APPROVAL_PUBLIC_KEY,sha);
 must((record.recordMode===undefined||record.recordMode===PRIVATE_MODE)&&record.releaseRunNumber===undefined&&record.releaseRunAttempt===undefined,'wrong private-record profile');
 return {record,anchor:branch.commit.sha,recordDigest:digest(bytes)};
}
// Pre-approval policy step sees only immutable dispatch inputs and the public
// source pin. It never receives protected environment variables or secrets.
export function verifyCanonicalPolicyDispatch(env,signerPin=ENV_RECEIPT_SIGNER_SHA256){
 const mode=env.CANONICAL_DISPATCH_MODE,expected=env.EXPECTED_CANONICAL_RECEIPT_DIGEST||'';
 must(mode===PRIVATE_MODE||mode===ENV_MODE,'unknown canonical dispatch profile');
 must(mode===ENV_MODE?DIGEST.test(expected):expected==='','canonical receipt digest does not fit selected profile');
 if(mode===ENV_MODE)must(typeof signerPin==='string'&&DIGEST.test(signerPin),'environment receipt signer enrollment is not configured');
 return mode;
}
// The mode is selected by dispatch and must agree with protected environment policy.
export function selectCanonicalRecordMode(env){
 const mode=env.CANONICAL_DISPATCH_MODE,expected=env.EXPECTED_CANONICAL_RECEIPT_DIGEST||'';
 must((mode===PRIVATE_MODE||mode===ENV_MODE)&&mode===(env.ROOZ_CANONICAL_RECORD_MODE||PRIVATE_MODE),'canonical record mode mismatch');
 must(mode===ENV_MODE?DIGEST.test(expected):expected==='','canonical receipt digest does not fit selected profile');
 return mode;
}
export function verifyProtectedEnvironmentReceipt(env,sha,secretMetadata,now=Date.now(),signerPin=ENV_RECEIPT_SIGNER_SHA256,scopePin){
 verifyCanonicalContext(env);must(selectCanonicalRecordMode(env)===ENV_MODE,'wrong environment receipt mode');
 must(typeof signerPin==='string'&&DIGEST.test(signerPin),'environment receipt signer enrollment is not configured');
 let key;try{key=createPublicKey(env.RELEASE_APPROVAL_PUBLIC_KEY);}catch{throw Error('environment receipt signer is invalid');}
 must(key.asymmetricKeyType==='ed25519'&&digest(key.export({type:'spki',format:'der'}))===signerPin,'untrusted environment receipt signer fingerprint');
 const raw=env.ROOZ_CANONICAL_SIGNED_RECEIPT;
 must(typeof raw==='string'&&Buffer.byteLength(raw)>0&&Buffer.byteLength(raw)<48000,'protected environment receipt missing or too large');
 const recordDigest=digest(Buffer.from(raw,'utf8'));
 must(recordDigest===env.EXPECTED_CANONICAL_RECEIPT_DIGEST,'environment receipt digest mismatch');
 const record=verifyCanonicalSignedRecord(raw,env.RELEASE_APPROVAL_PUBLIC_KEY,sha,now,scopePin);
 // GITHUB_RUN_NUMBER is monotonic per immutable workflow identity and can be
 // signed before dispatch; a competing run consumes it and fails closed.
 must(/^[1-9][0-9]*$/.test(env.GITHUB_RUN_NUMBER||'')&&Number.isSafeInteger(record.releaseRunNumber)&&String(record.releaseRunNumber)===env.GITHUB_RUN_NUMBER&&record.releaseRunAttempt===1&&record.recordMode===ENV_MODE,'environment receipt run binding mismatch');
 must(secretMetadata?.name==='ROOZ_CANONICAL_SIGNED_RECEIPT'&&Number.isFinite(Date.parse(secretMetadata.created_at))&&Number.isFinite(Date.parse(secretMetadata.updated_at)),'protected environment receipt metadata missing');
 const anchor=digest(canonical({sha,mode:ENV_MODE,recordDigest,runNumber:record.releaseRunNumber,runAttempt:1,secretCreatedAt:secretMetadata.created_at,secretUpdatedAt:secretMetadata.updated_at}));
 return {record,anchor,recordDigest};
}
async function getRecord(sha){
 const mode=selectCanonicalRecordMode(process.env);
 if(mode===PRIVATE_MODE)return getPrivateRecord(sha);
 // Refuse before calling GitHub if the protected source has not enrolled a signer.
 must(typeof ENV_RECEIPT_SIGNER_SHA256==='string'&&DIGEST.test(ENV_RECEIPT_SIGNER_SHA256),'environment receipt signer enrollment is not configured');
 const base='/repos/'+REPO+'/environments/staging-canonical',token=process.env.POLICY_READ_TOKEN||process.env.GH_TOKEN;
 const [variable,secret,run]=await Promise.all([gh(base+'/variables/ROOZ_CANONICAL_RECORD_MODE',token),gh(base+'/secrets/ROOZ_CANONICAL_SIGNED_RECEIPT',token),gh('/repos/'+REPO+'/actions/runs/'+process.env.GITHUB_RUN_ID)]);
 must(variable.name==='ROOZ_CANONICAL_RECORD_MODE'&&variable.value===ENV_MODE,'protected environment record mode drift');
 must(String(run.id)===process.env.GITHUB_RUN_ID&&String(run.run_number)===process.env.GITHUB_RUN_NUMBER&&run.run_attempt===1&&run.event==='workflow_dispatch'&&run.head_sha===sha&&run.head_branch===BRANCH&&String(run.head_repository?.id)===REPO_ID&&run.path==='.github/workflows/managed-release.yml','untrusted canonical workflow run');
 return verifyProtectedEnvironmentReceipt(process.env,sha,secret);
}
export function verifyCanonicalApproval(env,policies,approvals){
 verifyProtection(env,policies,'staging-canonical');
 const rules=env.protection_rules.filter(x=>x.type==='required_reviewers');
 must(env.can_admins_bypass===false&&rules.length===1&&rules[0].reviewers?.length===1&&rules[0].reviewers[0].type==='User'&&rules[0].reviewers[0].reviewer?.login==='ramanrohani'&&rules[0].reviewers[0].reviewer.id===77896455,'canonical needs non-bypassable owner approval');
 if(approvals!==undefined)must(Array.isArray(approvals)&&approvals.some(a=>a.state==='approved'&&a.user?.login==='ramanrohani'&&a.user.id===77896455&&a.environments?.some(e=>e.id===env.id&&e.name==='staging-canonical')),'missing canonical approval on this workflow run');
}
async function canonicalGate(sha,{wait=false,ownerRun=false}={}){
 verifyCanonicalContext(process.env);await gate('staging','release',sha,{wait,canonicalActionlint:true});
 const base='/repos/'+REPO,token=process.env.POLICY_READ_TOKEN||process.env.GH_TOKEN;
 const [env,p]=await Promise.all([gh(base+'/environments/staging-canonical',token),gh(base+'/environments/staging-canonical/deployment-branch-policies?per_page=100',token)]);
 must(p.total_count===p.branch_policies.length,'incomplete canonical environment policy');
 const approvals=ownerRun?await gh(base+'/actions/runs/'+process.env.GITHUB_RUN_ID+'/approvals?per_page=100'):undefined;
 verifyCanonicalApproval(env,p.branch_policies,approvals);
}
async function inventory(r){
 const p=workerPath(r);
 const [worker,domainData,routes,schedules,deployments,versions,builds,subdomain]=await Promise.all([cf(account+'/workers/workers/'+r.workerId),cf(account+'/workers/domains?per_page=100'),cf('/zones/'+TARGETS.staging.zone+'/workers/routes'),cf(p+'/schedules'),cf(p+'/deployments'),cf(p+'/versions?per_page=10'),cf(account+'/builds/workers/'+r.workerId+'/triggers'),cf(p+'/subdomain')]);
 const domains=domainData.filter(d=>d.hostname===r.hostname||d.service===r.workerName);
 must(domains.length===1&&deployments.deployments?.[0]?.versions?.length===1,'canonical domain or deployment drift');
 const active=deployments.deployments[0],version=await cf(p+'/versions/'+active.versions[0].version_id);
 return {worker,subdomain,domain:domains[0],routes,schedules:schedules.schedules,active,version,versions:versions.items,builds};
}
async function unrelatedDigest(){
 // Read-only proof of exact active deployment, routes, domains, schedules,
 // and independent triggers. Never inspect unrelated runtime secret values or D1 data.
 const result={};
 for(const [k,t] of Object.entries(TARGETS)){
 const p=account+'/workers/scripts/'+t.name;
 const [worker,deployments,subdomain,schedules,builds,routes]=await Promise.all([cf(account+'/workers/workers/'+t.id),cf(p+'/deployments'),cf(p+'/subdomain'),cf(p+'/schedules'),cf(account+'/builds/workers/'+t.id+'/triggers'),cf('/zones/'+t.zone+'/workers/routes')]);
 must(worker.id===t.id&&worker.name===t.name&&deployments.deployments?.[0]?.versions?.length===1,'unrelated Worker identity drift');
 result[k]={worker,active:deployments.deployments[0],subdomain,schedules,builds,routes};
 }
 return digest(canonical(result));
}
async function schemaDigest(r){
 const summary={};
 for(const [role,id] of Object.entries(r.databaseIds)){
 const p=account+'/d1/database/'+id,token=process.env.D1_READ_TOKEN;
 const info=await cf(p,{},token);must(info.uuid===id,'canonical D1 identity drift');
 const read=async sql=>{const x=await cf(p+'/query',{method:'POST',body:{sql}},token);must(x.length===1&&x[0].success===true&&Array.isArray(x[0].results),'canonical schema read failed');return x[0].results;};
 summary[role]={id,schema:await read("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name,tbl_name"),receipts:await read('SELECT name FROM d1_migrations ORDER BY id')};
 }
 return digest(canonical(summary));
}
export function canonicalUploadConfig(r,dist){
 return {name:r.workerName,account_id:ACCOUNT,main:resolve(dist,'server/index.js'),compatibility_date:'2026-05-15',compatibility_flags:['nodejs_compat'],workers_dev:false,preview_urls:false,keep_vars:true,assets:{directory:resolve(dist,'client'),binding:'ASSETS',html_handling:'none',not_found_handling:'none',run_worker_first:true},vars:Object.fromEntries(SHA_VARS.map(k=>[k,r.sourceSha])),d1_databases:Object.entries(r.databaseIds).map(([binding,database_id])=>({binding,database_id}))};
}
async function upload(r,before,dist){
 verifyCanonicalPrior(r,before);verifyProposedBindingTypes(before.version,[...SHA_VARS.map(name=>({name,type:'plain_text'})),...Object.keys(r.databaseIds).map(name=>({name,type:'d1'})),{name:'ASSETS',type:'assets'}]);
 must(before.versions?.[0]?.id===before.version.id,'unreviewed newer version');
 must(treeHash(dist)===r.artifactSha256&&digest(readFileSync('package-lock.json'))===r.lockfileSha256,'candidate artifact or lock digest differs');
 const dir=mkdtempSync(join(tmpdir(),'rooz-canonical-release-')),config=join(dir,'wrangler.json');
 try{
 writeFileSync(config,JSON.stringify(canonicalUploadConfig(r,dist)),{mode:0o600});
 const tag='ci-'+process.env.GITHUB_RUN_ID+'-'+process.env.GITHUB_RUN_ATTEMPT;
 const env={PATH:process.env.PATH,HOME:dir,CI:'true',CLOUDFLARE_ACCOUNT_ID:ACCOUNT,CLOUDFLARE_API_TOKEN:process.env.CF_TOKEN,WRANGLER_SEND_METRICS:'false'};
 try{execFileSync(process.execPath,[resolve('node_modules/wrangler/bin/wrangler.js'),'versions','upload','--config',config,'--keep-vars','--tag',tag],{cwd:dir,env,stdio:'pipe'});}catch{throw Error('canonical upload failed or ambiguous; freeze and inspect, never retry blindly');}
 const after=await inventory(r);verifyCanonicalPrior(r,after);const top=after.versions[0];
 must(UUID.test(top?.id)&&top.id!==r.previousVersion&&top.annotations?.['workers/tag']===tag,'cannot identify uploaded canonical version');return top.id;
 }finally{rmSync(dir,{recursive:true,force:true});}
}
async function health(r){
 const get=p=>fetch('https://'+r.hostname+p,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(9000)});
 const read=async p=>{const x=await get(p);return {status:x.status,body:await x.json(),noStore:x.headers.get('cache-control')?.split(',').some(v=>v.trim()==='no-store'),noIndex:x.headers.get('x-robots-tag')?.split(',').some(v=>v.trim()==='noindex')};};
 verifyCanonicalHealth(r,await read('/health'),await read('/health/staging-integrations-deferred'));
 const webhook=await get('/api/telegram/webhook'),webhookStatus=webhook.status;await webhook.body?.cancel();
 verifyCanonicalTelegram({status:webhookStatus},await read('/api/telegram/status'));
 const home=await get('/');const ok=home.status===200&&home.headers.get('content-type')?.includes('text/html')&&home.headers.get('cache-control')?.includes('no-store')&&home.headers.get('x-robots-tag')?.includes('noindex');await home.body?.cancel();must(ok,'canonical landing or isolation headers unavailable');
}
export async function runCanonicalRelease(r,io){
 const before=await io.inventory();verifyCanonicalPrior(r,before);
 must(before.versions?.[0]?.id===before.version.id,'unreviewed newer version');
 const boundary=async()=>{must(await io.unrelatedDigest()===r.unrelatedWorkerProofSha256,'old Worker or production drift');must(await io.schemaDigest()===r.schemaSha256,'canonical schema drift');};
 await boundary();await io.health({...r,sourceSha:r.previousSourceSha});await io.fence();
 const pre=await io.inventory();verifyCanonicalPrior(r,pre);must(eq(pre.version.resources,before.version.resources),'active version drift before upload');
 const id=await io.upload(r,pre);must(UUID.test(id)&&id!==r.previousVersion,'invalid candidate identity');
 await io.fence();const now=await io.inventory();verifyCanonicalPrior(r,now);must(now.versions[0]?.id===id,'unreviewed newer version after upload');
 verifyCanonicalPreserved(r,now.version,await io.version(id));await boundary();await io.fence();
 const last=await io.inventory();verifyCanonicalPrior(r,last);must(last.versions[0]?.id===id&&eq(now.version.resources,last.version.resources),'drift immediately before activation');
 io.pending?.();const dep=await io.activate(id);must(UUID.test(dep),'ambiguous canonical deployment response');io.note?.();
 const confirm=s=>{verifyCanonicalTopology(r,s);must(s.active.id===dep&&s.version.id===id,'canonical deployment not confirmed');verifyCanonicalPreserved(r,before.version,s.version);};
 confirm(await io.inventory());await boundary();
 let ready=false;for(let i=0;i<6;i++){try{await io.health(r);ready=true;break;}catch{if(i<5)await io.delay();}}
 must(ready,'canonical code activated but limited readiness failed; freeze, separately reviewed code-only rollback required');
 confirm(await io.inventory());await boundary();
 return {health:'limited-runtime-verified',normalHealthReady:false,externalProofRequired:true};
}
async function main(){
 const [op]=process.argv.slice(2),sha=process.env.GITHUB_SHA;verifyCanonicalContext(process.env);
 if(op==='policy')verifyCanonicalPolicyDispatch(process.env);
 must(execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()===sha,'wrong canonical checkout');
 if(op==='policy'){await canonicalGate(sha,{wait:true});return;}
 must(['prepare','apply'].includes(op),'unknown canonical operation');
 await canonicalGate(sha,{ownerRun:true});const mode=selectCanonicalRecordMode(process.env);const {record:r,anchor,recordDigest}=await getRecord(sha);await buildProof(r);
 if(op==='prepare'){appendFileSync(process.env.GITHUB_OUTPUT,'build_run='+r.buildRunId+'\nartifact_id='+r.artifactId+'\nsource_sha='+r.sourceSha+'\nanchor='+anchor+'\nrecord_digest='+recordDigest+'\n');return;}
 must(anchor===process.env.RECORD_ANCHOR&&recordDigest===process.env.RECORD_DIGEST,'canonical approval changed; restart review');
 const fence=async()=>{await canonicalGate(sha,{ownerRun:true});must(selectCanonicalRecordMode(process.env)===mode,'canonical record profile drift');const x=await getRecord(sha);must(x.anchor===anchor&&x.recordDigest===recordDigest,'canonical review changed during release');};
 const p=workerPath(r),report={target:'staging',profile:'canonical-deferred',sourceSha:sha,status:'not-activated',normalHealthReady:false,externalProofRequired:true};
 try{const result=await runCanonicalRelease(r,{inventory:()=>inventory(r),unrelatedDigest,schemaDigest:()=>schemaDigest(r),fence,upload:(r,b)=>upload(r,b,resolve(process.env.RUNNER_TEMP,'rooz-built/dist')),version:id=>cf(p+'/versions/'+id),health,delay:()=>sleep(5000),pending:()=>{report.status='activation-outcome-unknown';},activate:async id=>(await cf(p+'/deployments',{method:'POST',body:{strategy:'percentage',versions:[{version_id:id,percentage:100}],annotations:{'workers/message':'Reviewed canonical limited release '+sha}}},process.env.CF_TOKEN)).id,note:()=>{report.status='activated-not-yet-verified';}});Object.assign(report,result,{status:'limited-runtime-verified'});}
 finally{const dir=resolve(process.env.RUNNER_TEMP,'release-report');mkdirSync(dir,{recursive:true});writeFileSync(join(dir,'report.json'),JSON.stringify(report,null,2));appendFileSync(process.env.GITHUB_STEP_SUMMARY,'### Canonical limited Staging release\n```json\n'+JSON.stringify(report,null,2)+'\n```\n');}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(e.message);process.exitCode=1;});
