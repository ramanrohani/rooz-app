import {existsSync,readdirSync,readFileSync,statSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,timingSafeEqual} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {build} from 'esbuild';

const args=process.argv.slice(2);
const usage='Usage: node deployment/scrub-restored-staging-accounts.mjs --isolated-staging-snapshot SNAPSHOT.sqlite (--encrypted-ledger-dir LEDGER_DIR | LEDGER.json) --checkpoint-sha256 SHA256';

if(args[0]!=='--isolated-staging-snapshot'||!args[1]||!statSync(args[1]).isFile()){
 throw Error(usage);
}
const snapshot=args[1];
const checkpointIndex=args.indexOf('--checkpoint-sha256');
const expectedManifestSha256=checkpointIndex>=0?args[checkpointIndex+1]:'';
if(!/^[a-f0-9]{64}$/.test(expectedManifestSha256))throw Error(usage);
const sha256=value=>createHash('sha256').update(value).digest('hex');
const encryptedFlagIndex=args.indexOf('--encrypted-ledger-dir');
const encryptedLedgerDir=encryptedFlagIndex!==-1?args[encryptedFlagIndex+1]:null;
const legacyLedgerPath=encryptedFlagIndex===-1?args[2]:null;

if(!encryptedLedgerDir&&!legacyLedgerPath){
 throw Error(usage);
}

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const {outputFiles}=await build({entryPoints:[resolve(root,'lib/account-data.ts')],platform:'node',bundle:true,format:'esm',write:false});
const {replayAccountDeletion,replayLedgerDeletions,invalidateRestoredCredentials}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));

function createReadOnlyDirectoryLedgerStore(baseDir){
 const resolvedBase=resolve(baseDir);
 if(!existsSync(resolvedBase)||!statSync(resolvedBase).isDirectory()){
  throw Error('Encrypted ledger directory does not exist or is not a directory.');
 }
 const safePath=(key)=>{
  if(typeof key!=='string'||key.includes('..')||key.startsWith('/')||key.startsWith('\\')){
   throw Error('Unsafe ledger object key.');
  }
  const target=resolve(resolvedBase,key);
  const rel=relative(resolvedBase,target);
  if(rel.startsWith('..')||rel.includes(':\\'))throw Error('Ledger key escapes base directory.');
  return target;
 };
 const walk=(dir,prefix)=>{
  const out=[];
  if(!existsSync(dir))return out;
  for(const entry of readdirSync(dir,{withFileTypes:true})){
   const full=join(dir,entry.name);
   if(entry.isDirectory()){
    out.push(...walk(full,prefix));
   }else if(entry.isFile()){
    const rel=relative(resolvedBase,full).replaceAll('\\','/');
    if(rel.startsWith(prefix))out.push(rel);
   }
  }
  return out.sort((a,b)=>a.localeCompare(b,'en'));
 };
 return {
  async get(key){
   const target=safePath(key);
   if(!existsSync(target)||!statSync(target).isFile())return null;
   const value=readFileSync(target,'utf8');
   return {value,etag:sha256(value)};
  },
  async list(prefix){
   return walk(resolvedBase,prefix);
  },
 };
}

const sql=new DatabaseSync(snapshot);
const db={
 prepare(query){
  let params=[];
  return {
   bind(...values){params=values;return this},
   async first(){return sql.prepare(query).get(...params)||null},
   async all(){return {results:sql.prepare(query).all(...params)}},
   async run(){const r=sql.prepare(query).run(...params);return {meta:{changes:Number(r.changes)}}},
  };
 },
 async batch(statements){
  sql.exec('BEGIN IMMEDIATE');
  try{
   const results=[];
   for(const statement of statements)results.push(await statement.run());
   sql.exec('COMMIT');
   return results;
  }catch(error){
   sql.exec('ROLLBACK');
   throw error;
  }
 },
};

function clearRestoredAdminSessions(){
 if(!sql.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ops_sessions'").get())return 0;
 return Number(sql.prepare('DELETE FROM ops_sessions').run().changes);
}

try{
 if(!sql.prepare("SELECT 1 FROM sqlite_master WHERE name='mu_account_deletions' AND type='table'").get()){
  throw Error('Apply 0011 to the isolated snapshot first.');
 }
 if(encryptedLedgerDir){
  const masterKey=process.env.DELETION_LEDGER_ENCRYPTION_KEY;
  if(!masterKey){
   throw Error('DELETION_LEDGER_ENCRYPTION_KEY environment variable is required for encrypted ledger recovery.');
  }
  const store=createReadOnlyDirectoryLedgerStore(encryptedLedgerDir);
  const report=await replayLedgerDeletions(db,store,masterKey,{
   forbiddenKey:process.env.GOOGLE_TOKEN_ENCRYPTION_KEY,
   expectedManifestSha256,
   dataKeys:process.env.DELETION_LEDGER_DATA_KEYS,
  });
  if(sql.prepare('PRAGMA foreign_key_check').get()){
   throw Error('Restore foreign_key_check failed. Keep the snapshot offline.');
  }
  const adminSessionsInvalidated=clearRestoredAdminSessions();
  console.log(JSON.stringify({
   mode:'encrypted_ledger',adminSessionsInvalidated,
   ...report,
   restoredAccountsWithDeletionRecords:report.resurrectedAccounts,
   foreignKeyCheck:'ok',
  }));
 }else{
  const legacy=readFileSync(legacyLedgerPath);
  if(!timingSafeEqual(Buffer.from(sha256(legacy)),Buffer.from(expectedManifestSha256))){
   throw Error('Legacy export does not match the independent restore checkpoint.');
  }
  const input=JSON.parse(legacy.toString('utf8'));
  const rows=Array.isArray(input)&&Array.isArray(input[0]?.results)?input[0].results:input;
  if(!Array.isArray(rows)||!rows.every(r=>/^[0-9a-f-]{36}$/i.test(r?.user_id)&&/^[0-9a-f]{64}$/.test(r?.receipt_hash)&&Number.isSafeInteger(r?.deleted_at))){
   throw Error('Invalid independent deletion ledger.');
  }
  for(const row of rows)await replayAccountDeletion(db,row);
  const invalidatedSessions=await invalidateRestoredCredentials(db);
  const lookup=sql.prepare('SELECT 1 FROM mu_users WHERE id=? UNION ALL SELECT 1 FROM mu_sessions WHERE user_id=?');
  if(rows.some(row=>lookup.get(row.user_id,row.user_id))||sql.prepare('SELECT 1 FROM mu_sessions').get()||sql.prepare('PRAGMA foreign_key_check').get()){
   throw Error('Restore checks failed. Keep the snapshot offline.');
  }
  const adminSessionsInvalidated=clearRestoredAdminSessions();
  console.log(JSON.stringify({
   mode:'legacy_json',adminSessionsInvalidated,
   replayed:rows.length,
   invalidatedSessions,
   restoredAccountsWithDeletionRecords:0,
   foreignKeyCheck:'ok',
  }));
 }
}finally{
 sql.close();
}
