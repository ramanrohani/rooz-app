import type {Data} from './calendar-app';
import type {Payload} from './goals';
import {connect,forgetDevice,notifyTabs,supported,type Vault,type Connection,type DeviceLease} from '../lib/offline-store';
import {project,enqueue,snapshot,operation,goalSnapshot,personalOfflineEvent,type Operation} from '../lib/offline-operations';
import {delay,drain,retry} from '../lib/offline-sync';
import {postJson,Unconfirmed} from '../lib/browser-fetch';

export type LocalState={offline:boolean;queue:Operation[];failed?:boolean;goals?:Payload;syncing?:boolean;visibilityEpoch?:number;sessionExpired?:boolean};
export const initial:LocalState={offline:false,queue:[]};
const storageFailure=()=>document.documentElement.lang==='en'?'Could not save on this device. Reconnect and review your changes.':'روی دستگاه ذخیره نشد. اتصال و تغییرات را بررسی کن.';
const onlineOnly=()=>document.documentElement.lang==='en'?'Reconnect to make this change.':'برای این تغییر به اینترنت وصل شو.';

const browser={connect,forgetDevice,notifyTabs,supported,drain,postJson};
const foreground=(data:Data)=>navigator.onLine&&(!data.couple||document.visibilityState==='visible');
type Authorization={data:Data;generation:number};
type Replay={authorization:Authorization;connection:Connection};

// Rendering, persistence and transmission have different lifetimes. An
// authenticated read authorizes only the current foreground context; a device
// connection may retain its own encrypted drafts after that context is gone.
export class LocalCalendar{
 connection?:Connection;
 status=initial;
 refresh?:()=>void;
 private authorization?:Authorization;
 private ownView?:Data;
 private generation=0;
 private session=0;
 private privacyTimer?:number;
 private wakeTimer?:number;
 private restoreFailures=0;
 private restoreFenced=false;
 private requestedReplay?:Replay;
 private pumping=false;

 constructor(private readonly render:(data:Data|null)=>void,private readonly update:(value:LocalState)=>void,
  private readonly io:typeof browser=browser){}

 get live(){return this.authorization?.data}
 get viewGeneration(){return this.generation}
 private set(changes:Partial<LocalState>){
  this.status={...this.status,...changes};
  this.update(this.status);
 }
 private attached(connection:Connection){return this.connection===connection}
 private async active(connection:Connection){
  return this.attached(connection)&&await connection.valid()&&this.attached(connection);
 }
 private nextRead(){
  window.clearTimeout(this.privacyTimer);
  this.authorization=undefined;
  this.requestedReplay=undefined;
  return ++this.generation;
 }
 private async publish(connection:Connection,state:Vault,stillCurrent=()=>true){
  if(!await this.active(connection)||!stillCurrent()||state.calendar.me!==connection.account)return false;
  const view=project(state);
  this.ownView=view.calendar;
  const current=this.live;
  const live=current?.me===connection.account&&foreground(current)?current:undefined;
  this.render(live?{
   ...live,events:[...view.calendar.events,...live.events.filter(event=>!personalOfflineEvent(event,live.me))],
   personal_tasks:view.calendar.personal_tasks
  }:view.calendar);
  this.set({queue:view.queue,goals:view.goals,offline:!live,failed:false,sessionExpired:false});
  return true;
 }

 hidePartner(){
  const live=this.live;
  this.nextRead();
  if(live)this.render(this.ownView?.me===live.me?this.ownView:snapshot(live));
  this.set({offline:true,syncing:false,visibilityEpoch:(this.status.visibilityEpoch??0)+Number(!!live)});
 }
 async disconnected(){
  this.hidePartner();
  this.io.notifyTabs('privacy-hide');
 }
 schedule(wait?:number){
  window.clearTimeout(this.wakeTimer);
  if(wait!==undefined&&navigator.onLine)this.wakeTimer=window.setTimeout(()=>this.refresh?.(),Math.max(250,wait));
 }
 private detach(){
  this.nextRead();
  this.schedule();
  this.session++;
  this.connection=undefined;
  this.ownView=undefined;
  this.render(null);
  this.status=initial;
  this.update(initial);
 }
 async lock(lease=this.connection?.lease){
  this.detach();
  // In this controller a server denial must not be reversible by an offline
  // restore, even if both browser persistence mechanisms are unavailable.
  this.restoreFenced=true;
  this.set({sessionExpired:true});
  if(lease)await this.io.forgetDevice(lease);
 }
 // Rehydrate only an already attached personal vault after the document
 // quarantined an indeterminate native read. Do not attach another device,
 // authorize the partner, replay, or wait on the network.
 async restoreVerifiedPersonal(connection:Connection,stillCurrent:()=>boolean=()=>true){
  const generation=this.generation;
  const same=()=>this.attached(connection)&&!this.restoreFenced&&this.generation===generation&&!this.live&&stillCurrent();
  if(!same())return false;
  try{
   const state=await connection.transaction();
   // Complete the additional fresh proof before staging any new UI data.
   // publish then independently verifies the lease + generation again.
   if(!same()||!await this.active(connection)||!same())return false;
   return await this.publish(connection,state,same);
  }catch{return false}
 }
 async restore(){
  this.hidePartner();
  if(this.restoreFenced)return;
  const generation=this.generation;
  try{
   const previous=this.connection;
   const connection=previous&&await this.active(previous)?previous:await this.io.connect();
   if(!connection||!await connection.valid()||generation!==this.generation)return;
   this.connection=connection;
   const state=await connection.transaction();
   if(!await this.publish(connection,state,()=>generation===this.generation))return;
   if(this.restoreFailures++<6)this.schedule(Math.min(60000,1000*2**this.restoreFailures));
   return state.calendar.me;
  }catch{if(generation===this.generation)this.set({failed:true})}
 }
 async accept(data:Data,started:number,lease?:DeviceLease){
  const observedGeneration=this.generation;
  if(lease&&!await lease.current())return;
  if(observedGeneration!==this.generation)return;
  if(!navigator.onLine){this.hidePartner();return}
  // Only a new, accepted authenticated online snapshot can reopen this
  // controller; a late previous read must not undo the denial or redaction.
  this.restoreFenced=false;
  const previous=this.live;
  const owner=previous?.me??this.connection?.account??this.ownView?.me;
  const visible=foreground(data);
  if(owner&&owner!==data.me)this.detach();
  else if(previous&&(!visible||previous.couple!==data.couple))this.hidePartner();
  const generation=this.nextRead();
  this.restoreFailures=0;
  const authorization=visible?{data,generation}:undefined;
  this.authorization=authorization;
  if(authorization&&data.couple)this.privacyTimer=window.setTimeout(()=>{
   if(this.authorization===authorization)this.hidePartner();
  },75000);
  if(!data.offlineRevision||!this.io.supported()){
   this.render(visible?data:snapshot(data));
   this.set({...initial,offline:!visible,failed:!!data.offlineRevision});
   return;
  }
  try{
   const previous=this.connection;
   const connection=previous&&await this.active(previous)?previous:await this.io.connect(data.me);
   if(!connection||!await connection.valid()||connection.account!==data.me)throw Error('Account changed');
   if((lease&&!await lease.current())||generation!==this.generation)return;
   this.connection=connection;
   const saved=snapshot(data);
   const onlineRecords=new Set(data.events.filter(event=>!personalOfflineEvent(event,data.me)).map(event=>event.id));
   const state=await connection.transaction(current=>{
    // A newer foreground context or a concurrent acknowledgement won.
    if(generation!==this.generation||!this.attached(connection))throw Error('Offline context changed');
    if(current.generation>started)return;
    for(const op of current.queue){
     if((op.body.action==='save'||op.body.action==='delete')&&onlineRecords.has(op.record)){
      op.reviewOnly=true;
      op.conflict=true;
     }
    }
    current.calendar=saved;
   },saved);
   if(!await this.publish(connection,state,()=>generation===this.generation))return;
   this.schedule(state.generation>started?500:undefined);
   if(authorization&&state.queue.length)this.requestReplay({authorization,connection});
  }catch{
   if((lease&&!await lease.current())||generation!==this.generation||!authorization||!foreground(data))return;
   this.render(data);
   this.set({failed:true,offline:false,sessionExpired:false});
  }
 }

 private usable(replay:Replay){
  return this.authorization===replay.authorization&&replay.authorization.generation===this.generation&&
   foreground(replay.authorization.data)&&this.attached(replay.connection);
 }
 private requestReplay(replay:Replay){
  // At most one replay per tab. Bursts replace the pending authorization
  // instead of starting another attempt against a stale partnership.
  this.requestedReplay=replay;
  if(this.pumping)return;
  this.pumping=true;
  void this.pump();
 }
 private async pump(){
  try{
   while(this.requestedReplay){
    const replay=this.requestedReplay;
    this.requestedReplay=undefined;
    const {connection,authorization}=replay;
    if(!await this.active(connection)||!this.usable(replay))continue;
    this.set({syncing:true});
    try{
     const result=await this.io.drain(connection,authorization.data.couple??null,()=>this.usable(replay),()=>this.attached(connection));
     if(result==='expired'){
      // This response denied a POST already sent for the captured device.
      // It must lock even if reading cookies now fails. Do not auto-reload:
      // keep the controller fence if browser persistence cannot be revoked.
      if(this.attached(connection)){await this.lock(connection.lease);return}
      await this.io.forgetDevice(connection.lease);
      continue;
     }
     if(!this.usable(replay))continue;
     if(result==='busy'){this.schedule(16000);continue}
     const state=await connection.transaction();
     if(!await this.publish(connection,state,()=>this.usable(replay)))continue;
     this.schedule(delay(state.queue));
    }catch{if(this.usable(replay))this.set({failed:true})}
   }
  }finally{
   this.pumping=false;
   if(this.status.syncing)this.set({syncing:false});
  }
 }
 async changed(){
  const connection=this.connection;
  if(!connection||!await this.active(connection))return;
  try{await this.publish(connection,await connection.transaction())}
  catch{if(await this.active(connection))this.set({failed:true})}
 }
 async resolve(record?:string){
  const connection=this.connection;
  if(!connection||!await this.active(connection)){this.refresh?.();return}
  try{
   const state=await connection.transaction(current=>{
    if(!this.attached(connection))throw Error('Offline device changed');
    if(record)current.queue=current.queue.filter(op=>op.record!==record);
    else retry(current);
   });
   if(!await this.publish(connection,state))return;
   this.io.notifyTabs('changed');
   this.refresh?.();
  }catch{if(await this.active(connection))this.set({failed:true})}
 }
 async rememberGoals(data:Payload,me:string,space:string|null){
  const connection=this.connection,authorization=this.authorization;
  const current=()=>this.authorization===authorization&&authorization?.data.me===me&&
   (authorization.data.couple??null)===space;
  if(!connection||connection.account!==me||!await this.active(connection)||!current())return;
  try{
   const state=await connection.transaction(cache=>{
    if(!current()||!this.attached(connection))throw Error('Offline context changed');
    cache.goals=goalSnapshot(data,me,space);
   });
   if(await this.active(connection)&&current())this.set({goals:project(state).goals});
  }catch{if(await this.active(connection)&&current())this.set({failed:true})}
 }
 async write(calendar:Data,body:Record<string,unknown>,key?:string,personalGoal=false,space=calendar.couple??null){
  const session=this.session;
  const connection=this.connection?.account===calendar.me?this.connection:undefined;
  const prior=this.live;
  const op=connection&&await this.active(connection)?await operation(calendar,body,key,personalGoal):undefined;
  const currentPost=()=>{
   const live=this.live;
   const pending=this.status.queue.some(item=>item.record===op?.record);
   return !pending&&prior?.me===calendar.me&&(prior.couple??null)===space&&live?.me===calendar.me&&
    (live.couple??null)===space&&this.session===session&&(!connection||this.attached(connection))&&
    !this.status.offline&&foreground(live);
  };
  if((!connection||await this.active(connection))&&currentPost()){
   try{
    const received=await this.io.postJson(body.action==='progress'?'/api/goals':'/api/calendar',{
     ...body,account:calendar.me,space,requestId:key
    });
    const attached=!connection||await this.active(connection);
    const current=this.live;
    if(!attached||this.session!==session||
       (current&&(current.me!==calendar.me||(current.couple??null)!==space)))throw Error(onlineOnly());
    return received;
   }catch(error){if(!(error instanceof Unconfirmed)||!op)throw error}
  }
  if(!op||!connection||!await this.active(connection))throw Error(onlineOnly());
  try{
   const state=await connection.transaction(current=>{
    if(!this.attached(connection))throw Error(onlineOnly());
    enqueue(current,op);
   });
   if(!await this.publish(connection,state))throw Error(onlineOnly());
   this.io.notifyTabs('changed');
   this.schedule(1000);
   return {local:true};
  }catch{throw Error(storageFailure())}
 }
}
