import type {Data} from './calendar-app';
import {fetchWithTimeout} from '../lib/browser-fetch';

export class SessionEnded extends Error{}
export class Unavailable extends Error{}
type Page=Data&{nextCursor?:{updated:number;id:string}};

async function read(url:string){
 const response=await fetchWithTimeout(url,{credentials:'include',cache:'no-store'});
 if(response.status===401||response.status===403)throw new SessionEnded('نشست ورود روی این دستگاه معتبر نیست. دوباره وارد شو. کد خطا: CALENDAR_401');
 if(!response.ok)throw new Unavailable('سینک انجام نشد.');
 return await response.json() as Page;
}

export async function readCalendar(){
 const data=await read('/api/calendar');
 while(data.nextCursor){
  const next=await read('/api/calendar?before='+data.nextCursor.updated+'&beforeId='+encodeURIComponent(data.nextCursor.id));
  if(data.me!==next.me||data.couple!==next.couple)throw new SessionEnded('حساب یا اتصال تغییر کرده است.');
  for(const kind of ['events','tasks','personal_tasks','milestones','comments','moods','preferences'] as const){
   const rows:unknown[]|undefined=data[kind];
   rows?.push(...next[kind]||[]);
  }
  data.nextCursor=next.nextCursor;
 }
 return data;
}
