import type {MultiEnv} from './multiuser-auth';

// This receipt covers health-data processing; partner sharing and reminders remain separate.
export const cycleProcessingVersion='cycle-v1';
type Owner='?'|'m.user_id'|'t.user_id'|'s.user_id'|'p.user_id'|'solo.user_id'|'n.user_id';
export function activeCycleSql(owner:Owner,after?:'n.created'){
 return `EXISTS (SELECT 1 FROM mu_records cpr JOIN mu_private_preferences pcp
 ON pcp.user_id=cpr.owner_id AND pcp.gender='female' AND pcp.period_tracker=1
 WHERE cpr.id='cycle-processing:'||cpr.owner_id AND cpr.kind='cycle_processing' AND cpr.owner_id=${owner}
 AND json_extract(cpr.body,'$.version')='${cycleProcessingVersion}' AND json_type(cpr.body,'$.active')='true'
 AND json_type(cpr.body,'$.grantedAt')='integer'${after?` AND json_extract(cpr.body,'$.grantedAt')<=${after}`:''})`;
}
export async function hasCycleProcessing(env:MultiEnv,user:string){
 return Boolean(await env.DB.prepare(`SELECT 1 WHERE ${activeCycleSql('?')}`).bind(user).first());
}
export function approvedCycleProcessing(value:unknown){
 const v=value as {accepted?:unknown;version?:unknown}|null;
 return v?.accepted===true&&v.version===cycleProcessingVersion;
}

// The preceding statement in this atomic batch must be a CAS of onboarding.
export function transitionCycleProcessing(env:MultiEnv,user:string,space:string,enabled:boolean,now:number){
 const db=env.DB,id='cycle-processing:'+user,nonce=crypto.randomUUID();
 const profile=db.prepare('INSERT INTO mu_private_preferences(user_id,period_tracker) SELECT ?,? WHERE changes()=1 ON CONFLICT(user_id) DO UPDATE SET period_tracker=excluded.period_tracker').bind(user,+enabled);
 const settings=db.prepare('INSERT INTO mu_cycle_settings(user_id,enabled,show_dots,cycle_length,period_length) SELECT ?,?,1,28,5 WHERE changes()=1 ON CONFLICT(user_id) DO UPDATE SET enabled=excluded.enabled').bind(user,+enabled);
 const receipt=enabled?
  db.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) SELECT ?,?,?,'cycle_processing',?,? WHERE changes()=1 ON CONFLICT(id) DO UPDATE SET body=excluded.body,revision=mu_records.revision+1,updated=excluded.updated WHERE mu_records.owner_id=excluded.owner_id AND mu_records.kind='cycle_processing'").bind(id,space,user,JSON.stringify({version:cycleProcessingVersion,active:true,grantedAt:now,nonce}),now):
  db.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) SELECT ?,?,?,'cycle_processing',?,? WHERE changes()=1 ON CONFLICT(id) DO UPDATE SET body=json_set(mu_records.body,'$.active',json('false'),'$.withdrawnAt',json_extract(excluded.body,'$.withdrawnAt'),'$.nonce',json_extract(excluded.body,'$.nonce')),revision=mu_records.revision+1,updated=excluded.updated WHERE mu_records.owner_id=excluded.owner_id AND mu_records.kind='cycle_processing'").bind(id,space,user,JSON.stringify({version:cycleProcessingVersion,active:false,withdrawnAt:now,nonce}),now);
 const applied="EXISTS(SELECT 1 FROM mu_records WHERE id=? AND owner_id=? AND kind='cycle_processing' AND json_extract(body,'$.nonce')=?)";
 return [profile,settings,receipt,
  db.prepare("DELETE FROM mu_records WHERE owner_id=? AND kind='cycle_consent' AND "+applied).bind(user,id,user,nonce),
  db.prepare("DELETE FROM mu_limits WHERE key=? AND "+applied).bind('cycle-reminders:'+user,id,user,nonce)];
}
