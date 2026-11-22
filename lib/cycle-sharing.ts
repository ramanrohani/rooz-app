import {type MultiEnv} from './multiuser-auth';
import {countdown,cycleMarks,type CycleLog} from './period-cycle';
import {today,key,add} from './calendar';

const pairQuery = "SELECT m.space_id FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id WHERE m.user_id=? AND m.kind='couple' AND s.active=1";
export async function consent(env:MultiEnv,owner:string){
 return env.DB.prepare(`SELECT id FROM mu_records WHERE kind='cycle_consent' AND owner_id=? AND body=json_quote((${pairQuery}))`).bind(owner,owner).first();
}
export async function share(env:MultiEnv,owner:string,enabled:boolean){
 const id='cycle-consent:'+owner;
 if(!enabled){await env.DB.prepare("DELETE FROM mu_records WHERE id=? AND owner_id=? AND kind='cycle_consent'").bind(id,owner).run();return true}
 const result=await env.DB.prepare(`INSERT OR REPLACE INTO mu_records(id,space_id,owner_id,kind,body,updated)
 SELECT ?,solo.space_id,?,'cycle_consent',json_quote(pair.space_id),? FROM mu_members solo JOIN (${pairQuery}) pair
 WHERE solo.user_id=? AND solo.kind='solo'`).bind(id,owner,Date.now(),owner,owner).run();
 return !!result.meta.changes;
}
export async function partnerSummary(env:MultiEnv,viewer:string){
 const grant=await env.DB.prepare(`SELECT r.owner_id FROM mu_records r JOIN mu_members m ON m.user_id=r.owner_id AND m.kind='couple'
 JOIN mu_private_preferences p ON p.user_id=m.user_id AND p.gender='female'
 WHERE r.kind='cycle_consent' AND r.body=json_quote(m.space_id) AND m.space_id=(${pairQuery}) AND r.owner_id<>?`).bind(viewer,viewer).first<{owner_id:string}>();
 if(!grant)return null;
 const settings=await env.DB.prepare('SELECT enabled,show_dots,cycle_length,period_length FROM mu_cycle_settings WHERE user_id=?').bind(grant.owner_id).first<any>()||{enabled:true,show_dots:true,cycle_length:28,period_length:5};
 if(!settings.enabled)return null;
 const logs=(await env.DB.prepare('SELECT start_date,end_date FROM mu_period_cycles WHERE user_id=? ORDER BY start_date DESC LIMIT 8').bind(grant.owner_id).all<CycleLog>()).results;
 const now=today(),date=key(now),active=logs.find(l=>!l.end_date);
 return {period:countdown(logs,settings,date,false),ovulation:countdown(logs,settings,date,true),activeDay:active?1+(Date.parse(date)-Date.parse(active.start_date))/86400000:null,marks:cycleMarks(logs,settings,date,key(add(now,90))).marks};
}
