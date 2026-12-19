import {fetchWithTimeout} from './browser-fetch';
import {acknowledge,check,type Operation} from './offline-operations';
import {notifyTabs,type Connection,type Vault} from './offline-store';

const maxAttempts=6,maxBatch=30;
export function head(queue:Operation[]){
 const blocked=new Set<string>();
 for(const op of queue){
  if(op.conflict||op.reviewOnly)blocked.add(op.record);
  if(!blocked.has(op.record))return op;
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
  const response=await fetchWithTimeout(url,{method:'POST',credentials:'same-origin',cache:'no-store',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({...op.body,account:op.account,space})});
  if(response.status===401)return 'expired';
  if(response.status===408||response.status===429||response.status>=500)return 'retry';
  if(!response.ok)return 'conflict';
  const result=await response.json() as {ok?:boolean;id?:string};
  if(result?.ok!==true)return 'retry';
  return op.body.requestId&&result.id!==op.record?'conflict':'received';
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
