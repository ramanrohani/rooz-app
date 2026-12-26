import {activeCycleSql} from './cycle-processing';
import {type MultiEnv} from './multiuser-auth';
import {countdown,cycleMarks,cycleEstimate,cycleTimeline,type CycleLog,type CycleMilestone,type CyclePhase} from './period-cycle';
import {today,key,add} from './calendar';

const pairQuery = "SELECT m.space_id FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id WHERE m.user_id=? AND m.kind='couple' AND s.active=1";
export type PartnerCycleSummary={period:string|null;ovulation:string|null;activeDay:number|null;phase:CyclePhase|null;next:CycleMilestone|null;marks:Record<string,string[]>};
export async function consent(env:MultiEnv,owner:string){
 return env.DB.prepare(`SELECT id FROM mu_records WHERE kind='cycle_consent' AND owner_id=? AND body=json_quote((${pairQuery}))`).bind(owner,owner).first();
}
export async function share(env:MultiEnv,owner:string,enabled:boolean,space:string){
 const id='cycle-consent:'+owner;
 if(!enabled){await env.DB.prepare("DELETE FROM mu_records WHERE id=? AND owner_id=? AND kind='cycle_consent'").bind(id,owner).run();return true}
 const result=await env.DB.prepare(`INSERT OR REPLACE INTO mu_records(id,space_id,owner_id,kind,body,updated)
 SELECT ?,solo.space_id,?,'cycle_consent',json_quote(pair.space_id),? FROM mu_members solo JOIN (${pairQuery}) pair
 WHERE solo.user_id=? AND solo.kind='solo' AND pair.space_id=? AND ${activeCycleSql('solo.user_id')}`).bind(id,owner,Date.now(),owner,owner,space).run();
 return !!result.meta.changes;
}
export async function partnerSummary(env:MultiEnv,viewer:string):Promise<PartnerCycleSummary|null>{
 // Read the consent and the limited cycle columns in the same database snapshot.
 const result=await env.DB.prepare(`SELECT c.start_date,c.end_date,c.start_only,
 COALESCE(settings.show_dots,1) AS show_dots,
 COALESCE(settings.cycle_length,28) AS cycle_length,
 COALESCE(settings.period_length,5) AS period_length
 FROM mu_records r JOIN mu_members m ON m.user_id=r.owner_id AND m.kind='couple'
 JOIN mu_spaces active_space ON active_space.id=m.space_id AND active_space.active=1
 JOIN mu_private_preferences p ON p.user_id=m.user_id AND p.gender='female'
 LEFT JOIN mu_cycle_settings settings ON settings.user_id=m.user_id
 LEFT JOIN mu_period_cycles c ON c.user_id=m.user_id
 WHERE r.kind='cycle_consent' AND r.body=json_quote(m.space_id) AND m.space_id=(${pairQuery})
 AND EXISTS(SELECT 1 FROM mu_members viewer WHERE viewer.user_id=? AND viewer.space_id=m.space_id AND viewer.kind='couple')
 AND r.owner_id<>? AND COALESCE(settings.enabled,1)=1 AND ${activeCycleSql('m.user_id')}
 ORDER BY c.start_date DESC LIMIT 8`).bind(viewer,viewer,viewer).all<CycleLog&{show_dots:number;cycle_length:number;period_length:number}>();
 const [first]=result.results;
 if(!first)return null;
 const settings={enabled:true,show_dots:!!first.show_dots,cycle_length:first.cycle_length,period_length:first.period_length};
 const logs=result.results.filter(row=>row.start_date);
 const now=today(),date=key(now),{activeDay}=cycleEstimate(logs,settings,date);
 const timeline=cycleTimeline(logs,settings,date);
 return {period:countdown(logs,settings,date,false),ovulation:countdown(logs,settings,date,true),activeDay,phase:timeline?.phase||null,next:timeline?.next||null,marks:cycleMarks(logs,settings,date,key(add(now,90))).marks};
}
