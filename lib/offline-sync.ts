import {fetchWithTimeout} from './browser-fetch';
import {acknowledge,check,type Operation} from './offline-operations';
import {notifyTabs,type Connection,type Vault} from './offline-store';

const limit=6;
export function head(queue:Operation[]){
 const blocked=new Set<string>();
 for(const op of queue){
  if(op.conflict)blocked.add(op.record);
  if(!blocked.has(op.record))return op;
 }
}
export function delay(queue:Operation[]){
 const op=head(queue);
 if(!op||op.attempts>=limit)return;
 return Math.max(0,op.next-Date.now());
}

async function transmit(op:Operation){
 const url=op.body.action==='progress'?'/api/goals':'/api/calendar';
 try{
  const response=await fetchWithTimeout(url,{method:'POST',credentials:'same-origin',cache:'no-store',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({...op.body,account:op.account,space:op.space})});
  if(response.status===401)return 'expired';
  if(response.status===408||response.status===429||response.status>=500)return 'retry';
  if(!response.ok)return 'conflict';
  const result=await response.json() as {ok?:boolean;id?:string};
  if(result?.ok!==true)return 'retry';
  return op.body.requestId&&result.id!==op.record?'conflict':'received';
 }catch{return 'retry'}
}

export function retry(state:Vault){
 for(const op of state.queue){
  op.attempts=0;
  op.next=0;
 }
}

// Called only after a complete authenticated calendar read. No transaction is
// held over the network. Each acknowledgement and its projection commit together.
export function drain(connection:Connection){
 return navigator.locks.request('rooz-sync',{ifAvailable:true},async lock=>{
  if(!lock)return 'busy';
  let changed=false;
  for(let i=0;i<30&&navigator.onLine;i++){
   const state=await connection.transaction();
   const op=head(state.queue);
   if(!op||delay(state.queue)!==0)break;
   const status=check(state.calendar,op);
   const result=status==='send'?await transmit(op):status;
   if(result==='expired')return 'expired';
   await connection.transaction(current=>{
    const item=current.queue.find(row=>row.id===op.id);
    if(!item)return;
    if(result==='received')acknowledge(current,item);
    else if(result==='conflict')item.conflict=true;
    else{
     item.attempts++;
     item.next=Date.now()+Math.min(60000,2000*2**(item.attempts-1));
    }
   });
   changed=true;
   if(result==='retry')break;
  }
  if(changed)notifyTabs('changed');
  return changed?'changed':'idle';
 });
}
