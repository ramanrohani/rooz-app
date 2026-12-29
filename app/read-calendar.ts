import type {Data} from './calendar-app';
import {fetchWithTimeout} from '../lib/browser-fetch';
import {goalCalendarPageSize,compareGoalCalendarCursor,validGoalCalendarCursor,type GoalCalendarCursor} from '../lib/calendar';

export class SessionEnded extends Error{}
export class Unavailable extends Error{}
class PartnershipChanged extends Error{
 readonly account:string;
 constructor(account:string){super('Calendar partnership changed');this.account=account}
}
type Page=Data&{nextCursor?:{updated:number;id:string};nextGoalCursor?:GoalCalendarCursor|null};
const maxGoalPages=100;
const badGoalPage=()=>new Unavailable('سینک جلسات هدف انجام نشد.');

async function read(url:string,headers?:Record<string,string>){
 return await fetchWithTimeout<Page>(url,{credentials:'include',cache:'no-store',...(headers?{headers}:{})},undefined,async response=>{
  if(response.status===401||response.status===403)throw new SessionEnded('نشست ورود روی این دستگاه معتبر نیست. دوباره وارد شو. کد خطا: CALENDAR_401');
  if(!response.ok)throw new Unavailable('سینک انجام نشد.');
  return await response.json() as Page;
 });
}

function checkScope(data:Page,next:Page){
 if(data.me!==next.me)throw new SessionEnded('حساب تغییر کرده است.');
 if(data.couple!==next.couple)throw new PartnershipChanged(data.me);
}
function verifyGoalPage(page:Page,after:GoalCalendarCursor|null,seen:Set<string>){
 if(!Array.isArray(page.goal_sessions)||page.goal_sessions.length>goalCalendarPageSize||page.nextGoalCursor===undefined)throw badGoalPage();
 let last:GoalCalendarCursor|null=after;
 for(const row of page.goal_sessions){
  const tuple:unknown=[row?.date,row?.start,row?.end,row?.owner_id];
  if(!validGoalCalendarCursor(tuple)||after&&compareGoalCalendarCursor(tuple,after)<=0||last&&compareGoalCalendarCursor(tuple,last)<0
   ||typeof row?.id!=='string'||!row.id||seen.has(row.id))throw badGoalPage();
  seen.add(row.id);last=tuple;
 }
 if(page.nextGoalCursor!=null){
  if(!validGoalCalendarCursor(page.nextGoalCursor)||!page.goal_sessions.length||!last||compareGoalCalendarCursor(last,page.nextGoalCursor)!==0)throw badGoalPage();
 }
}
async function readGoalPages(data:Page){
 if(data.nextGoalCursor==null)return;
 const seen=new Set<string>();
 verifyGoalPage(data,null,seen);
 for(let pageCount=1;data.nextGoalCursor!=null;pageCount++){
  if(pageCount>=maxGoalPages)throw badGoalPage();
  const after=data.nextGoalCursor;
  const next=await read('/api/calendar?goalAfter='+encodeURIComponent(JSON.stringify(after)),{'X-Rooz-Account':data.me,'X-Rooz-Space':data.couple||''});
  checkScope(data,next);
  verifyGoalPage(next,after,seen);
  data.goal_sessions!.push(...next.goal_sessions!);
  data.nextGoalCursor=next.nextGoalCursor;
 }
}

async function readSnapshot(expectedAccount?:string){
 const data=await read('/api/calendar');
 if(expectedAccount!==undefined&&data.me!==expectedAccount)throw new SessionEnded('حساب تغییر کرده است.');
 while(data.nextCursor){
  const next=await read('/api/calendar?before='+data.nextCursor.updated+'&beforeId='+encodeURIComponent(data.nextCursor.id));
  checkScope(data,next);
  for(const kind of ['events','tasks','personal_tasks','milestones','comments','moods','preferences'] as const){
   const rows:unknown[]|undefined=data[kind];
   rows?.push(...next[kind]||[]);
  }
  data.nextCursor=next.nextCursor;
 }
 await readGoalPages(data);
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
