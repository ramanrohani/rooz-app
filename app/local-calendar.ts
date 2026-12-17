import type {Data} from './calendar-app';
import type {Payload} from './goals';
import {connect,forgetDevice,notifyTabs,supported,type Vault,type Connection} from '../lib/offline-store';
import {project,enqueue,snapshot,operation,goalSnapshot,personalOfflineEvent,type Operation} from '../lib/offline-operations';
import {delay,drain,retry} from '../lib/offline-sync';
import {postJson,Unconfirmed} from '../lib/browser-fetch';

export type LocalState={offline:boolean;queue:Operation[];failed?:boolean;goals?:Payload;syncing?:boolean;visibilityEpoch?:number};
export const initial:LocalState={offline:false,queue:[]};
const message=()=>document.documentElement.lang==='en'?'Could not save on this device. Reconnect and review your changes.':'روی دستگاه ذخیره نشد. اتصال و تغییرات را بررسی کن.';

export class LocalCalendar{
 connection?:Connection;
 live?:Data;
 privateView?:Data;
 private privacyTimer?:number;
 status=initial;
 refresh?:()=>void;
 timer?:number;
 failures=0;
 constructor(private readonly render:(data:Data|null)=>void,private readonly update:(value:LocalState)=>void){}
 set(changes:Partial<LocalState>){
  this.status={...this.status,...changes};
  this.update(this.status);
 }
 show(state:Vault){
  if(!this.connection?.valid())return;
  const view=project(state);
  this.privateView=view.calendar;
  const live=navigator.onLine&&this.live?.me===view.calendar.me?this.live:undefined;
  const calendar=live?{
   ...live,events:[...view.calendar.events,...live.events.filter(event=>!personalOfflineEvent(event,live.me))],
   personal_tasks:view.calendar.personal_tasks
  }:view.calendar;
  this.render(calendar);
  this.set({queue:view.queue,goals:view.goals,offline:!live,failed:false});
 }
 hidePartner(){
  window.clearTimeout(this.privacyTimer);
  const live=this.live;
  this.live=undefined;
  if(live)this.render(this.privateView?.me===live.me?this.privateView:snapshot(live));
  this.set({offline:true,visibilityEpoch:(this.status.visibilityEpoch??0)+Number(!!live)});
 }
 schedule(wait?:number){
  window.clearTimeout(this.timer);
  if(wait!==undefined&&navigator.onLine)this.timer=window.setTimeout(()=>this.refresh?.(),Math.max(250,wait));
 }
 async lock(){
  this.schedule();
  this.connection=undefined;
  this.live=undefined;
  this.privateView=undefined;
  window.clearTimeout(this.privacyTimer);
  this.render(null);
  this.set(initial);
  await forgetDevice();
 }
 async restore(){
  this.hidePartner();
  try{
   this.connection??=await connect();
   if(!this.connection?.valid())return;
   const state=await this.connection.transaction();
   this.show(state);
   if(this.failures++<6)this.schedule(Math.min(60000,1000*2**this.failures));
   return state.calendar.me;
  }catch{this.set({failed:true})}
 }
 async accept(data:Data,started:number){
  if(!navigator.onLine){this.hidePartner();return}
  this.failures=0;
  const visible=!data.couple||document.visibilityState==='visible';
  this.live=visible?data:undefined;
  window.clearTimeout(this.privacyTimer);
  if(data.couple)this.privacyTimer=window.setTimeout(()=>this.hidePartner(),75000);
  if(!data.offlineRevision||!supported()){
   this.render(visible?data:snapshot(data));
   this.set({...initial,offline:!visible,failed:!!data.offlineRevision,visibilityEpoch:this.status.visibilityEpoch});
   return;
  }
  try{
   if(!this.connection?.valid())this.connection=await connect(data.me);
   const connection=this.connection;
   if(!connection||connection.account!==data.me)throw Error('Account changed');
   const saved=snapshot(data);
   const state=await connection.transaction(current=>{
    // A different tab may already have acknowledged a write since GET started.
    if(current.generation>started)return;
    const onlineOnly=new Set(data.events.filter(event=>!personalOfflineEvent(event,data.me)).map(event=>event.id));
    for(const op of current.queue){
     if((op.body.action==='save'||op.body.action==='delete')&&onlineOnly.has(op.record)){
      op.reviewOnly=true;
      op.conflict=true;
     }
    }
    current.calendar=saved;
   },saved);
   this.show(state);
   this.schedule(state.generation>started?500:undefined);
   if(this.live===data&&state.queue.length)void this.process(connection,data);
  }catch{
   if(this.live!==data||!navigator.onLine)return;
   this.render(data);
   this.set({failed:true,offline:false});
  }
 }
 async disconnected(){
  this.hidePartner();
  notifyTabs('privacy-hide');
 }
 async process(connection:Connection,data:Data){
  this.set({syncing:true});
  try{
   const result=await drain(connection,data.couple??null,()=>this.live===data);
   if(result==='expired'){
    await this.lock();
    location.reload();
    return;
   }
   if(result==='busy'){this.schedule(16000);return}
   const state=await connection.transaction();
   this.show(state);
   this.schedule(delay(state.queue));
  }catch{this.set({failed:true})}
  finally{this.set({syncing:false})}
 }
 async changed(){
  if(!this.connection?.valid())return;
  try{this.show(await this.connection.transaction())}catch{this.set({failed:true})}
 }
 async resolve(record?:string){
  if(!this.connection){this.refresh?.();return}
  try{
   const state=await this.connection.transaction(current=>{
    if(record)current.queue=current.queue.filter(op=>op.record!==record);
    else retry(current);
   });
   this.show(state);
   notifyTabs('changed');
   this.refresh?.();
  }catch{this.set({failed:true})}
 }
 async rememberGoals(data:Payload,me:string,space:string|null){
  if(this.connection?.account!==me||this.live?.me!==me||(this.live.couple??null)!==space)return;
  try{
   const state=await this.connection.transaction(current=>{
    if(this.live?.me===me&&(this.live.couple??null)===space)current.goals=goalSnapshot(data,me,space);
   });
   this.set({goals:project(state).goals});
  }catch{this.set({failed:true})}
 }
 async write(calendar:Data,body:Record<string,unknown>,key?:string,personalGoal=false){
  const connection=this.connection;
  const live=this.live?.me===calendar.me?this.live:undefined;
  const op=connection?.valid()?await operation(calendar,body,key,personalGoal):undefined;
  const pending=this.status.queue.some(item=>item.record===op?.record);
  if(!pending&&live&&!this.status.offline&&navigator.onLine){
   try{
    return await postJson(body.action==='progress'?'/api/goals':'/api/calendar',{
     ...body,account:calendar.me,space:live.couple??null,requestId:key
    });
   }catch(error){
    if(!(error instanceof Unconfirmed)||!op)throw error;
   }
  }
  if(!op||!connection)throw Error(document.documentElement.lang==='en'?'Reconnect to make this change.':'برای این تغییر به اینترنت وصل شو.');
  try{
   const state=await connection.transaction(current=>enqueue(current,op));
   this.show(state);
   notifyTabs('changed');
   this.schedule(1000);
   return {local:true};
  }catch{throw Error(message())}
 }
}
