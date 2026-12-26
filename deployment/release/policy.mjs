import {createHash} from 'node:crypto';
import {lstatSync,readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
export const REPO='ramanrohani/rooz-app',REPO_ID='1464078734',BRANCH='feature/multiuser-staging';
export const CONTROL='roozama-release-ci/release-checks',ACCOUNT='ab5fe0581d2bc199e6550ddaaef27565';
export const TARGETS=Object.freeze({
 staging:{name:'rooz-staging',id:'35219bdecabf490da1592883bc8cd5c0',host:'therealraman.shop',zone:'e4a5adeb314f5b0a3aa6973d84bb521c',db:{DB:'025e94e3-8371-4dd3-8d61-b5f32070f355',DELETION_LEDGER_DB:'535acfcb-8760-420b-9461-694961d5d39d',DELETION_CHECKPOINT_DB:'76a6e43e-be4f-4aed-944b-9221cad91c4e'},crons:['* * * * *']},
 production:{name:'roozama-public-calendar',id:'72ffda4e668e4394a7340da0e074bafd',host:'roozama.ir',zone:'78fb7949d972e1c1ac886fb38734d897',db:{},crons:[]}
});
export const SHA=/^[a-f0-9]{40}$/, DIGEST=/^[a-f0-9]{64}$/,UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export function must(condition,msg){if(!condition)throw Error(msg);}
export const digest=b=>createHash('sha256').update(b).digest('hex');
export const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
export const eq=(a,b)=>canonical(a)===canonical(b);
export const same=(a,b)=>eq([...a].sort(),[...b].sort());
export function treeHash(root){const parts=[];const walk=(dir,prev='')=>{for(const n of readdirSync(dir).sort()){must(!/[\x00-\x1f\\]/.test(n)&&n!=='.git'&&!/^\.dev\.vars|^\.env($|\.)/.test(n),'unapproved artifact filename');const p=join(dir,n),name=prev+n,s=lstatSync(p);if(s.isDirectory())walk(p,name+'/');else{must(s.isFile()&&s.nlink===1,'invalid artifact entry');parts.push([name,digest(readFileSync(p))]);}}};must(lstatSync(root).isDirectory(),'missing artifact');walk(root);must(parts.length>0,'empty artifact');return digest(canonical(parts));}
export function verifyContext(env,stage,action){
 const label=env.GITHUB_WORKFLOW_REF,ref='refs/heads/'+BRANCH;
 must(Object.hasOwn(TARGETS,stage)&&['release','rollback'].includes(action),'unknown target/action');
 must(env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===REPO&&env.GITHUB_REPOSITORY_ID===REPO_ID&&env.GITHUB_REF===ref&&env.GITHUB_REF_PROTECTED==='true'&&SHA.test(env.GITHUB_SHA)&&label===REPO+'/.github/workflows/managed-release.yml@'+ref,'untrusted workflow or ref');
 must(env.GITHUB_EVENT_NAME==='workflow_dispatch'||(env.GITHUB_EVENT_NAME==='push'&&stage==='staging'&&action==='release'),'unauthorized event');
 if(stage==='production')must(env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_RUN_ATTEMPT==='1','production needs manual dispatch');
}
export function verifyReceipt(r,target,action,controlSha,now=Date.now()){
 const t=TARGETS[target];must(t&&r?.format==='rooz-release/v1'&&r.controlRepo===REPO&&r.controlSha===controlSha&&SHA.test(controlSha)&&r.target===target&&r.action===action&&r.workerId===t.id&&r.hostname===t.host&&r.account===ACCOUNT,'wrong release scope');
 const issued=Date.parse(r.issuedAt),end=Date.parse(r.expiresAt);must(Number.isFinite(issued)&&issued<=now&&end>now&&end-issued<=24*3600000,'receipt expired or invalid');
 must(UUID.test(r.previousDeployment)&&UUID.test(r.previousVersion)&&SHA.test(r.sourceSha)&&r.schemaCompatible===true&&r.nonDestructive===true,'release record incomplete');
 if(target==='staging'){
  must(r.sourceRepo===REPO&&[r.buildRunId,r.buildAttempt,r.artifactId].every(x=>Number.isSafeInteger(x)&&x>0)&&DIGEST.test(r.archiveSha256)&&DIGEST.test(r.artifactSha256)&&DIGEST.test(r.lockfileSha256)&&DIGEST.test(r.schemaSha256)&&DIGEST.test(r.recoveryManifestSha256)&&r.offlineRestoreVerified===true&&r.retainedKeyringVerified===true&&r.checkpointVerified===true&&eq(r.databaseIds,t.db),'staging evidence missing');
  if(action==='release')must(r.sourceSha===controlSha,'staging release source mismatch');
  if(action==='rollback')must(r.sourceSha!==controlSha&&r.codeOnlyRollbackReviewed===true,'rollback not reviewed');
 }else{
  must(r.artifactKind==='public-calendar-only'&&r.independentlyVerifiedBuild===true&&typeof r.sourceRepo==='string'&&/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(r.sourceRepo)&&UUID.test(r.versionId)&&r.versionId!==r.previousVersion&&DIGEST.test(r.scriptEtag)&&DIGEST.test(r.sitemapSha256)&&DIGEST.test(r.staticAssetSha256)&&/^\/(?:assets|_next\/static)\/[a-zA-Z0-9._/-]+$/.test(r.staticAssetPath)&&!r.staticAssetPath.includes('..')&&eq(r.databaseIds,{})&&r.noAuthCutover===true,'calendar proof missing');
  if(action==='rollback')must(r.codeOnlyRollbackReviewed===true,'rollback not reviewed');
 }
 return r;
}
export function verifySourceProtection(bp,owners){
 const rules=bp?.required_pull_request_reviews,skip=rules?.bypass_pull_request_allowances;
 must(bp?.enforce_admins?.enabled===true&&bp.allow_force_pushes?.enabled===false&&bp.allow_deletions?.enabled===false&&rules?.require_code_owner_reviews===true&&rules.dismiss_stale_reviews===true&&rules.required_approving_review_count>=1&&(!skip||['users','teams','apps'].every(k=>Array.isArray(skip[k])&&skip[k].length===0)),'protected controller owner review not proved');
 const checks=bp.required_status_checks?.checks;must(Array.isArray(checks)&&['verify','Code quality and security analysis'].every(context=>checks.some(x=>x.context===context&&x.app_id===15368)),'trusted required CI contexts missing');
 const lines=owners.split(/\r?\n/).filter(x=>x&&!x.startsWith('#'));const required=['/.github/','/deployment/','/scripts/','/staging-migrations/','/deletion-ledger-migrations/','/package.json','/package-lock.json','/tests/cicd-*'];must(eq(lines,required.map(x=>x+' @ramanrohani')),'unreviewed CODEOWNERS policy');
}
export function verifyProtection(env,policies,target){
 must(env.name===target&&env.deployment_branch_policy?.custom_branch_policies===true&&Array.isArray(policies)&&policies.length===1&&policies[0].name===BRANCH&&policies[0].type==='branch','environment must allow only release branch');
 if(target==='production'){const rules=env.protection_rules.filter(x=>x.type==='required_reviewers');must(env.can_admins_bypass===false&&rules.length===1&&rules[0].reviewers?.length===1&&rules[0].reviewers[0].type==='User'&&rules[0].reviewers[0].reviewer?.login==='ramanrohani'&&rules[0].reviewers[0].reviewer.id===77896455,'production needs non-bypassable owner approval');}
}
export function verifyApproval(approvals,envId){must(Array.isArray(approvals)&&approvals.some(r=>r.state==='approved'&&r.user?.login==='ramanrohani'&&r.user.id===77896455&&r.environments?.some(e=>e.id===envId&&e.name==='production')),'no owner approval on this workflow run');}
export function verifyTopology(target,snap){
 const t=TARGETS[target],x=snap.worker;must(x?.id===t.id&&x.name===t.name&&same(x.references.domains.map(v=>v.hostname),[t.host]),'Worker ownership/domain drift');
 must(snap.domain.service===t.name&&snap.domain.hostname===t.host&&snap.domain.environment==='production'&&snap.domain.zone_id===t.zone,'domain points elsewhere');
 must(snap.subdomain?.previews_enabled===false&&snap.subdomain.enabled===(target==='staging'),'preview or workers.dev exposure changed');
 must(!snap.routes.length&&same(snap.schedules.map(s=>s.cron),t.crons),'route or Cron drift');
 must(snap.active.versions.length===1&&snap.active.versions[0].percentage===100&&snap.active.versions[0].version_id===snap.version.id,'split or unknown active deployment');
 return true;
}
const secretSet=['ADMIN_TOTP_KEY','DELETION_LEDGER_DATA_KEYS','DELETION_LEDGER_ENCRYPTION_KEY','GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','GOOGLE_TOKEN_ENCRYPTION_KEY','MAIL_API_KEY','TELEGRAM_BOT_TOKEN','TELEGRAM_WEBHOOK_SECRET'];
export function bindingMap(v){const b=v.resources?.bindings;must(Array.isArray(b)&&new Set(b.map(x=>x.name)).size===b.length,'invalid version metadata');return Object.fromEntries(b.map(y=>[y.name,y]));}
export function verifyRuntime(target,v){
 const prod=target==='production',r=v.resources?.script_runtime,a=r?.assets;
 must(r?.compatibility_date===(prod?'2026-12-01':'2026-05-15')&&eq(r.compatibility_flags,['nodejs_compat'])&&r.usage_model==='standard'&&same(v.resources.script.handlers,prod?['fetch']:['fetch','scheduled']),'Worker runtime/handler mismatch');
 must(a?.base_path==='/'&&a.serve_directly===!prod&&a.raw_run_worker_first===prod&&(!prod||(a.html_handling==='none'&&a.not_found_handling==='none')),'Worker asset routing mismatch');return r;
}
export function verifyProposedBindingTypes(active,proposed){
 const old=bindingMap(active);must(Array.isArray(proposed)&&new Set(proposed.map(x=>x.name)).size===proposed.length,'non-unique proposed binding');
 for(const b of proposed){must(old[b.name]&&old[b.name].type===b.type&&b.type!=='secret_text','binding collides with or changes existing type');}
}
export function verifyBindings(target,v){verifyRuntime(target,v);const t=TARGETS[target],b=bindingMap(v),all=Object.values(b);
 const db=Object.fromEntries(all.filter(x=>x.type==='d1').map(x=>[x.name,x.id??x.database_id]));must(eq(db,t.db),'wrong database bindings');
 if(target==='production'){must(same(Object.keys(b),['ASSETS','PUBLIC_ONLY_ARMED'])&&b.ASSETS.type==='assets'&&b.PUBLIC_ONLY_ARMED.type==='plain_text'&&b.PUBLIC_ONLY_ARMED.text==='true','not the asset-only public calendar');}
 else {must(same(all.filter(x=>x.type==='secret_text').map(x=>x.name),secretSet)&&all.every(x=>['plain_text','assets','secret_text','d1'].includes(x.type)),'unsafe staging binding set');must(b.APP_ORIGIN?.text==='https://'+t.host&&b.APP_ENV?.text==='staging'&&b.AUTH_MODE?.text==='multiuser'&&b.ACCOUNT_DELETION_ENABLED?.text==='true'&&b.ACCOUNT_DELETION_DEDICATED_CRON?.text!=='true','unsafe staging runtime state');}
 return b;
}
export function verifyPreserved(before,after,source){const b=verifyBindings('staging',before),c=verifyBindings('staging',after);must(c.ROOZ_RELEASE_SHA?.text===source,'new version missing source SHA');const omit=x=>Object.fromEntries(Object.entries(x).filter(([k])=>k!=='ROOZ_RELEASE_SHA'));must(eq(before.resources.script_runtime,after.resources.script_runtime),'version-specific runtime options changed');must(eq(omit(b),omit(c)),'live settings/secret or DB bindings changed');}
export function verifyPrior(snapshot,r){must(snapshot.active.id===r.previousDeployment&&snapshot.version.id===r.previousVersion,'active release drift since review');}
