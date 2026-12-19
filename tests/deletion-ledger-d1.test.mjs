import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {database} from './helpers/d1.mjs';
import {importTestBundle} from './helpers/coverage.mjs';

const api=await importTestBundle(`
 export * from './lib/account-deletion-ledger';
 export * from './lib/deletion-ledger-d1';
`);
const schema=readFileSync('deletion-ledger-migrations/0001_deletion_ledger.sql','utf8');

function fixture(t){
 const result=database();
 result.sql.exec(schema);
 t.after(()=>result.sql.close());
 return result;
}

function commit(store,root,userId,dataKeys){
 const now=Date.now();
 return api.commitTombstone(store,root,{
  userId,receiptHash:randomBytes(32).toString('hex'),requestedAt:now,committedAt:now,d1State:'complete',
  externalCleanup:{googleCalendar:'not_connected',telegram:'not_connected'},
  recoveryMetadata:{schemaVersion:'0011',purgeVersion:'v1',hadCoupleSpace:false,hadGoogleCalendar:false,hadTelegram:false},
 },{dataKeys});
}

test('independent D1 CAS preserves concurrent entries, a rotated key ring and an authenticated backup',async t=>{
 const records=fixture(t),backup=fixture(t);
 const store=api.createD1LedgerStore(records.db,backup.db);
 const root=randomBytes(32).toString('base64url');
 const oldKey=randomBytes(32).toString('base64url'),newKey=randomBytes(32).toString('base64url');
 const ring=newKey+','+oldKey;
 await api.initializeDeletionLedger(store,root,{dataKeys:oldKey});
 const first=await store.get('manifest.json');
 const [a,b,c]=[randomUUID(),randomUUID(),randomUUID()];
 await commit(store,root,a,oldKey);
 await Promise.all([commit(store,root,b,ring),commit(store,root,c,ring)]);
 const head=await store.get('manifest.json');
 const reader=api.createD1LedgerBackupReader(backup.db);
 const verified=await api.loadAndVerifyLedger(reader,root,{dataKeys:ring,expectedManifestSha256:head.etag});
 assert.equal(verified.tombstones.size,3);
 for(const id of [a,b,c])assert.ok(await api.readTombstoneForUser(store,root,id,{dataKeys:ring}));
 await assert.rejects(api.loadAndVerifyLedger(reader,root,{dataKeys:newKey,expectedManifestSha256:head.etag}));
 assert.equal(await store.put('manifest.json',first.value,first.etag),false);
 assert.throws(()=>backup.sql.exec('DELETE FROM ledger_checkpoints'),/immutable/);
 assert.throws(()=>records.sql.exec("UPDATE ledger_objects SET content=''"),/immutable/);
});

test('D1 refuses a restored stale checkpoint while a current independent witness survives',async t=>{
 const records=fixture(t),backup=fixture(t),restored=fixture(t);
 const store=api.createD1LedgerStore(records.db,backup.db);
 const root=randomBytes(32).toString('base64url');
 await api.initializeDeletionLedger(store,root);
 for(const row of backup.sql.prepare('SELECT sequence,digest,content FROM ledger_checkpoints').all()){
  restored.sql.prepare('INSERT INTO ledger_checkpoints VALUES(?,?,?)').run(row.sequence,row.digest,row.content);
 }
 await commit(store,root,randomUUID());
 const stale=api.createD1LedgerStore(records.db,restored.db);
 await assert.rejects(stale.get('manifest.json'),{code:'LEDGER_CHECKPOINT_MISMATCH'});
});

for (const shape of ['missing','malformed']) {
 test('authority commit with '+shape+' acknowledgement does not promote mirror or retry CAS',async t=>{
  const records=fixture(t),backup=fixture(t);
  const root=randomBytes(32).toString('base64url');
  const store=api.createD1LedgerStore(records.db,backup.db);
  await api.initializeDeletionLedger(store,root);
  let dispatched=0;
  const wrapped={...backup.db,prepare(sql){
   const statement=backup.db.prepare(sql);
   if(!sql.startsWith('INSERT INTO ledger_checkpoints'))return statement;
   return {bind(...args){
    const prepared=statement.bind(...args);
    return {...prepared,async first(){
     dispatched++;
     assert.equal((await prepared.first()).sequence,1);
     return shape==='missing'?null:{sequence:'1'};
    }};
   }};
  }};
  const user=randomUUID();
  await assert.rejects(commit(api.createD1LedgerStore(records.db,wrapped),root,user),{code:'LEDGER_STORAGE_UNAVAILABLE'});
  assert.equal(dispatched,1);
  assert.equal(records.sql.prepare('SELECT MAX(sequence) AS n FROM ledger_checkpoints').get().n,0);
  assert.equal(backup.sql.prepare('SELECT MAX(sequence) AS n FROM ledger_checkpoints').get().n,1);
  // A later independent invocation may recover the persisted publication.
  assert.ok(await api.readTombstoneForUser(store,root,user));
 });
}
