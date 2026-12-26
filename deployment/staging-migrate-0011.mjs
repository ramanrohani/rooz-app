// Read-only legacy 0011/0012 planner. There is no enforceable all-writer lock in this
// deployment, so no receipt or CLI flag can arm the old Wrangler write path.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {DBS, planDigest, verifyFromEnvironment} from './release/backup-gate.mjs';
import {database,config,wrangler,readRemoteReadiness,assertFeedbackReadiness,assertMigrationReadiness,
 assertMigrationPending,assertTelegramReadiness} from './staging-d1.mjs';

const mode=process.argv[2];
if (process.argv.length!==3 || !['--check','--verify-backup-for-plan'].includes(mode)) {
 console.error('Live Staging migration is disabled: no continuous all-writer lock / single-use executor. Use --check read-only. See deployment/release/BACKUP.md.');
 process.exit(1);
}
const root=fileURLToPath(new URL('../',import.meta.url));
execFileSync(process.execPath,['deployment/check-staging.mjs'],{cwd:root,stdio:'inherit'});
const proof=mode==='--verify-backup-for-plan' ? verifyFromEnvironment() : null;
const histories=[];
for (const [,name,id] of DBS) {
 const ident=JSON.parse(wrangler(['d1','info',name,'--config',config,'--json']));
 if(ident.uuid!==id || ident.name!==name) throw Error('Pinned Staging D1 identity not confirmed.');
 // Do NOT call "migrations list": some Wrangler releases bootstrap a migration table.
 const response=JSON.parse(wrangler(['d1','execute',name,'--remote','--config',config,'--command',
  'SELECT name FROM d1_migrations ORDER BY id','--json']));
 if(response.length!==1 || response[0]?.success!==true || !Array.isArray(response[0].results))throw Error('Staging migration ledger unavailable.');
 histories.push(response[0].results.map(r=>r.name));
}
const row=readRemoteReadiness();
assertTelegramReadiness(row);
if(row?.deletion_migration===1)assertMigrationReadiness(row);
else assertMigrationPending(row);
let pending;
if(row.feedback_migration===1){
 assertMigrationReadiness(row);
 assertFeedbackReadiness(row);
 pending=[];
}else{
 if(row.feedback_migration!==0||row.feedback_tables!==0||row.feedback_storage_triggers!==0){
  throw Error('Unrecognized Staging 0012 schema; stopped without writes.');
 }
 pending=row.deletion_migration===1?['0012_feedback_system.sql']:['0011_account_deletion.sql','0012_feedback_system.sql'];
}
if (proof && (!pending.length || JSON.stringify(pending)!==JSON.stringify(proof.plan) ||
    planDigest(pending)!==proof.planSha256 || JSON.stringify(histories)!==JSON.stringify(proof.applied) ||
    Date.now()>=Date.parse(proof.expiresAt))) throw Error('Signed evidence does not match the fresh three-DB plan, or is expired.');
console.log(pending.length ? 'Read-only '+database+' candidate: '+pending.join(', ')+'. No migration was run.' :
 'Staging 0011 and 0012 already applied and verified. No migration was run.');
if (proof) console.log('Signed receipt matches read-only observations. This did not reserve a lock or authorize/apply a migration.');
