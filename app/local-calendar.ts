import type {Data} from './calendar-app';
import type {Payload} from './goals';
import {connect,forgetDevice,notifyTabs,supported,type Vault,type Connection} from '../lib/offline-store';
import {project,enqueue,snapshot,operation,goalSnapshot,type Operation} from '../lib/offline-operations';
import {delay,drain,retry} from '../lib/offline-sync';
import {postJson,Unconfirmed} from '../lib/browser-fetch';

export type LocalState={offline:boolean;queue:Operation[];failed?:boolean;goals?:Payload;syncing?:boolean};
export const initial:LocalState={offline:false,queue:[]};
const message=()=>document.documentElement.lang==='en'?'Could not save on this device. Reconnect and review your changes.':'روی دستگاه ذخیره نشد. اتصال و تغییرات را بررسی کن.';

export class LocalCalendar{
 connection?:Connection;
 live?:Data;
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
  const calendar=this.live&&this.live.couple===view.calendar.couple?{
   ...this.live,events:[...view.calendar.events,...this.live.events.filter(e=>e.external_source)],
   tasks:view.calendar.tasks,personal_tasks:view.calendar.personal_tasks
  }:view.calendar;
  this.render(calendar);
  this.set({queue:view.queue,goals:view.goals,offline:!this.live,failed:false});
 }
 schedule(wait?:number){
  window.clearTimeout(this.timer);
  if(wait!==undefined&&navigator.onLine)this.timer=window.setTimeout(()=>this.refresh?.(),Math.max(250,wait));
 }
 async lock(){
  this.schedule();
  this.connection=undefined;
  this.live=undefined;
  this.render(null);
  this.set(initial);
  await forgetDevice();
 }
 async restore(){
  this.live=undefined;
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
  this.failures=0;
  this.live=data;
  if(!data.offlineRevision||!supported()){
   this.render(data);
   this.set({...initial,failed:!!data.offlineRevision});
   return;
  }
  try{
   if(!this.connection?.valid())this.connection=await connect(data.me);
   const connection=this.connection;
   if(!connection||connection.account!==data.me)throw Error('Account changed');
   const saved=snapshot(data);
   const state=await connection.transaction(current=>{
    // A different tab may already have acknowledged a write since GET started.
    if(current.generation>started&&current.calendar.couple===data.couple)return;
    if(current.calendar.couple!==data.couple)delete current.goals;
    current.calendar=saved;
   },saved);
   this.show(state);
   this.schedule(state.generation>started?500:undefined);
   if(state.queue.length)void this.process(connection);
  }catch{
   this.render(data);
   this.set({failed:true,offline:false});
  }
 }
 async disconnected(){
  const connection=this.connection;
  if(!connection)return;
  try{
   const state=await connection.transaction(current=>{
    const data=current.calendar;
    data.couple=null;
    data.members=data.members.filter(member=>member.id===data.me);
    data.tasks=[];
    data.events=data.events.filter(event=>event.owner_id===data.me&&!event.shared);
    data.goal_sessions=data.goal_sessions?.filter(row=>row.owner_id===data.me&&!row.shared);
    delete current.goals;
    current.generation=Date.now();
   });
   this.live=undefined;
   this.show(state);
   notifyTabs('changed');
  }catch{await this.lock()}
 }
 async process(connection:Connection){
  this.set({syncing:true});
  try{
   const result=await drain(connection);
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
  if(this.connection?.account!==me)return;
  try{
   const state=await this.connection.transaction(current=>{
    if((current.calendar.couple??null)===space)current.goals=goalSnapshot(data);
   });
   this.set({goals:project(state).goals});
  }catch{this.set({failed:true})}
 }
 async write(calendar:Data,body:Record<string,unknown>,key?:string){
  const connection=this.connection;
  const op=connection?.valid()?await operation(calendar,body,key):undefined;
  const pending=this.status.queue.some(item=>item.record===op?.record);
  if(!pending&&!this.status.offline&&navigator.onLine){
   try{
    return await postJson(body.action==='progress'?'/api/goals':'/api/calendar',{
     ...body,account:calendar.me,space:calendar.couple??null,requestId:key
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
