// Established integration-deferred Staging only. No cutover, migration, or production operation.
import {REPO,ACCOUNT,TARGETS,SHA,UUID,DIGEST,must,canonical,digest,eq,same,bindingMap,verifyContext,verifyPrior} from './policy.mjs';
export const SCOPE_SHA256='0ae5b833a9a25e6c974a57497fabb6f4bccfbe447ef391499daa72aa490aca41';
export const SHA_VARS=['ROOZ_RELEASE_SHA','STAGING_GOOGLE_DISABLED_APPROVED_SHA','STAGING_TELEGRAM_DISABLED_APPROVED_SHA'];
export const ROLES=['DB','DELETION_LEDGER_DB','DELETION_CHECKPOINT_DB'];
export const scopeHash=r=>digest(canonical({workerName:r.workerName,workerId:r.workerId,databaseIds:r.databaseIds}));
export function verifyCanonicalContext(env) {
 verifyContext(env,'staging','release');
 must(env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_RUN_ATTEMPT==='1'&&env.ROOZ_CANONICAL_RELEASES==='enabled','canonical release needs explicit first-attempt dispatch and opt-in');
}
export function verifyCanonicalReceipt(r,sha,now=Date.now(),pin=SCOPE_SHA256){
 must(r?.format==='rooz-release/canonical-deferred/v1'&&r.controlRepo===REPO&&r.controlSha===sha&&SHA.test(sha)&&r.sourceRepo===REPO&&r.sourceSha===sha&&r.target==='staging'&&r.action==='release'&&r.hostname===TARGETS.staging.host&&r.account===ACCOUNT,'wrong canonical release scope');
 must(typeof r.workerName==='string'&&/^rooz-staging-fresh-[a-f0-9]+$/.test(r.workerName)&&/^[a-f0-9]{32}$/.test(r.workerId)&&r.databaseIds&&same(Object.keys(r.databaseIds),ROLES)&&Object.values(r.databaseIds).every(x=>UUID.test(x))&&new Set(Object.values(r.databaseIds)).size===3&&scopeHash(r)===pin,'canonical identity pin mismatch');
 const issued=Date.parse(r.issuedAt),end=Date.parse(r.expiresAt);
 must(Number.isFinite(issued)&&issued<=now&&end>now&&end-issued<=3600000,'canonical record expired or invalid');
 must(UUID.test(r.previousDeployment)&&UUID.test(r.previousVersion)&&SHA.test(r.previousSourceSha)&&[r.buildRunId,r.buildAttempt,r.artifactId].every(x=>Number.isSafeInteger(x)&&x>0),'canonical prior/artifact incomplete');
 for(const k of ['archiveSha256','artifactSha256','lockfileSha256','schemaSha256','recoveryManifestSha256','terminalDeletionWitnessSha256','exclusiveWriterProofSha256','oldWorkerBotProofSha256','unrelatedWorkerProofSha256','routeSha256','activeBindingSha256','retainedKeyringProofSha256','checkpointProofSha256','rollbackPlanSha256','escrowScrubProofSha256'])must(DIGEST.test(r[k]),'missing digest: '+k);
 for(const k of ['schemaCompatible','nonDestructive','offlineRestoreVerified','retainedKeyringVerified','checkpointVerified','ownerApprovedExactScope','noMigration','oldWorkerBotPreserved','productionUntouched','googleDeferred','telegramDeferred','exclusiveWriterVerified','preserveOldDbAndKeys','encryptedExportKeyRecovered','deletionKeysRecovered'])must(r[k]===true,'canonical evidence missing: '+k);
 must(r.reviewedRollbackVersion===r.previousVersion&&r.normalHealthReady===false&&r.externalProofRequired===true,'limited runtime must stay distinct from full health');
 const backup=r.backup;must(backup&&same(Object.keys(backup),ROLES),'three independent encrypted database restore proofs required');
 const ciphertext=new Set(),retainedVersions=new Set();
 for(const role of ROLES){
 const b=backup[role],t=Date.parse(b?.restoredAt),capture=Date.parse(b?.capturedAt);
 must(b&&same(Object.keys(b),['databaseId','timeTravelBookmark','capturedAt','cipherSha256','retainedVersionSha256','restoreMethod','restoredCipherSha256','inventorySha256','restoredInventorySha256','integrity','foreignKeyViolations','restoredAt'])&&b.databaseId===r.databaseIds[role]&&/^[a-f0-9]{1,64}(?:-[a-f0-9]{1,64}){1,10}$/i.test(b.timeTravelBookmark)&&DIGEST.test(b.cipherSha256)&&DIGEST.test(b.retainedVersionSha256)&&!ciphertext.has(b.cipherSha256)&&!retainedVersions.has(b.retainedVersionSha256)&&b.restoreMethod==='off-provider-immutable-reread-age-decrypt-offline-sqlite'&&b.restoredCipherSha256===b.cipherSha256&&DIGEST.test(b.inventorySha256)&&b.restoredInventorySha256===b.inventorySha256&&b.integrity==='ok'&&b.foreignKeyViolations===0&&Number.isFinite(capture)&&Number.isFinite(t)&&capture<=t&&t<=issued&&issued-capture<=24*3600000,'encrypted offline backup/restore proof mismatch');
 ciphertext.add(b.cipherSha256);retainedVersions.add(b.retainedVersionSha256);
 }
 return r;
}
export function verifyCanonicalTopology(r,s){
 must(s.worker?.id===r.workerId&&s.worker.name===r.workerName&&same(s.worker.references.domains.map(v=>v.hostname),[r.hostname]),'canonical Worker ownership drift');
 must(s.domain?.service===r.workerName&&s.domain.hostname===r.hostname&&s.domain.environment==='production'&&s.domain.zone_id===TARGETS.staging.zone,'canonical hostname drift');
 must(s.subdomain?.enabled===false&&s.subdomain.previews_enabled===false&&Array.isArray(s.builds)&&s.builds.length===0,'unexpected exposure or independent trigger');
 must(s.routes.length===1&&s.routes[0].pattern==='https://'+r.hostname+'/api/telegram/webhook'&&s.routes[0].script===TARGETS.staging.name&&digest(canonical(s.routes))===r.routeSha256,'old Telegram route changed');
 must(same(s.schedules.map(s=>s.cron),['* * * * *','*/2 * * * *']),'canonical Cron drift');
 must(s.active.versions.length===1&&s.active.versions[0].percentage===100&&s.active.versions[0].version_id===s.version.id,'split or unknown deployment');
}
export function verifyCanonicalBindings(r,v,sha){
 const b=bindingMap(v),all=Object.values(b),runtime=v.resources.script_runtime,a=runtime?.assets;
 must(runtime?.compatibility_date==='2026-05-15'&&eq(runtime.compatibility_flags,['nodejs_compat'])&&runtime.usage_model==='standard'&&same(v.resources.script.handlers,['fetch','scheduled']),'canonical runtime mismatch');
 must(a?.base_path==='/'&&a.raw_run_worker_first===true&&a.serve_directly===false&&a.html_handling==='none'&&a.not_found_handling==='none','canonical asset routing mismatch');
 must(eq(Object.fromEntries(all.filter(x=>x.type==='d1').map(x=>[x.name,x.id??x.database_id])),r.databaseIds),'canonical D1 binding drift');
 must(all.every(x=>['plain_text','assets','secret_text','d1'].includes(x.type))&&same(all.filter(x=>x.type==='assets').map(x=>x.name),['ASSETS']),'unsafe binding type');
 must(same(all.filter(x=>x.type==='secret_text').map(x=>x.name),['ADMIN_TOTP_KEY','DELETION_LEDGER_DATA_KEYS','DELETION_LEDGER_ENCRYPTION_KEY','GOOGLE_TOKEN_ENCRYPTION_KEY','MAIL_API_KEY','PUSH_ENCRYPTION_KEY']),'unsafe canonical secret set');
 const plain=(k,v)=>b[k]?.type==='plain_text'&&b[k].text===v;
 for(const [k,v] of Object.entries({APP_ORIGIN:'https://'+r.hostname,APP_ENV:'staging',AUTH_MODE:'multiuser',ACCOUNT_DELETION_ENABLED:'true',ACCOUNT_DELETION_DEDICATED_CRON:'true',STAGING_GOOGLE_DISABLED:'true',STAGING_TELEGRAM_DISABLED:'true',MAIL_FROM:'Rooz <no-reply@therealraman.shop>'}))must(plain(k,v),'canonical binding mismatch: '+k);
 must(!['GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','GOOGLE_REDIRECT_URI','TELEGRAM_BOT_TOKEN','TELEGRAM_WEBHOOK_SECRET','DELETION_LEDGER_STORE'].some(k=>Object.hasOwn(b,k))&&b.MAINTENANCE_MODE?.text!=='true'&&b.CAMPAIGN_TELEGRAM_ENABLED?.text!=='true','canonical integration or maintenance drift');
 must(SHA.test(sha)&&SHA_VARS.every(k=>plain(k,sha)),'three SHA bindings not identical');
 return b;
}
export function verifyCanonicalPreserved(r,before,after){
 const b=verifyCanonicalBindings(r,before,r.previousSourceSha),c=verifyCanonicalBindings(r,after,r.sourceSha);
 const stable=x=>Object.fromEntries(Object.entries(x).filter(([k])=>!SHA_VARS.includes(k)));
 must(eq(stable(b),stable(c))&&eq(before.resources.script_runtime,after.resources.script_runtime),'canonical runtime or preserved binding changed');
}
export function verifyCanonicalPrior(r,s){
 verifyCanonicalTopology(r,s);verifyPrior(s,r);
 const b=verifyCanonicalBindings(r,s.version,r.previousSourceSha);
 must(digest(canonical(b))===r.activeBindingSha256,'active bindings no longer match signed review');
}
// Both endpoints MUST remain intentionally non-green; no generic acceptance of 503.
export function verifyCanonicalHealth(r,ordinary,limited){
 const [h,j]=[ordinary.body,limited.body];
 must(ordinary.status===503&&h.environment==='staging'&&h.revision===r.sourceSha&&h.code==='STAGING_INTEGRATION_NOT_CONFIGURED'&&h.status==='error'&&h.googleCalendar===false&&['cycleJournal','accountDeletion','feedback','feedbackStorage','accountDeletionEnabled','deletionLedgerReady'].every(k=>h[k]===true),'normal health is not the reviewed deferred state');
 must(limited.status===503&&j.environment==='staging'&&j.revision===r.sourceSha&&j.status==='limited-runtime-only'&&j.mode==='integration-deferred'&&j.code==='STAGING_GOOGLE_DEFERRED_RUNTIME_ONLY'&&['runtimeReady','dedicatedDeletionReady','externalProofRequired','mailConfigured','adminConfigured','telegramDeferred'].every(k=>j[k]===true)&&['googleCalendar','normalHealthReady','telegramConfigured'].every(k=>j[k]===false),'limited readiness/schema or deletion proof failed');
 must(ordinary.noStore===true&&limited.noStore===true&&limited.noIndex===true,'unsafe health caching or indexing');
}

// GET only: literal webhook is routed to the old Worker; the Telegram
// status path is served by canonical Staging and must remain explicitly deferred.
export function verifyCanonicalTelegram(webhook,limited){
 const b=limited.body;
 must(webhook.status===405,'old Telegram webhook GET no longer has expected status');
 must(limited.status===503&&b?.code==='STAGING_LIMITED_TELEGRAM_DEFERRED'&&b.configured===false&&b.connected===false&&limited.noStore===true&&limited.noIndex===true,'canonical Telegram GET is not safely deferred');
}
