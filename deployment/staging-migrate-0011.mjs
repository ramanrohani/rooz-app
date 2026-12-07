import {execFileSync} from 'node:child_process';
import {copyFileSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {database,config,wrangler,readRemoteReadiness,assertFeedbackReadiness,assertMigrationReadiness,assertMigrationPending,checkRemoteReadiness} from './staging-d1.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const deletion='0011_account_deletion.sql';
const feedback='0012_feedback_system.sql';
const mode=process.argv[2];
if(!['--check','--apply-to-rooz-staging'].includes(mode)||process.argv.length!==3){
 throw Error('Use --check or --apply-to-rooz-staging after Staging release approval.');
}
execFileSync(process.execPath,['deployment/check-staging.mjs'],{cwd:root,stdio:'inherit'});
const settings=JSON.parse(readFileSync(join(root,config),'utf8'));
const target=settings.d1_databases[0];
const identity=JSON.parse(wrangler(['d1','info',database,'--config',config,'--json']));
if(identity.uuid!==target.database_id||identity.name!==database)throw Error('Cloudflare did not confirm the pinned Staging D1 identity.');
const row=readRemoteReadiness();
if(row?.deferred_migration!==0)throw Error('Expected 0009 to remain deferred.');
if(row?.deletion_migration===1)assertMigrationReadiness(row);
else assertMigrationPending(row);
if(row.feedback_migration===1){
 assertMigrationReadiness(row);
 assertFeedbackReadiness(row);
 console.log('Approved Staging migrations 0011 and 0012 are already applied and verified.');
 process.exit(0);
}
if(row.feedback_migration!==0||row.feedback_tables!==0||row.feedback_storage_triggers!==0){
 throw Error('Expected a clean 0012 pending state. Resolve schema drift before writing.');
}
const migrations=row.deletion_migration===1?[feedback]:[deletion,feedback];
const dir=mkdtempSync(join(tmpdir(),'rooz-staging-0011-'));
try{
 const isolatedConfig=join(dir,'wrangler.json');
 writeFileSync(isolatedConfig,JSON.stringify({
  name:database,compatibility_date:settings.compatibility_date,d1_databases:[{...target,migrations_dir:'.'}],
 }));
 for(const migration of migrations)copyFileSync(join(root,'staging-migrations',migration),join(dir,migration));
 const common=[database,'--remote','--config',isolatedConfig];
 const pending=wrangler(['d1','migrations','list',...common]);
 const names=pending.match(/\b\d{4}_[a-z_]+\.sql\b/g)||[];
 if(JSON.stringify(names)!==JSON.stringify(migrations))throw Error('The filtered migration plan differs from the approved pending migrations.');
 console.log(`Verified pending Staging migrations: ${names.join(', ')}`);
 if(mode==='--apply-to-rooz-staging'){
  const {bookmark}=JSON.parse(wrangler(['d1','time-travel','info',database,'--config',config,'--json']));
  if(typeof bookmark!=='string'||!/^[0-9a-f]+(?:-[0-9a-f]+)+$/i.test(bookmark))throw Error('Fresh recovery bookmark was not confirmed.');
  console.log(`Pre-migration Staging recovery bookmark: ${bookmark}`);
  wrangler(['d1','migrations','apply',...common],{publish:true});
  checkRemoteReadiness();
  if(readRemoteReadiness()?.deferred_migration!==0)throw Error('Deferred migration 0009 status changed.');
 }
}finally{rmSync(dir,{recursive:true,force:true})}
