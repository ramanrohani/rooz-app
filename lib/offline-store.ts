import {fetchWithTimeout} from './browser-fetch';
import type {Data} from '../app/calendar-app';
import type {Payload} from '../app/goals';
import {localPrivacyVersion,migrateVault,type Operation} from './offline-operations';

export type Vault={calendar:Data;queue:Operation[];goals?:Payload;generation:number;privacyVersion?:number};
type Envelope={iv:Uint8Array<ArrayBuffer>;cipher:ArrayBuffer};
type Access={account:string;key:string};
const encoder=new TextEncoder();
const deviceName='__Host-rooz_local=';
export function device(){
 return document.cookie.split(';').map(v=>v.trim()).find(v=>v.startsWith(deviceName))?.slice(deviceName.length);
}
export function supported(){
 try{return !!(device()&&navigator.locks&&globalThis.indexedDB&&crypto.subtle&&crypto.randomUUID)}catch{return false}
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
function storage(id:string,change?:Envelope|null){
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
    if(change===null)store.delete(id);
    else if(change)store.put(change,id);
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
 try{return await open<Access>(key,entry)}catch{return}
}
async function provision(account:string,secret:string){
 const response=await fetchWithTimeout('/api/offline-key',{method:'POST',cache:'no-store',
  headers:{'X-Rooz-Account':account,'X-Rooz-Device':secret}},6000);
 if(!response.ok)throw Error('Offline access unavailable');
 const access=await response.json() as Access;
 if(access.account!==account||device()!==secret)throw Error('Account changed');
 await storage('active',await seal(await aes(secret),access));
 return access;
}

export async function connect(account?:string){
 if(!supported())return;
 const secret=device()!;
 const previous=await active(secret);
 const access=account&&previous?.account!==account?await provision(account,secret):previous;
 if(!access||device()!==secret)return;
 const key=await aes(access.key);
 const id='calendar:'+access.account;
 const valid=()=>device()===secret;
 async function transaction(update?:(state:Vault)=>void,initial?:Data){
  return navigator.locks.request('rooz-storage',async()=>{
   const entry=await storage(id);
   const state:Vault|undefined=entry?await open<Vault>(key,entry):initial&&{calendar:initial,queue:[],generation:0,privacyVersion:localPrivacyVersion};
   if(!valid()||!state||state.calendar.me!==access!.account)throw Error('Offline access unavailable');
   // An older still-open tab can write mixed data while preserving an unknown
   // privacyVersion property. Sanitize every read and before every encrypted
   // write; do not trust that version alone and never render unsanitized data.
   const entryState=JSON.stringify(state);
   migrateVault(state);
   update?.(state);
   migrateVault(state);
   if(update||JSON.stringify(state)!==entryState)await storage(id,await seal(key,state));
   if(!valid())throw Error('Offline access expired');
   return state;
  });
 }
 return {valid,transaction,account:access.account};
}
export type Connection=NonNullable<Awaited<ReturnType<typeof connect>>>;

export async function forgetDevice(){
 document.cookie=deviceName+'; Path=/; Secure; SameSite=Strict; Max-Age=0';
 try{await storage('active',null)}catch{/* Expired wrapping cookie also locks the vault. */}
 notifyTabs('lock');
}
export function notifyTabs(message:string){
 if(typeof BroadcastChannel==='undefined')return;
 const channel=new BroadcastChannel('rooz-local');
 channel.postMessage(message);
 channel.close();
}
