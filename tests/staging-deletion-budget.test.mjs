import test from 'node:test';
import assert from 'node:assert/strict';
import {importTestBundle} from './helpers/coverage.mjs';
const m=await importTestBundle('export * from "./lib/staging-deletion-budget"');
function binding(calls,id) {
 const statement={bind(){return this;},first(){calls.push([id,'first']);return 'ok';}};
 return {prepare(){return statement;},batch(list){assert.ok(list.every(value=>value===statement));calls.push([id,'batch']);return 'ok';}};
}
test('meter shares a hard cap across distinct bindings and counts one entire batch',()=>{
 const calls=[],core=binding(calls,'core'),ledger=binding(calls,'ledger'),authority=binding(calls,'authority');
 const env=m.withDeletionD1Budget({DB:core,DELETION_LEDGER_DB:ledger,DELETION_CHECKPOINT_DB:authority},3);
 assert.throws(()=>env.DB.batch([env.DELETION_LEDGER_DB.prepare('synthetic')]),/INVALID_STAGING_DELETION_D1_BATCH/);
 const deb=env.DB.prepare('synthetic');
 assert.equal(env.DB.batch([deb,deb,deb]),'ok');
 assert.equal(env.DELETION_LEDGER_DB.prepare('synthetic').first(),'ok');
 assert.equal(env.DELETION_CHECKPOINT_DB.prepare('synthetic').first(),'ok');
 assert.throws(()=>deb.first(),m.DeletionInvocationBudgetExceeded);
 assert.deepEqual(calls,[['core','batch'],['ledger','first'],['authority','first']]);
});
test('meter preserves alias identity and cannot disguise a misbound witness',()=>{
 const db=binding([],'same');
 const env=m.withDeletionD1Budget({DB:db,DELETION_LEDGER_DB:db},1);
 assert.equal(env.DB,env.DELETION_LEDGER_DB);
 assert.throws(()=>env.DB.exec('synthetic'),/UNMETERED_STAGING_DELETION_D1_OPERATION/);
});
test('dedicated scheduled gate is strictly staging-only and disabled by default',()=>{
 assert.equal(m.dedicatedDeletionEnabled({APP_ENV:'staging',AUTH_MODE:'multiuser'}),false);
 assert.equal(m.dedicatedDeletionEnabled({APP_ENV:'production',AUTH_MODE:'multiuser',ACCOUNT_DELETION_DEDICATED_CRON:'true'}),false);
 assert.equal(m.dedicatedDeletionEnabled({APP_ENV:'staging',AUTH_MODE:'multiuser',ACCOUNT_DELETION_DEDICATED_CRON:'true'}),true);
});
