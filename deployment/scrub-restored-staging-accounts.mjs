import {readFileSync,statSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {build} from 'esbuild';

const [flag,snapshot,ledger]=process.argv.slice(2);
if(flag!=='--isolated-staging-snapshot'||!snapshot||!ledger||!statSync(snapshot).isFile()){
 throw Error('Usage: node deployment/scrub-restored-staging-accounts.mjs --isolated-staging-snapshot SNAPSHOT.sqlite LEDGER.json');
}
const input=JSON.parse(readFileSync(ledger,'utf8'));
const rows=Array.isArray(input)&&Array.isArray(input[0]?.results)?input[0].results:input;
if(!Array.isArray(rows)||!rows.every(r=>/^[0-9a-f-]{36}$/i.test(r?.user_id)&&/^[0-9a-f]{64}$/.test(r?.receipt_hash)&&Number.isSafeInteger(r?.deleted_at))){
 throw Error('Invalid independent deletion ledger.');
}
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const {outputFiles}=await build({entryPoints:[resolve(root,'lib/account-data.ts')],platform:'node',bundle:true,format:'esm',write:false});
const {replayAccountDeletion}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const sql=new DatabaseSync(snapshot);
const db={
 prepare(query){return {bind(...values){return {run(){const r=sql.prepare(query).run(...values);return {meta:{changes:Number(r.changes)}}}}}}},
 async batch(statements){
  sql.exec('BEGIN IMMEDIATE');
  try{const results=statements.map(statement=>statement.run());sql.exec('COMMIT');return results}
  catch(error){sql.exec('ROLLBACK');throw error}
 },
};
try{
 if(!sql.prepare("SELECT 1 FROM sqlite_master WHERE name='mu_account_deletions' AND type='table'").get())throw Error('Apply 0011 to the isolated snapshot first.');
 for(const row of rows)await replayAccountDeletion(db,row);
 const lookup=sql.prepare('SELECT 1 FROM mu_users WHERE id=? UNION ALL SELECT 1 FROM mu_sessions WHERE user_id=?');
 if(rows.some(row=>lookup.get(row.user_id,row.user_id))||sql.prepare('PRAGMA foreign_key_check').get()){
  throw Error('Restore checks failed. Keep the snapshot offline.');
 }
 console.log(JSON.stringify({replayed:rows.length,restoredAccountsWithDeletionRecords:0,foreignKeyCheck:'ok'}));
}finally{sql.close()}
