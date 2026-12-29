import {readFileSync,writeFileSync,appendFileSync,mkdtempSync,mkdirSync} from 'node:fs';
import {createPublicKey,verify as verifySignature} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {REPO,REPO_ID,BRANCH,CONTROL,ACCOUNT,TARGETS,SHA,UUID,must,canonical,digest,treeHash,verifyContext,verifyReceipt,verifySourceProtection,verifyProtection,verifyApproval,verifyBindings,verifyProposedBindingTypes,verifyPreserved,verifyTopology,verifyPrior,eq} from './policy.mjs';
const G='https://api.github.com',CF='https://api.cloudflare.com/client/v4',sleep=t=>new Promise(r=>setTimeout(r,t));
export async function json(url,token,opts={},request=fetch){must(typeof token==='string'&&token.length>0,'credential unavailable');const u=new URL(url),host=u.origin,isCF=host==='https://api.cloudflare.com'&&u.pathname.startsWith('/client/v4/');must(!u.username&&!u.password&&(host===G||isCF),'unapproved API host');
 let response;try{response=await request(url,{method:opts.method??'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json','Content-Type':'application/json','User-Agent':'Roozama-release-control'},body:opts.body===undefined?undefined:JSON.stringify(opts.body),redirect:'error',signal:AbortSignal.timeout(25000)});}catch{throw Error('provider request outcome unknown; inspect state, do not retry writes');}
 must(response.ok,'provider request failed: HTTP '+response.status+'; stop and inspect state');const d=await response.json();if(isCF)must(d.success===true,'Cloudflare did not confirm success');return d;}
const gh=(p,token=process.env.GH_TOKEN)=>json(G+p,token);
const ghRepo=(path,token)=>gh('/repos/'+REPO+path,token);
const cf=(p,options,token=process.env.CF_TOKEN)=>json(CF+p,token,options).then(x=>x.result);
const account='/accounts/'+ACCOUNT;
const esc=encodeURIComponent;
export function verifySignedRecord(bytes,pem,target,action,sha){
 const env=JSON.parse(bytes);must(eq(Object.keys(env).sort(),['record','signature'])&&typeof env.signature==='string'&&/^[A-Za-z0-9+/]{86}==$/.test(env.signature),'invalid signed record');
 const key=createPublicKey(pem);must(key.asymmetricKeyType==='ed25519'&&verifySignature(null,Buffer.from(canonical(env.record)),key,Buffer.from(env.signature,'base64')),'release record signature not trusted');
 return verifyReceipt(env.record,target,action,sha);
}
export async function getRecord(target,action,sha){
 const token=process.env.RECORDS_READ_TOKEN;
 const meta=await gh('/repos/'+CONTROL,token);must(/^[1-9][0-9]*$/.test(process.env.RELEASE_CONTROL_REPO_ID||'')&&String(meta.id)===process.env.RELEASE_CONTROL_REPO_ID&&meta.full_name===CONTROL&&meta.default_branch===process.env.RELEASE_CONTROL_BRANCH&&meta.private===true&&!meta.archived,'private release control repository required');
 const branch=await gh('/repos/'+CONTROL+'/branches/'+esc(meta.default_branch),token);must(branch.protected===true&&SHA.test(branch.commit?.sha),'unprotected policy branch');
 const prefix='/repos/'+CONTROL+'/contents/approvals/'+target+'/'+action+'/'+sha+'.json?ref='+branch.commit.sha;
 const rec=await gh(prefix,token);must(rec.type==='file'&&rec.encoding==='base64'&&rec.size>0&&rec.size<65536,'invalid release record');const bytes=Buffer.from(rec.content,'base64');must(bytes.length===rec.size,'invalid record length');return {record:verifySignedRecord(bytes,process.env.RELEASE_APPROVAL_PUBLIC_KEY,target,action,sha),anchor:branch.commit.sha,recordDigest:digest(bytes)};
}
export function releaseWorkflowFiles(target,action,{canonicalActionlint=false}={}){
 const files=['ci.yml','migration-smoke.yml','sonarcloud.yml'];
 if(target==='staging'&&action==='release')files.push('managed-build.yml');
 if(canonicalActionlint){must(target==='staging'&&action==='release','canonical CI gate applies only to staging release');files.push('actionlint.yml');}
 return files;
}
export function verifyCanonicalActionlintRun(run,sha){
 must(run.path==='.github/workflows/actionlint.yml'&&run.status==='completed'&&run.conclusion==='success'&&run.head_sha===sha&&run.head_branch===BRANCH&&run.event==='push'&&String(run.head_repository?.id)===REPO_ID,'exact canonical Actionlint push gate failed');
}
export async function gate(target,action,sha,{wait=false,ownerRun=false,canonicalActionlint=false}={}){
 verifyContext(process.env,target,action);
 const repo=await ghRepo('');must(repo.full_name===REPO&&String(repo.id)===REPO_ID&&repo.default_branch===BRANCH&&(repo.private===true||(repo.private===false&&process.env.ROOZ_APPROVED_REPOSITORY_VISIBILITY==='public')),'source repo/visibility not approved');
 const b=await ghRepo('/branches/'+esc(BRANCH));must(b.protected===true&&b.commit.sha===sha,'not current protected control SHA');
 const metaToken=process.env.POLICY_READ_TOKEN||process.env.GH_TOKEN;const bp=await ghRepo('/branches/'+esc(BRANCH)+'/protection',metaToken);verifySourceProtection(bp,readFileSync('.github/CODEOWNERS','utf8'));const env=await ghRepo('/environments/'+target,metaToken);const policy=await ghRepo('/environments/'+target+'/deployment-branch-policies?per_page=100',metaToken);
 must(policy.total_count===policy.branch_policies.length,'incomplete branch policy');verifyProtection(env,policy.branch_policies,target);
 if(target==='production'&&ownerRun){const approvals=await ghRepo('/actions/runs/'+process.env.GITHUB_RUN_ID+'/approvals?per_page=100');verifyApproval(approvals,env.id);}
 const files=releaseWorkflowFiles(target,action,{canonicalActionlint});
 const until=Date.now()+(wait?45*60000:0);for(;;){let pending=false;for(const file of files){
 const search=new URLSearchParams({branch:BRANCH,event:'push',head_sha:sha,per_page:'10'});const res=await ghRepo('/actions/workflows/'+file+'/runs?'+search);const run=res.workflow_runs[0];if(!run||run.status!=='completed'){pending=true;continue;}must(run.conclusion==='success'&&run.head_sha===sha&&run.head_branch===BRANCH&&run.event==='push'&&String(run.head_repository?.id)===REPO_ID,'exact CI gate failed: '+file);if(file==='actionlint.yml')verifyCanonicalActionlintRun(run,sha);
 }if(!pending)return;if(Date.now()>=until)throw Error('exact-SHA CI not complete');await sleep(20000);}
}
// Bind archive ID and tree to a successful protected-branch push. Build once; Vinext BUILD_ID can be random.
export function verifyBuildProof(r,w,run,artifact){
 must(w.path==='.github/workflows/managed-build.yml'&&run.workflow_id===w.id&&run.path===w.path&&run.id===r.buildRunId&&run.run_attempt===r.buildAttempt&&run.event==='push'&&run.status==='completed'&&run.conclusion==='success'&&run.head_branch===BRANCH&&run.head_sha===r.sourceSha&&String(run.head_repository?.id)===REPO_ID,'untrusted build run');
 const a=artifact;must(a.id===r.artifactId&&a.expired===false&&a.name==='rooz-dist-'+r.buildRunId+'-'+r.buildAttempt&&a.digest==='sha256:'+r.archiveSha256&&a.workflow_run?.id===r.buildRunId&&a.workflow_run.head_sha===r.sourceSha&&a.workflow_run.head_branch===BRANCH&&String(a.workflow_run.repository_id)===REPO_ID&&String(a.workflow_run.head_repository_id)===REPO_ID,'artifact identity mismatch or expired');}
export async function buildProof(r){const [w,run,a]=await Promise.all([ghRepo('/actions/workflows/managed-build.yml'),ghRepo('/actions/runs/'+r.buildRunId),ghRepo('/actions/artifacts/'+r.artifactId)]);verifyBuildProof(r,w,run,a);}
export async function inventory(target){
 const t=TARGETS[target],p=account+'/workers/scripts/'+t.name;
 const [worker,domainData,routes,schedules,deployments,versions,builds,subdomain]=await Promise.all([cf(account+'/workers/workers/'+t.id),cf(account+'/workers/domains?per_page=100'),cf('/zones/'+t.zone+'/workers/routes'),cf(p+'/schedules'),cf(p+'/deployments'),cf(p+'/versions?per_page=10'),cf(account+'/builds/workers/'+t.id+'/triggers'),cf(p+'/subdomain')]);
 const domains=domainData.filter(d=>d.hostname===t.host||d.service===t.name);must(domains.length===1&&Array.isArray(builds)&&builds.length===0,'custom domain or independent deploy trigger drift');
 must(deployments.deployments?.[0]?.versions?.length===1,'no single current version');const active=deployments.deployments[0],version=await cf(p+'/versions/'+active.versions[0].version_id);
 const snap={worker,subdomain,domain:domains[0],routes,schedules:schedules.schedules,active,version,versions:versions.items};verifyTopology(target,snap);verifyBindings(target,version);return snap;
}
export async function schemaDigest(){
 const summary={};for(const [role,id] of Object.entries(TARGETS.staging.db)){
 const p=account+'/d1/database/'+id;const info=await cf(p,{},process.env.D1_READ_TOKEN);must(info.uuid===id,'D1 identity mismatch');
 const read=async sql=>{const rows=await cf(p+'/query',{method:'POST',body:{sql}},process.env.D1_READ_TOKEN);must(rows.length===1&&rows[0].success===true&&Array.isArray(rows[0].results),'schema read failed');return rows[0].results;};
 summary[role]={id,schema:await read("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name,tbl_name"),receipts:await read('SELECT name FROM d1_migrations ORDER BY id')};
 }return digest(canonical(summary));}
function cmd(exe,args,cwd=process.cwd(),env=process.env){return execFileSync(exe,args,{cwd,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:16*1024*1024});}
export async function uploadStaging(r,before,dist){
 const t=TARGETS.staging;verifyBindings('staging',before.version);verifyProposedBindingTypes(before.version,[{name:'ROOZ_RELEASE_SHA',type:'plain_text'},...Object.keys(t.db).map(name=>({name,type:'d1'}))]);must(before.versions?.[0]?.id===before.version.id,'unreviewed newer staged version; cannot inherit credentials');
 const {lstatSync}=await import('node:fs');must(lstatSync(dist).isDirectory()&&lstatSync(join(dist,'server/index.js')).isFile()&&lstatSync(join(dist,'client')).isDirectory(),'expected built app assets');
 must(treeHash(dist)===r.artifactSha256&&digest(readFileSync('package-lock.json'))===r.lockfileSha256,'candidate output or toolchain digest differs');
 const dir=mkdtempSync(join(tmpdir(),'rooz-cicd-')),config=join(dir,'wrangler.json');
 // No application build hooks, routes, schedules, migrations or secrets in this synthesized file.
 writeFileSync(config,JSON.stringify({name:t.name,account_id:ACCOUNT,main:resolve(dist,'server/index.js'),compatibility_date:'2026-05-15',compatibility_flags:['nodejs_compat'],keep_vars:true,assets:{directory:resolve(dist,'client')},vars:{ROOZ_RELEASE_SHA:r.sourceSha},d1_databases:Object.entries(t.db).map(([binding,database_id])=>({binding,database_id,database_name:binding==='DB'?'rooz-staging':binding==='DELETION_LEDGER_DB'?'rooz-staging-deletion-ledger':'rooz-staging-deletion-checkpoint'}))}),{mode:0o600});
 const env={PATH:process.env.PATH,HOME:dir,CI:'true',CLOUDFLARE_ACCOUNT_ID:ACCOUNT,CLOUDFLARE_API_TOKEN:process.env.CF_TOKEN,WRANGLER_SEND_METRICS:'false'};const tag='ci-'+process.env.GITHUB_RUN_ID+'-'+process.env.GITHUB_RUN_ATTEMPT;
 try{cmd(process.execPath,[resolve('node_modules/wrangler/bin/wrangler.js'),'versions','upload','--config',config,'--keep-vars','--tag',tag],dir,env);}catch{throw Error('staging upload ambiguous/failed; inspect candidate, never retry blindly');}
 const after=await inventory('staging');verifyPrior(after,r);const top=after.versions[0];must(UUID.test(top?.id)&&top.id!==r.previousVersion&&top.annotations?.['workers/tag']===tag,'new version could not be identified');
 const v=await cf(account+'/workers/scripts/'+t.name+'/versions/'+top.id);verifyPreserved(before.version,v,r.sourceSha);return v.id;
}
export async function health(target,r){
 const host='https://'+TARGETS[target].host;
 const get=async p=>fetch(host+p,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(9000)});
 if(target==='staging'){
 const h=await get('/health');must(h.ok,'staging health HTTP');const j=await h.json();must(j.environment==='staging'&&j.revision===r.sourceSha&&j.accountDeletionEnabled===true&&j.deletionLedgerReady===true&&j.accountDeletion===true&&j.googleCalendar===true&&j.feedback===true&&j.feedbackStorage===true&&j.cycleJournal===true,'staging health/schema/revision mismatch');
 const home=await get('/');const ok=home.status===200;await home.body?.cancel();must(ok,'staging landing fails');
 }else{
 for(const p of ['/','/today']){const x=await get(p);must(x.status===200&&x.headers.get('content-type')?.includes('text/html')&&(await x.text()).toLowerCase().includes('<html'),'public calendar unavailable');}
 for(const p of ['/login','/signup']){const x=await get(p);const ok=x.status===404;await x.body?.cancel();must(ok,'unexpected public authentication exposure');}
 for(const [p,hash] of [['/sitemap.xml',r.sitemapSha256],[r.staticAssetPath,r.staticAssetSha256]]){const x=await get(p);must(x.ok&&digest(Buffer.from(await x.arrayBuffer()))===hash,'production source fingerprint differs');}
 }
}
export async function runRelease(target,action,r,io){
 const before=await io.inventory(target);verifyPrior(before,r);verifyBindings(target,before.version);
 let version;if(target==='staging'){must(await io.schemaDigest()===r.schemaSha256,'backup/schema contract does not match live database');await io.fence();version=await io.upload(r,before);}
 else{const candidate=await io.version(r.versionId);verifyBindings(target,candidate);must(candidate.id===r.versionId&&candidate.resources.script.etag===r.scriptEtag&&eq(candidate.resources.script_runtime,before.version.resources.script_runtime),'unapproved public-calendar version');version=candidate.id;}
 await io.fence();const now=await io.inventory(target);verifyPrior(now,r);if(target==='staging'){must(await io.schemaDigest()===r.schemaSha256,'schema changed before activation');must(now.versions[0]?.id===version,'newer staged version; require fresh review');const v=await io.version(version);verifyPreserved(now.version,v,r.sourceSha);}
 else{const v=await io.version(version);verifyBindings(target,v);must(v.resources.script.etag===r.scriptEtag,'version changed');}
 await io.fence();const last=await io.inventory(target);verifyPrior(last,r);if(target==='staging')must(last.versions[0]?.id===version&&eq(last.version.resources,now.version.resources),'drift immediately before activation');
 io.pending?.(version);const id=await io.activate(version);must(UUID.test(id),'ambiguous deployment response');io.note?.(id,version);
 const confirm=x=>{must(x.active.id===id&&x.version.id===version,'provider did not confirm requested deployment');if(target==='staging')verifyPreserved(before.version,x.version,r.sourceSha);else{verifyBindings(target,x.version);must(x.version.resources.script.etag===r.scriptEtag&&eq(x.version.resources.script_runtime,before.version.resources.script_runtime),'active calendar did not match review');}};
 const after=await io.inventory(target);confirm(after);
 let healthy=false;for(let i=0;i<6;i++){try{await io.health(target,r);healthy=true;break;}catch{if(i<5)await io.delay();}}
 must(healthy,'code activated but HEALTH FAILED; freeze releases; reviewed CODE-ONLY rollback required');const final=await io.inventory(target);confirm(final);return {deploymentId:id,versionId:version,previousVersion:before.version.id,previousDeployment:before.active.id,health:'verified'};
}
async function main(){const [op,target,action]=process.argv.slice(2),sha=process.env.GITHUB_SHA;verifyContext(process.env,target,action);must(process.env.ROOZ_MANAGED_RELEASES==='enabled','release control not enabled');must(target!=='staging'||process.env.ROOZ_CANONICAL_RELEASES!=='enabled','legacy staging writes blocked while canonical release mode is enabled');must(cmd('git',['rev-parse','HEAD']).trim()===sha,'controller checkout SHA mismatch');
 if(op==='policy'){await gate(target,action,sha,{wait:true});return;}
 must(['prepare','apply'].includes(op),'unknown operation');
 await gate(target,action,sha,{ownerRun:op==='apply'});const {record:r,anchor,recordDigest}=await getRecord(target,action,sha);
 if(target==='staging')await buildProof(r);
 if(op==='prepare'){appendFileSync(process.env.GITHUB_OUTPUT,(target==='staging'?'build_run='+r.buildRunId+'\nartifact_id='+r.artifactId+'\n':'')+'source_sha='+r.sourceSha+'\nanchor='+anchor+'\nrecord_digest='+recordDigest+'\n');return;}
 must(anchor===process.env.RECORD_ANCHOR&&recordDigest===process.env.RECORD_DIGEST,'release record changed; restart review');
 const fence=async()=>{await gate(target,action,sha,{ownerRun:true});const x=await getRecord(target,action,sha);must(x.recordDigest===recordDigest&&x.anchor===anchor,'review changed during release');};
 const p=account+'/workers/scripts/'+TARGETS[target].name;
 const report={target,action,controlSha:sha,host:TARGETS[target].host,recordDigest,status:'not-activated'};
 try{const result=await runRelease(target,action,r,{inventory,schemaDigest,upload:(r,b)=>uploadStaging(r,b,resolve(process.env.RUNNER_TEMP,'rooz-built/dist')),version:id=>cf(p+'/versions/'+id),fence,pending:()=>Object.assign(report,{status:'activation-outcome-unknown'}),activate:async id=>(await cf(p+'/deployments',{method:'POST',body:{strategy:'percentage',versions:[{version_id:id,percentage:100}],annotations:{'workers/message':'Reviewed '+action+' '+r.sourceSha}}})).id,note:()=>Object.assign(report,{status:'activated-not-yet-verified'}),health,delay:()=>sleep(5000)});Object.assign(report,{health:result.health,status:'healthy'});}
 finally{const dir=resolve(process.env.RUNNER_TEMP,'release-report');mkdirSync(dir,{recursive:true});writeFileSync(join(dir,'report.json'),JSON.stringify(report,null,2));appendFileSync(process.env.GITHUB_STEP_SUMMARY,'### Roozama release\n```json\n'+JSON.stringify(report,null,2)+'\n```\n');}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(e.message);process.exitCode=1;});
