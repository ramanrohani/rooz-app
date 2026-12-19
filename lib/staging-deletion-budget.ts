import type { MultiEnv } from './multiuser-auth';

export const dedicatedDeletionCron='*/2 * * * *';
export const deletionHttpBudget=45;
export const deletionScheduledBudget=40;

export function dedicatedDeletionEnabled(env: MultiEnv) {
 return env.APP_ENV==='staging' && env.AUTH_MODE==='multiuser' &&
  env.ACCOUNT_DELETION_DEDICATED_CRON==='true';
}

export class DeletionInvocationBudgetExceeded extends Error {
 constructor(){super('STAGING_DELETION_D1_BUDGET_EXHAUSTED');}
}

// Both .batch and one prepared-statement execution charge one D1 invocation
// operation. All three independently bound resources share this local meter.
export function withDeletionD1Budget<T extends MultiEnv>(env:T, limit:number):T {
 let used=0;
 const consume=()=>{if(used>=limit)throw new DeletionInvocationBudgetExceeded();used++;};
 const databases=new WeakMap<D1Database,D1Database>();
 const statements=new WeakMap<D1PreparedStatement,{owner:D1Database; raw:D1PreparedStatement}>();
 function wrap(db:D1Database|undefined):D1Database|undefined {
  if(!db)return undefined;
  const prev=databases.get(db);
  if(prev)return prev;
  function statement(raw:D1PreparedStatement):D1PreparedStatement {
   const scoped={
    bind:(...values:unknown[])=>statement(raw.bind(...values)),
    first:(...args:[]|[string])=>{consume();return args.length?raw.first(args[0]):raw.first();},
    all:()=>{consume();return raw.all();},
    run:()=>{consume();return raw.run();},
    raw:()=>{consume();return raw.raw();},
   } as unknown as D1PreparedStatement;
   statements.set(scoped,{owner:db!,raw});
   return scoped;
  }
  const scoped={
   prepare:(sql:string)=>statement(db.prepare(sql)),
   batch:(batch:D1PreparedStatement[])=>{
    const checked=batch.map(item=>{
     const entry=statements.get(item);
     if(!entry||entry.owner!==db)throw Error('INVALID_STAGING_DELETION_D1_BATCH');
     return entry.raw;
    });
    consume();
    return db.batch(checked);
   },
   // This narrowly scoped feature never routes execution around the meter.
   exec:()=>{throw Error('UNMETERED_STAGING_DELETION_D1_OPERATION');},
   withSession:()=>{throw Error('UNMETERED_STAGING_DELETION_D1_OPERATION');},
   dump:()=>{throw Error('UNMETERED_STAGING_DELETION_D1_OPERATION');},
  } as unknown as D1Database;
  databases.set(db,scoped);
  return scoped;
 }
 return {...env,DB:wrap(env.DB)!,DELETION_LEDGER_DB:wrap(env.DELETION_LEDGER_DB),
  DELETION_CHECKPOINT_DB:wrap(env.DELETION_CHECKPOINT_DB)};
}
