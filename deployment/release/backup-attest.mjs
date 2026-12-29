// On the owner's OFFLINE verifier. No private key handling. The signer signs the unsigned file externally.
import { lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ACCOUNT, DBS, REPO, TARGET, checkout, demand, digest, planDigest, verifyReceipt } from './backup-gate.mjs';

const root = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const hash = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
export function verifyScrubProof(proof, cap, custody, at) {
  demand(proof.kind === 'rooz.d1.deletion-recovery.v1' && proof.worker === TARGET && proof.account === ACCOUNT &&
    proof.sha === cap.sha && proof.run === custody.run && proof.captureSha256 === custody.captureSha256 &&
    proof.checkpointSha256 === custody.independentAuthenticatedCheckpointSha256 &&
    same(proof.databaseIds, DBS.map(d => d[2])) && same(proof.cipherSha256, cap.databases.map(d => d.cipherSha256)) &&
    Number.isFinite(Date.parse(proof.completedAt)) && Date.parse(proof.completedAt) >= Date.parse(cap.startedAt) &&
    Date.parse(proof.completedAt) <= Date.parse(at) && proof.networkDisabled === true && proof.originalKeyRingVerified === true &&
    proof.authenticatedManifestAndAllVersionsVerified === true && proof.activeAccountCountPreserved === true &&
    proof.resurrectedAccounts === 0 && proof.remainingSessions === 0 && proof.deletedPrivateRowsRemaining === 0 &&
    proof.foreignKeyViolations === 0 && hash(proof.privateDrillAuditSha256), 'deletion scrub report and capture binding');
}
export function assemble(cap, drill, custody, at, expected) {
  demand(cap.kind === 'rooz.d1.capture.v1' && cap.account === ACCOUNT && cap.worker === TARGET && cap.sha === expected.sha &&
    cap.databases?.length === 3 && drill.kind === 'rooz.d1.offline-drill.v1' && drill.databases?.length === 3 &&
    hash(drill.captureSha256) && drill.captureSha256 === custody.captureSha256 &&
    custody.kind === 'rooz.d1.owner-custody.v1' && custody.repository === REPO && custody.sha === expected.sha &&
    custody.worker === TARGET && custody.run === expected.run && Array.isArray(custody.plan) && custody.plan.length > 0 &&
    custody.immutableVersions?.length === 3 && custody.unchangedExclusiveMaintenance === true &&
    custody.recoveredOriginalAgeIdentityFromEscrow === true && custody.recoveredAllOriginalApplicationKeysFromEscrow === true &&
    hash(custody.independentAuthenticatedCheckpointSha256) && hash(custody.completedDeletionScrubProofSha256) &&
    custody.completedDeletionScrubProofSha256 === expected.scrubProofSha256, 'independent custody, scrub or escrow evidence');
  const planSha256 = planDigest(custody.plan);
  demand(expected.planSha256 === planSha256, 'independently approved plan');
  const databases = DBS.map(([binding,name,id],i) => {
    const d = cap.databases[i], v = custody.immutableVersions[i], local = drill.databases[i];
    demand(d.binding === binding && d.name === name && d.id === id && v.binding === binding && v.id === id &&
      hash(v.versionRecordSha256) && v.cipherSha256 === d.cipherSha256 && d.cipherSha256 === local.restore.recoveredCipherSha256 &&
      local.id === id && local.binding === binding && same(local.applied, d.applied) &&
      local.restore.sourceInventorySha256 === d.sourceInventorySha256, 'capture and independently retained restore mismatch');
    return {binding,name,id,timeTravelBookmark:d.timeTravelBookmark,capturedAt:d.capturedAt,cipherSha256:d.cipherSha256,
      retainedVersionSha256:v.versionRecordSha256,restore:local.restore,applied:local.applied};
  });
  const expiresAt = new Date(Date.parse(cap.startedAt) + 900000).toISOString();
  demand(Date.parse(cap.startedAt) <= Date.parse(drill.verifiedAt) && Date.parse(drill.verifiedAt) <= Date.parse(at) &&
    Date.parse(at) < Date.parse(expiresAt), 'backup evidence expired');
  return {kind:'rooz.d1.pre-migration.v1',repository:REPO,worker:TARGET,account:ACCOUNT,sha:expected.sha,run:expected.run,
    startedAt:cap.startedAt,verifiedAt:at,expiresAt,plan:custody.plan,planSha256,databases,
    escrow:{encryptedExportKeyRecovered:true,deletionKeysRecovered:true,checkpointSha256:custody.independentAuthenticatedCheckpointSha256,
      scrubProofSha256:custody.completedDeletionScrubProofSha256},maintenance:'all-writers-and-crons-quiesced-until-migration'};
}
function main() {
  const step = process.argv[2];
  demand(process.argv.length === 3 && ['prepare','seal'].includes(step), 'explicit offline step');
  const dir = realpathSync(process.env.ROOZ_OFFLINE_RESTORED_PARENT);
  demand(lstatSync(dir).isDirectory() && (lstatSync(dir).mode & 0o077) === 0 &&
    !(dir + sep).startsWith(root + sep), 'private evidence location');
  function read(name, limit = 65536) {
    const file = resolve(dir,name);
    const stat = lstatSync(file);
    demand(stat.isFile() && stat.size <= limit && (stat.mode & 0o077) === 0, 'private bounded evidence file');
    return readFileSync(file);
  }
  const env = process.env;
  const expected = {repo:env.GITHUB_REPOSITORY,target:env.ROOZ_RELEASE_TARGET,sha:env.ROOZ_RELEASE_SHA,
    run:env.ROOZ_RELEASE_RUN_ID,planSha256:env.ROOZ_MIGRATION_PLAN_SHA256,publicKey:env.ROOZ_BACKUP_VERIFY_KEY};
  demand(expected.repo === REPO && expected.target === TARGET && /^[1-9]\d{0,19}:[1-9]\d{0,5}$/.test(expected.run || ''), 'protected context');
  const catalog = checkout(expected.sha);
  if (step === 'prepare') {
    const cap = read('capture.json'), drill = JSON.parse(read('restore.json')), custody = JSON.parse(read('custody.json'));
    demand(digest(cap) === drill.captureSha256 && digest(cap) === env.ROOZ_EXPECTED_CAPTURE_SHA256, 'independently pinned capture');
    const data = JSON.parse(cap), proof = read('deletion-recovery-proof.json'), when = new Date().toISOString();
    expected.scrubProofSha256 = digest(proof);
    verifyScrubProof(JSON.parse(proof), data, custody, when);
    const r = assemble(data,drill,custody,when,expected);
    writeFileSync(resolve(dir,'receipt.payload'), JSON.stringify(r), {flag:'wx',mode:0o600});
    console.log('Unsigned receipt prepared. Review all evidence, then sign receipt.payload outside the checkout.');
  } else {
    const envelope = {payload:read('receipt.payload').toString('base64url'),signature:read('receipt.sig',64).toString('base64url')};
    verifyReceipt(envelope,expected,catalog);
    writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(envelope),{flag:'wx',mode:0o600});
    console.log('Externally signed receipt verified and sealed. No migration was run.');
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch { console.error('Offline backup attestation blocked. No migration was run.'); process.exitCode=1; }
}
