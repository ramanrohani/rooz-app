import {fetchWithTimeout} from './browser-fetch';
import type {Data} from '../app/calendar-app';
import type {Payload} from '../app/goals';
import {localPrivacyVersion,migrateVault,type Operation} from './offline-operations';

export type Vault={calendar:Data;queue:Operation[];goals?:Payload;generation:number;privacyVersion?:number};
type Envelope={iv:Uint8Array<ArrayBuffer>;cipher:ArrayBuffer};
type Access={account:string;key:string};
const encoder=new TextEncoder();
const deviceName='__Host-rooz_local',devicePrefix=deviceName+'=';
type BrowserCookieStore={get(name:string):Promise<{value:string}|null>};
const unreadableDevice=Symbol('device cookie unreadable');
type DeviceRead=string|null|typeof unreadableDevice;

// A WebKit document's synchronous cookie cache can be empty or stale while
// HTTP uses the right cookie. A failed native read is not proof of absence.
async function readDevice():Promise<DeviceRead>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const store=(globalThis as typeof globalThis&{cookieStore?:BrowserCookieStore}).cookieStore;
  if(store){
   const cookie=await Promise.race([store.get(deviceName),new Promise<typeof unreadableDevice>(resolve=>{timer=setTimeout(()=>resolve(unreadableDevice),3000)})]);
   if(cookie===null)return null;
   if(cookie===unreadableDevice||typeof cookie?.value!=='string')return unreadableDevice;
   return /^[a-f0-9]{64}$/.test(cookie.value)?cookie.value:unreadableDevice;
  }
  const cookie=document.cookie.split(';').map(v=>v.trim()).find(v=>v.startsWith(devicePrefix));
  if(!cookie)return null;
  const value=cookie.slice(devicePrefix.length);
  return /^[a-f0-9]{64}$/.test(value)?value:unreadableDevice;
 }catch{return unreadableDevice}finally{clearTimeout(timer)}
}
export async function device(){
 const value=await readDevice();
 return typeof value==='string'?value:undefined;
}
export function supported(){
 try{return !!(navigator.locks&&globalThis.indexedDB&&crypto.subtle&&crypto.randomUUID)}catch{return false}
}

async function aes(hex:string){
 if(!/^[a-f0-9]{64}$/.test(hex))throw Error('Invalid local key');
 const raw=Uint8Array.from(hex.match(/../g)!,v=>parseInt(v,16));
 return crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
}
async function seal(key:CryptoKey,value:unknown):Promise<Envelope>{
 const iv=crypto.getRandomValues(new Uint8Array(12));
 return {iv,cipher:await crypto.subtle.encrypt({name:'AES-GCM',iv},key,encoder.encode(JSON.stringify(value)))};
}
async function open<T>(key:CryptoKey,value:Envelope):Promise<T>{
 const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:value.iv},key,value.cipher);
 return JSON.parse(new TextDecoder().decode(bytes));
}

// Resolve only on transaction commit, including when the last put succeeded
// but the transaction subsequently aborted due to quota.
function sameBytes(first:Uint8Array,second:Uint8Array){
 return first.length===second.length&&first.every((value,index)=>value===second[index]);
}
function sameEnvelope(first?:Envelope,second?:Envelope){
 return !!first&&!!second&&first.iv instanceof Uint8Array&&second.iv instanceof Uint8Array&&
  first.cipher instanceof ArrayBuffer&&second.cipher instanceof ArrayBuffer&&
  sameBytes(first.iv,second.iv)&&sameBytes(new Uint8Array(first.cipher),new Uint8Array(second.cipher));
}
function storage(id:string,change?:Envelope|null,expected?:Envelope){
 return new Promise<Envelope|undefined>((resolve,reject)=>{
  const request=indexedDB.open('rooz-local',localPrivacyVersion);
  let cancelled=false;
  const timeout=setTimeout(()=>{cancelled=true;reject(Error('Database unavailable'))},4000);
  request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains('vault'))request.result.createObjectStore('vault')};
  request.onerror=()=>{clearTimeout(timeout);reject(request.error)};
  request.onsuccess=()=>{
   clearTimeout(timeout);
   const db=request.result;
   if(cancelled){db.close();return}
   try{
    const tx=db.transaction('vault',change===undefined?'readonly':'readwrite');
    const store=tx.objectStore('vault');
    const read=change===undefined?store.get(id):null;
    if(change===null&&expected){
     // A late response from A must not remove B's replacement wrapper.
     // Compare and delete within the same IndexedDB readwrite transaction.
     const existing=store.get(id);
     existing.onsuccess=()=>{if(sameEnvelope(existing.result,expected))store.delete(id)};
    }else if(change)store.put(change,id);
    tx.oncomplete=()=>resolve(read?.result);
    tx.onabort=()=>reject(tx.error||Error('Storage failed'));
   }catch(error){reject(error)}finally{db.close()}
  };
 });
}
async function active(secret:string){
 const entry=await storage('active');
 if(!entry)return;
 const key=await aes(secret);
 try{return {entry,access:await open<Access>(key,entry)}}catch{return}
}

// The lease holds only an expected value in memory, never a cached grant.
// Account data and its wire credentials are not part of this interface.
function deviceLease(expected:DeviceRead,entry?:Envelope){
 let revoked=false;
 const readable=expected!==unreadableDevice;
 const relation=async():Promise<'current'|'changed'|'unknown'>=>{
  if(!readable)return 'unknown';
  const latest=await readDevice();
  return latest===unreadableDevice?'unknown':latest===expected?'current':'changed';
 };
 const status=async():Promise<'current'|'changed'|'unknown'>=>{
  if(revoked)return 'changed';
  const result=await relation();
  return revoked?'changed':result;
 };
 return {
  readable,status,
  current:async()=>await status()==='current',
  async revoke(){
   if(revoked)return false;
   revoked=true;
   if(typeof expected!=='string')return false;
   const secret=expected;
   // Preserve the browser-side expiry for the still-current device. Do not
   // clear a replacement account's cookie in response to a late old request.
   try{if(await device()===secret)document.cookie=devicePrefix+'; Path=/; Secure; SameSite=Strict; Max-Age=0'}catch{/* The exact wrapper is also revoked below. */}
   if(entry)try{await storage('active',null,entry)}catch{/* An expired wrapping cookie also locks the vault. */}
   return true;
  },
 };
}
export type DeviceLease=ReturnType<typeof deviceLease>;

export async function captureDevice({retryIndeterminate=false}={}){
 let read=await readDevice();
 // A just-started document can observe a transient native read failure.
 // Try one fresh read before binding any lease; never reuse the old value,
 // fall back to a synchronous cookie, or treat real absence as uncertainty.
 if(retryIndeterminate&&read===unreadableDevice){
  await new Promise(resolve=>setTimeout(resolve,75));
  read=await readDevice();
 }
 // Only bind an envelope that actually belongs to the captured device.
 const current=typeof read==='string'&&supported()?await active(read).catch(()=>undefined):undefined;
 return deviceLease(read,current?.entry);
}

async function provision(account:string,secret:string){
 const access=await fetchWithTimeout<Access>('/api/offline-key',{method:'POST',cache:'no-store',
  headers:{'X-Rooz-Account':account,'X-Rooz-Device':secret}},6000,async response=>{
  if(!response.ok)throw Error('Offline access unavailable');
  return await response.json() as Access;
 });
 if(access.account!==account||await device()!==secret)throw Error('Account changed');
 return navigator.locks.request('rooz-storage',async()=>{
  const current=await active(secret);
  if(await device()!==secret)throw Error('Account changed');
  // Another tab may already have provisioned this same attachment.
  if(current?.access.account===account)return current;
  const entry=await seal(await aes(secret),access);
  if(await device()!==secret)throw Error('Account changed');
  await storage('active',entry);
  return {entry,access};
 });
}

export async function connect(account?:string){
 if(!supported())return;
 const secret=await device();
 if(!secret)return;
 const previous=await active(secret);
 const current=account&&previous?.access.account!==account?await provision(account,secret):previous;
 if(!current||await device()!==secret)return;
 const {entry,access}=current;
 const lease=deviceLease(secret,entry);
 const key=await aes(access.key);
 const id='calendar:'+access.account;
 const check=async():Promise<'current'|'changed'|'unknown'>=>{
  const deviceStatus=await lease.status();
  if(deviceStatus!=='current')return deviceStatus;
  // Distinguish an unavailable native storage read from a confirmed absent
  // or replaced wrapper. Neither authorizes access.
  let stored:Envelope|undefined;
  try{stored=await storage('active')}catch{return 'unknown'}
  if(!sameEnvelope(stored,entry))return 'changed';
  return lease.status();
 };
 const valid=async()=>await check()==='current';
 // Only document-level refresh/navigation can recover uncertainty. Reads,
 // writes, replay and revocation keep their single fail-closed check.
 // An unresolved native read is not a confirmed device/wrapper replacement.
 // Expose the third state so the document can stay quarantined without reload.
 const validateView=async(onUnknown:()=>void):Promise<'current'|'changed'|'unknown'>=>{
  const first=await check();
  if(first!=='unknown')return first;
  onUnknown();
  await new Promise(resolve=>setTimeout(resolve,75));
  return check();
 };
 async function transaction(update?:(state:Vault)=>void,initial?:Data){
  return navigator.locks.request('rooz-storage',async()=>{
   if(!await valid())throw Error('Offline access unavailable');
   const saved=await storage(id);
   const state:Vault|undefined=saved?await open<Vault>(key,saved):initial&&{calendar:initial,queue:[],generation:0,privacyVersion:localPrivacyVersion};
   if(!state||state.calendar.me!==access.account||!await valid())throw Error('Offline access unavailable');
   // Sanitize every read and before every encrypted write, including legacy
   // mixed snapshots from an older tab. Device validation is equally fresh.
   const entryState=JSON.stringify(state);
   migrateVault(state);
   update?.(state);
   migrateVault(state);
   if(update||JSON.stringify(state)!==entryState){
    const next=await seal(key,state);
    if(!await valid())throw Error('Offline access expired');
    await storage(id,next);
   }
   if(!await valid())throw Error('Offline access expired');
   return state;
  });
 }
 return {valid,validateView,lease,transaction,account:access.account};
}
export type Connection=NonNullable<Awaited<ReturnType<typeof connect>>>;

export async function forgetDevice(lease:DeviceLease){
 if(await lease.revoke())notifyTabs('lock');
}
let listeningChannel:BroadcastChannel|undefined,listeners=0;
export function listenToTabs(listener:(event:MessageEvent)=>void){
 if(typeof BroadcastChannel==='undefined')return undefined;
 const channel=listeningChannel??=new BroadcastChannel('rooz-local');
 channel.addEventListener('message',listener);
 listeners++;
 return ()=>{
  channel.removeEventListener('message',listener);
  if(--listeners===0){channel.close();listeningChannel=undefined}
 };
}
export function notifyTabs(message:string){
 if(typeof BroadcastChannel==='undefined')return;
 // A channel does not receive messages it sends. Use the same endpoint in
 // this document so sign-out and server denial only notify sibling tabs.
 if(listeningChannel){listeningChannel.postMessage(message);return}
 const channel=new BroadcastChannel('rooz-local');
 channel.postMessage(message);
 channel.close();
}
