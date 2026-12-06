import {execFileSync} from 'node:child_process';
import {copyFileSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {database,config,wrangler,readinessQuery,assertMigrationReadiness,checkRemoteReadiness} from './staging-d1.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const migration='0011_account_deletion.sql';
const mode=process.argv[2];
if(!['--check','--apply-to-rooz-staging'].includes(mode)||process.argv.length!==3){
 throw Error('Use --check or --apply-to-rooz-staging after Staging release approval.');
}
execFileSync(process.execPath,['deployment/check-staging.mjs'],{cwd:root,stdio:'inherit'});
const settings=JSON.parse(readFileSync(join(root,config),'utf8'));
const target=settings.d1_databases[0];
const identity=JSON.parse(wrangler(['d1','info',database,'--config',config,'--json']));
if(identity.uuid!==target.database_id||identity.name!==database)throw Error('Cloudflare did not confirm the pinned Staging D1 identity.');
const result=JSON.parse(wrangler(['d1','execute',database,'--remote','--config',config,'--command',readinessQuery,'--json']));
const row=result[0]?.success===true?result[0].results?.[0]:null;
if(row?.deletion_migration===1){
 assertMigrationReadiness(row);
 console.log('Staging 0011 is already applied and verified.');
 process.exit(0);
}
if(row?.google_migration!==1||row?.google_tables!==4||row?.deletion_columns!==0||row?.deletion_index!==0){
 throw Error('Expected applied 0010 and a clean 0011 pending state. Resolve schema drift before writing.');
}
const dir=mkdtempSync(join(tmpdir(),'rooz-staging-0011-'));
try{
 const isolatedConfig=join(dir,'wrangler.json');
 writeFileSync(isolatedConfig,JSON.stringify({
  name:database,compatibility_date:settings.compatibility_date,d1_databases:[{...target,migrations_dir:'.'}],
 }));
 copyFileSync(join(root,'staging-migrations',migration),join(dir,migration));
 const common=[database,'--remote','--config',isolatedConfig];
 const pending=wrangler(['d1','migrations','list',...common]);
 const names=pending.match(/\b\d{4}_[a-z_]+\.sql\b/g)||[];
 if(names.length!==1||names[0]!==migration)throw Error('The filtered migration plan does not contain exactly 0011.');
 console.log('Staging migration plan contains only 0011. Unrelated 0009 is excluded.');
 if(mode==='--apply-to-rooz-staging'){
  const {bookmark}=JSON.parse(wrangler(['d1','time-travel','info',database,'--config',config,'--json']));
  if(typeof bookmark!=='string'||!/^[0-9a-f]+(?:-[0-9a-f]+)+$/i.test(bookmark))throw Error('Fresh recovery bookmark was not confirmed.');
  console.log(`Pre-migration Staging recovery bookmark: ${bookmark}`);
  wrangler(['d1','migrations','apply',...common],{publish:true});
  checkRemoteReadiness();
 }
}finally{rmSync(dir,{recursive:true,force:true})}
