import {fetchWithTimeout} from './browser-fetch';
import {acknowledge,check,type Operation} from './offline-operations';
import {notifyTabs,type Connection,type Vault} from './offline-store';

const maxAttempts=6,maxBatch=30;

// An exhausted draft remains durable and reviewable. Only known standalone
// personal writes may pass it. Unknown fields, scope, related IDs, or
// schedule/goal coupling retain the existing queue order.
const standaloneFields:Record<string,readonly string[]>={
 personal_save:['action','id','revision','title','date','time','reminder_count','interval_minutes','requestId'],
 personal_toggle:['action','id','revision','done'],
 personal_delete:['action','id','revision'],
 save:['action','event','requestId','allow_goal_conflict','reschedule_goal_sessions'],
 delete:['action','id','revision'],
 progress:['action','goal_id','entry_id','amount','revision']
};
const standaloneEventFields=new Set([
 'id','owner_id','offline_personal','title','date','end_date','all_day','ends_at_midnight','end_time_final',
 'start','end','category','notes','color','visibility','shared','revision','repeat_rule','repeat_until',
 'reminder_minutes','reminders','invitation_status','google_sync','transparency','source_date',
 'goal_id','is_goal_session','recurring_event_id','is_recurrence_exception','external_source','read_only_remote'
]);
function standalone(op:Operation){
 const b=op.body,fields=Object.hasOwn(standaloneFields,b.action)?standaloneFields[b.action]:undefined;
 if(!op.personal||op.space!==null||!op.account||!op.id||!op.record||!fields||
    Object.keys(b).some(key=>!fields.includes(key)))return false;
 if(b.id!==undefined&&b.id!==op.record||b.requestId!==undefined&&b.requestId!==op.id)return false;
 if(b.action==='save'){
  const e=b.event;
  if(!e||Object.keys(e).some(key=>!standaloneEventFields.has(key))||e.shared||e.google_sync||e.external_source||e.read_only_remote||e.is_goal_session||e.goal_id||
     e.recurring_event_id||e.is_recurrence_exception||e.id&&e.id!==op.record||e.owner_id&&e.owner_id!==op.account||
     (b as {reschedule_goal_sessions?:boolean}).reschedule_goal_sessions===true)return false;
  return !!(e.id||b.requestId);
 }
 if(b.action==='progress')return b.goal_id===op.record&&b.entry_id===op.id;
 return b.id===op.record||b.action==='personal_save'&&!!b.requestId;
}
function independent(a:Operation,b:Operation){
 if(a.account!==b.account||!standalone(a)||!standalone(b))return false;
 // Event and goal mutations can have scheduling dependencies, even when
 // their primary IDs differ. Keep their relative order conservatively.
 const event=(op:Operation)=>op.body.action==='save'||op.body.action==='delete';
 if(event(a)&&b.body.action==='progress'||event(b)&&a.body.action==='progress')return false;
 const identities=(op:Operation)=>[op.record,op.id,op.body.requestId,op.body.id,op.body.event?.id,op.body.goal_id,op.body.entry_id].filter(Boolean);
 return !identities(a).some(id=>identities(b).includes(id));
}
export function head(queue:Operation[]){
 const blocked=new Set<string>(),deferred:Operation[]=[];
 for(const op of queue){
  if(op.conflict||op.reviewOnly)blocked.add(op.record);
  if(blocked.has(op.record))continue;
  if(op.attempts>=maxAttempts||deferred.some(earlier=>!independent(earlier,op))){
   deferred.push(op);continue;
  }
  return op;
 }
}
const remaining=(op:Operation)=>op.attempts<maxAttempts?Math.max(0,op.next-Date.now()):undefined;
export function delay(queue:Operation[]){
 const op=head(queue);
 return op&&remaining(op);
}

type Settlement='received'|'conflict'|'retry';
type Outcome=Settlement|'expired';

async function transmit(op:Operation,space:string|null):Promise<Outcome>{
 const url=op.body.action==='progress'?'/api/goals':'/api/calendar';
 try{
  return await fetchWithTimeout<Outcome>(url,{method:'POST',credentials:'same-origin',cache:'no-store',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({...op.body,account:op.account,space})},undefined,async response=>{
    if(response.status===401)return 'expired';
    if(response.status===408||response.status===429||response.status>=500)return 'retry';
    if(!response.ok)return 'conflict';
    const result=await response.json() as {ok?:boolean;id?:string};
    if(result?.ok!==true)return 'retry';
    return op.body.requestId&&result.id!==op.record?'conflict':'received';
   });
 }catch{return 'retry'}
}

export function retry(state:Vault){
 for(const op of state.queue){op.attempts=0;op.next=0}
}
function settle(state:Vault,id:string,result:Settlement){
 const item=state.queue.find(row=>row.id===id);
 // Preserve a more recent discard/review decision. Only the exact still
 // pending operation may receive an acknowledgement.
 if(!item||item.conflict||item.reviewOnly)return false;
 switch(result){
  case 'received':acknowledge(state,item);break;
  case 'conflict':item.conflict=true;break;
  case 'retry':
   item.attempts++;
   item.next=Date.now()+Math.min(60000,2000*2**(item.attempts-1));
   break;
 }
 return true;
}

type DrainResult='busy'|'idle'|'changed'|'expired';

// The per-origin replay lock holds one short batch, not a vault transaction
// over the network. A completed POST can settle only on the same live device;
// subsequent POSTs always recheck the foreground authorization.
export async function drain(connection:Connection,space:string|null,allowed:()=>boolean,attached=()=>true):Promise<DrainResult>{
 const active=async()=>attached()&&await connection.valid()&&attached();
 const canSend=async()=>await active()&&navigator.onLine&&allowed();
 return await navigator.locks.request('rooz-sync',{ifAvailable:true},async lock=>{
  if(!lock)return 'busy';
  let changed=false;
  try{
   for(let i=0;i<maxBatch&&await canSend();i++){
    const state=await connection.transaction();
    const op=head(state.queue);
    if(!op||remaining(op)!==0||!await canSend())break;
    const intent=check(state.calendar,op);
    const outcome=intent==='send'?await transmit(op,space):intent;
    if(outcome==='expired')return 'expired';
    if(!await active())break;
    let committed=false;
    try{
     await connection.transaction(current=>{
      if(!attached())throw Error('Offline device changed');
      committed=settle(current,op.id,outcome);
     });
    }catch(error){if(!await active())break;throw error}
    if(committed)changed=true;
    if(outcome==='retry')break;
   }
   return changed?'changed':'idle';
  }finally{
   // A later failure or session expiry must not suppress a prior committed
   // acknowledgement in sibling tabs.
   if(changed)notifyTabs('changed');
  }
 });
}
