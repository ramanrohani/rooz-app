type Job = 'telegram'|'google_calendar'|'account_deletion'|'feedback_retention';
type Failure = 'auth_login_rejected'|'provider_reminder_failed'|'google_sync_failed'|'google_outbox_failed'|
 'google_watch_failed'|'account_cleanup_retry'|'account_deletion_ledger_unavailable'|
 'account_deletion_ledger_failed'|'account_deletion_ledger_advance_failed'|'application_exception'|'feedback_admin_delivery_failed'|'notifications_job_failed';

export function recordStagingFailure(event:Failure){
 console.warn({component:'rooz-staging',event});
}

export async function monitorStagingJob(job:Job,work:()=>Promise<void>,observe?:(success:boolean,startedAt:number)=>Promise<void>){
 const startedAt=Date.now();
 let success=false;
 try{
  await work();
  success=true;
  console.info({component:'rooz-staging',event:'scheduled_complete',job});
 }catch{
  console.error({component:'rooz-staging',event:'scheduled_failed',job});
 } finally {
  await observe?.(success,startedAt);
 }
}
