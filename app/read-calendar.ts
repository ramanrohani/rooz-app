import type {Data} from './calendar-app';
import {fetchWithTimeout} from '../lib/browser-fetch';

export class SessionEnded extends Error{}
export class Unavailable extends Error{}
class PartnershipChanged extends Error{
 readonly account:string;
 constructor(account:string){super('Calendar partnership changed');this.account=account}
}
type Page=Data&{nextCursor?:{updated:number;id:string}};

async function read(url:string){
 const response=await fetchWithTimeout(url,{credentials:'include',cache:'no-store'});
 if(response.status===401||response.status===403)throw new SessionEnded('نشست ورود روی این دستگاه معتبر نیست. دوباره وارد شو. کد خطا: CALENDAR_401');
 if(!response.ok)throw new Unavailable('سینک انجام نشد.');
 return await response.json() as Page;
}

async function readSnapshot(expectedAccount?:string){
 const data=await read('/api/calendar');
 if(expectedAccount!==undefined&&data.me!==expectedAccount)throw new SessionEnded('حساب تغییر کرده است.');
 while(data.nextCursor){
  const next=await read('/api/calendar?before='+data.nextCursor.updated+'&beforeId='+encodeURIComponent(data.nextCursor.id));
  if(data.me!==next.me)throw new SessionEnded('حساب تغییر کرده است.');
  if(data.couple!==next.couple)throw new PartnershipChanged(data.me);
  for(const kind of ['events','tasks','personal_tasks','milestones','comments','moods','preferences'] as const){
   const rows:unknown[]|undefined=data[kind];
   rows?.push(...next[kind]||[]);
  }
  data.nextCursor=next.nextCursor;
 }
 return data;
}

export async function readCalendar(onPartnershipChanged:()=>void=()=>{}){
 try{return await readSnapshot()}
 catch(error){
  if(!(error instanceof PartnershipChanged))throw error;
  onPartnershipChanged();
  // Never reuse pages from the discarded snapshot. Keep the existing unlock
  // only for the same account, and make at most one clean retry per refresh.
  try{return await readSnapshot(error.account)}
  catch(retryError){
   if(retryError instanceof PartnershipChanged)throw new Unavailable('وضعیت اتصال تغییر کرد. دوباره همگام‌سازی کن.');
   throw retryError;
  }
 }
}
