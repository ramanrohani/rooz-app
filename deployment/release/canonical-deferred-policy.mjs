// Separate signed staging-only review/completion evidence. Never authorizes a deploy,
// route mutation, migration, normal release or Production. Existing controller untouched.
import {createPublicKey,verify} from 'node:crypto';
import {canonical,must,SHA,DIGEST} from './policy.mjs';
const pre=['hostedCI','immutableArtifact','exactFreshDbIsolation','authenticatedBackupRecoveryCheckpoint','keyPreservation','googleTelegramScopeEmpty','normalAuthSynthetic','dedicatedDeletion45And40Synthetic','sameOriginNewDbOfflineSafety','exclusiveWriter','oldWorkerAndBotPreservation','exactCustomDomainRollbackPlan','ownerApproval'];
const post=[...pre,'activeWorkerAndCanonicalRoute','actualMailDeliveryAndSignupLogin','actualBoundedTerminalDeletionWitness','nonDeferredAppAndAdminChecks','noGoogleOrNewTelegramTraffic','oldBotAndDbPreserved','productionUnchanged'];
export function canonicalDeferredEvidence(envelope,expected,key,now=Date.now()){
 const r=envelope?.record;must(r?.format==='rooz-canonical-deferred-staging/v1'&&r.target==='staging'&&['pre-cutover-review','post-cutover-completion'].includes(r.phase),'wrong scope');
 must(r.origin==='https://therealraman.shop'&&r.origin===expected?.origin&&SHA.test(expected?.sourceSha)&&r.sourceSha===expected.sourceSha&&DIGEST.test(expected?.artifactSha256)&&r.artifactSha256===expected.artifactSha256&&r.workerId===expected.workerId&&typeof r.workerId==='string'&&r.workerId.length>0&&r.oldWorkerId===expected.oldWorkerId&&typeof r.oldWorkerId==='string'&&r.oldWorkerId.length>0&&r.oldWorkerId!==r.workerId,'wrong artifact or worker');
 const dbs=r.databaseIds;must(dbs&&Object.keys(dbs).sort().join(',')==='DB,DELETION_CHECKPOINT_DB,DELETION_LEDGER_DB'&&Object.values(dbs).every(v=>/^[a-f0-9-]{36}$/.test(v))&&new Set(Object.values(dbs)).size===3&&canonical(dbs)===canonical(expected.databaseIds),'wrong fresh D1 scope');
 must(canonical(r.deferrals)===canonical(['google-calendar','telegram'])&&r.normalHealthReady===false&&r.productionUntouched===true&&r.preserveOldDbAndKeys===true&&r.ownerApprovedExactScope===true,'wrong deferral or preservation scope');
 const issued=Date.parse(r.issuedAt),expires=Date.parse(r.expiresAt);must(Number.isFinite(issued)&&issued<=now&&expires>now&&expires-issued<=3600000,'stale evidence');
 must(typeof envelope.signature==='string'&&/^[A-Za-z0-9+/]{86}==$/.test(envelope.signature),'signature format');const pub=createPublicKey(key);must(pub.asymmetricKeyType==='ed25519'&&verify(null,Buffer.from(canonical(r)),pub,Buffer.from(envelope.signature,'base64')),'untrusted evidence');
 const required=r.phase==='pre-cutover-review'?pre:post;must(r.proofs&&Object.keys(r.proofs).length===required.length&&required.every(p=>DIGEST.test(r.proofs[p])),'missing independent evidence');
 return {preCutoverEvidenceComplete:true,limitedCompletionEvidenceComplete:r.phase==='post-cutover-completion',googleCalendar:'deferred',telegram:'deferred',normalHealthReady:false,normalReleaseAuthorized:false,routeChangeAuthorized:false,deploymentAuthorized:false,productionAuthorized:false};
}
