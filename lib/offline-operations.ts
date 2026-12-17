import type {Data} from '../app/calendar-app';
import type {Payload} from '../app/goals';
import type {Event} from './calendar';
import type {Vault} from './offline-store';

type Action='save'|'delete'|'personal_save'|'personal_toggle'|'personal_delete'|'task_toggle'|'progress'|'review_only';
type Body={
 action:Action;id?:string;revision?:number;event?:Omit<Event,'shared'>&{shared:boolean};
 title?:string;date?:string;time?:string;reminder_count?:number;interval_minutes?:number;
 done?:boolean;goal_id?:string;entry_id?:string;amount?:number;requestId?:string;
};
export type Operation={
 id:string;account:string;space:string|null;record:string;body:Body;
 created:number;attempts:number;next:number;conflict?:boolean;personal?:true;reviewOnly?:true;
};
export function personalOfflineEvent(event:Event,account:string){
 return event.owner_id===account&&(event.offline_personal??event.shared===0)&&!event.external_source;
}
export function snapshot(data:Data):Data{
 const {me,members,events,personal_tasks,goal_sessions,preferences,features,
  usageMode,syncedAt,notificationsEnabled,defaultReminderMinutes,offlineRevision}=data;
 return {me,couple:null,members:members.filter(member=>member.id===me),events:events.filter(event=>personalOfflineEvent(event,me)),personal_tasks,tasks:[],
  goal_sessions:goal_sessions?.filter(row=>row.owner_id===me&&row.shared===0),
  preferences,features,usageMode,syncedAt,notificationsEnabled,defaultReminderMinutes,
  offlineRevision,comments:[],milestones:[]};
}
export function goalSnapshot({goals,sessions,progress}:Payload,account:string,couple:string|null):Payload{
 const personal=goals.filter(goal=>goal.owner_id===account&&!!goal.space_id&&goal.space_id!==couple);
 const ids=new Set(personal.map(goal=>goal.id));
 return {goals:personal,sessions:sessions.filter(row=>ids.has(row.goal_id)),
  progress:progress.filter(row=>ids.has(row.goal_id)).map(({id,goal_id,amount,occurred_at})=>({id,goal_id,amount,occurred_at})),
  suggestions:[],impossible:[],conflicts:[]};
}
export const localPrivacyVersion=3;
export function migrateVault(state:Vault){
 const calendar=state.calendar,account=calendar.me;
 const saved=snapshot(calendar);
 if(state.goals)state.goals=goalSnapshot(state.goals,account,calendar.couple??null);
 const personalEvents=new Set(saved.events.filter(event=>!event.google_sync).map(event=>event.id));
 const personalGoals=new Set(state.goals?.goals.map(goal=>goal.id));
 state.queue=state.queue.filter(op=>op.account===account).map(op=>{
  const {action,event,requestId}=op.body;
  if(op.body.action==='review_only')return op;
  const safe=!op.reviewOnly&&(op.personal||action.startsWith('personal_')||
    action==='progress'&&personalGoals.has(op.record)||
    (action==='save'&&!event?.shared&&!event?.google_sync&&(!!requestId||personalEvents.has(op.record)))||
    (action==='delete'&&personalEvents.has(op.record)));
  if(safe)return {...op,space:null,personal:true};
  // A previously queued, explicitly personal draft stays recoverable but
  // cannot be transmitted if the fresh server classified its target as shared.
  if(op.reviewOnly&&op.personal)return {...op,space:null};
  // Keep a visible generic review marker, not a legacy shared body, peer ID
  // or shared-space identifier. Only the account's personal drafts are replayed.
  const marker=crypto.randomUUID();
  return {id:marker,account,space:null,record:marker,body:{action:'review_only'},
    created:op.created,attempts:0,next:0,conflict:true,reviewOnly:true};
 });
 state.calendar=saved;
 state.privacyVersion=localPrivacyVersion;
}
async function recordId(account:string,kind:string,id:string){
 // Keep in lockstep with requestRecordId on the server (including reminder keys).
 const bytes=new TextEncoder().encode(JSON.stringify([account,kind,id]));
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
 return [hash.slice(0,8),hash.slice(8,12),'8'+hash.slice(13,16),'a'+hash.slice(17,20),hash.slice(20,32)].join('-');
}

export async function operation(data:Data,input:Record<string,unknown>,key?:string,personalGoal=false):Promise<Operation|undefined>{
 const body={...input} as Body;
 if(input.suggestion||input.reschedule_goal_sessions)return;
 const action=body.action;
 if(!['save','delete','personal_save','personal_delete','personal_toggle','progress'].includes(action))return;
 const event=body.event;
 if(action==='save'||action==='delete'){
  const current=data.events.find(row=>row.id===(event?.id||body.id));
  if(event?.shared||event?.google_sync||current?.shared||current?.external_source||current?.google_sync)return;
  if(current&&!personalOfflineEvent(current,data.me))return;
  if(!current&&(action==='delete'||event?.id))return;
 }
 if(action==='progress'&&!personalGoal)return;
 const id=body.entry_id||key||crypto.randomUUID();
 let record=body.goal_id||event?.id||body.id;
 if(!record){
  if(action!=='save'&&action!=='personal_save')return;
  record=await recordId(data.me,action==='save'?'events':'personal_tasks',id);
  body.requestId=id;
 }
 return {id,record,body,account:data.me,space:null,personal:true,created:Date.now(),attempts:0,next:0};
}

function personal(op:Operation,calendar:Data){
 const {record,body}=op;
 const tasks=calendar.personal_tasks,old=tasks.find(row=>row.id===record);
 if(body.action==='personal_delete'){
  calendar.personal_tasks=tasks.filter(row=>row.id!==record);
 }else if(body.action==='personal_toggle'){
  if(old){old.done=Number(body.done);old.revision++}
 }else{
  const task={id:record,title:body.title!,done:old?.done??0,revision:(old?.revision??0)+1,
   reminder_count:body.reminder_count!,interval_minutes:body.interval_minutes!,
   remind_at:body.reminder_count?body.date+'T'+body.time+':00+03:30':''};
  if(old)Object.assign(old,task);
  else tasks.unshift(task);
 }
}

function apply(op:Operation,state:Vault){
 const {calendar,goals}=state;
 const {record,body}=op;
 switch(body.action){
  case 'progress':{
   const goal=goals?.goals.find(g=>g.id===record);
   if(goals&&goal&&!goals.progress.some(p=>p.id===op.id)){
    goals.progress.unshift({id:op.id,goal_id:record,occurred_at:op.created,amount:body.amount!});
    goal.completed+=body.amount!;
   }
   break;
  }
  case 'save':{
   const event={...body.event!,id:record,revision:(body.event?.revision||0)+1,owner_id:op.account,offline_personal:true,shared:0,invitation_status:'none'};
   calendar.events=[event,...calendar.events.filter(e=>e.id!==record)];
   break;
  }
  case 'delete':calendar.events=calendar.events.filter(e=>e.id!==record);break;
  default:personal(op,calendar);
 }
}

export function check(calendar:Data,op:Operation){
 const {body,record}=op;
 if(op.account!==calendar.me||!op.personal||op.reviewOnly||body.action==='task_toggle')return 'conflict';
 if(body.action==='progress')return 'send';
 const rows=body.action.startsWith('personal_')?calendar.personal_tasks:calendar.events;
 const existing=rows.find(row=>row.id===record);
 if(body.requestId)return existing?'received':'send';
 if(!existing)return body.action.endsWith('delete')?'received':'conflict';
 if(existing.revision===(body.event?.revision??body.revision))return 'send';
 if('done' in existing&&body.done===Boolean(existing.done))return 'received';
 return 'conflict';
}

export function project(state:Vault){
 const view=structuredClone(state);
 const blocked=new Set<string>();
 for(const op of view.queue){
  const status=check(view.calendar,op);
  if(op.conflict||status==='conflict')blocked.add(op.record);
  if(!blocked.has(op.record)&&status==='send')apply(op,view);
 }
 return view;
}

export function enqueue(state:Vault,op:Operation){
 if(state.queue.some(item=>item.id===op.id))return;
 if(state.queue.length>=200)throw Error('Queue full');
 const view=project(state);
 if(check(view.calendar,op)!=='send'||state.queue.some(item=>item.record===op.record&&item.conflict))throw Error('Review required');
 state.queue.push(op);
}

export function acknowledge(state:Vault,op:Operation){
 if(check(state.calendar,op)==='send')apply(op,state);
 state.queue=state.queue.filter(item=>item.id!==op.id);
 state.generation=Date.now();
}
