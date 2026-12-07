import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {getPlatformProxy} from 'wrangler';

if(process.argv.length!==3||process.argv[2]!=='--initialize-approved-staging-ledger'){
 throw Error('Approve initialization of the two dedicated Staging ledger databases first.');
}
const root=fileURLToPath(new URL('../',import.meta.url));
const settings=JSON.parse(readFileSync(join(root,'deployment/wrangler.staging.json'),'utf8'));
assert.equal(settings.name,'rooz-staging');
const databases=settings.d1_databases.filter(row=>['DELETION_LEDGER_DB','DELETION_CHECKPOINT_DB'].includes(row.binding));
assert.deepEqual(databases.map(row=>[row.database_name,row.database_id]),[
 ['rooz-staging-deletion-ledger','535acfcb-8760-420b-9461-694961d5d39d'],
 ['rooz-staging-deletion-checkpoint','76a6e43e-be4f-4aed-944b-9221cad91c4e'],
]);
const {DELETION_LEDGER_ENCRYPTION_KEY:key,DELETION_LEDGER_DATA_KEYS:dataKeys}=process.env;
assert.ok(key&&dataKeys);
const dir=mkdtempSync(join(tmpdir(),'rooz-staging-ledger-init-'));
const configPath=join(dir,'wrangler.json');
writeFileSync(configPath,JSON.stringify({
 name:'rooz-staging-ledger-init',compatibility_date:settings.compatibility_date,
 d1_databases:databases.map(row=>({...row,remote:true})),
}));
let proxy;
try{
 const outfile=join(dir,'ledger.mjs');
 await build({
  stdin:{contents:"export * from './lib/account-deletion-ledger';export * from './lib/deletion-ledger-d1';",resolveDir:root},
  outfile,platform:'node',format:'esm',bundle:true,
 });
 const api=await import(pathToFileURL(outfile).href);
 proxy=await getPlatformProxy({configPath,persist:false,remoteBindings:true});
 const {DELETION_LEDGER_DB:records,DELETION_CHECKPOINT_DB:checkpoints}=proxy.env;
 const store=api.createD1LedgerStore(records,checkpoints);
 await api.initializeDeletionLedger(store,key,{dataKeys});
 const head=await store.get('manifest.json');
 assert.ok(head);
 const remoteBackup=api.createD1LedgerBackupReader(checkpoints);
 await api.loadAndVerifyLedger(remoteBackup,key,{dataKeys,expectedManifestSha256:head.etag});
 console.log('Authenticated Staging ledger initialized and verified against its independent Cloudflare D1 backup.');
}finally{
 await proxy?.dispose();
 rmSync(dir,{recursive:true,force:true});
}
