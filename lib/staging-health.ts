import type {MultiEnv} from './multiuser-auth';
const requiredTables=['mu_users','mu_sessions','mu_tokens','mu_limits','mu_spaces','mu_members','mu_invites','mu_records','mu_telegram','mu_deliveries'];
export async function stagingHealth(env:MultiEnv){
 const respond=(body:unknown,status:number)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
 if(!env.DB)return respond({status:'error',code:'STAGING_DB_BINDING_MISSING'},503);
 try{
  const result=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'mu_%'").all<{name:string}>();
  const tables=new Set(result.results.map(row=>row.name));
  const missing=requiredTables.filter(name=>!tables.has(name));
  if(missing.length)return respond({status:'error',code:'STAGING_MIGRATION_REQUIRED',error:'جدول‌های نسخه چندکاربره آماده نیستند؛ Migration آزمایشی را اجرا کن.',missing},503);
  return respond({status:'ok',environment:'staging',version:'multiuser-beta',cycleJournal:tables.has('mu_cycle_days')&&tables.has('mu_period_cycles')&&tables.has('mu_cycle_settings'),googleCalendar:tables.has('mu_gcal_connections')&&tables.has('mu_gcal_calendars')&&tables.has('mu_gcal_event_mappings')&&tables.has('mu_gcal_outbox'),accountDeletion:tables.has('mu_account_deletions')},200);
 }catch{return respond({status:'error',code:'STAGING_DB_UNAVAILABLE',error:'ارتباط با دیتابیس آزمایشی برقرار نشد.'},503)}
}
