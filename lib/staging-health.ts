import type {MultiEnv} from './multiuser-auth';
import {checkGoogleBindings} from './google-calendar';
import {checkAccountDeletionReadiness,testDeletionLedgerAccess} from './account-data';

const coreTables=['mu_users','mu_sessions','mu_tokens','mu_limits','mu_spaces','mu_members','mu_invites','mu_records','mu_telegram','mu_deliveries','mu_signup_codes','mu_private_preferences','mu_goals','mu_goal_sessions'];
const cycleTables=['mu_cycle_days','mu_period_cycles','mu_cycle_settings'];
const feedbackTables=['mu_feedback_reports','mu_feedback_attachments','mu_feedback_audit_log','mu_feedback_attachment_budget'];
const googleTables=['mu_gcal_connections','mu_gcal_calendars','mu_gcal_event_mappings','mu_gcal_outbox','mu_gcal_oauth_states','mu_gcal_watch_channels'];
export async function stagingHealth(env:MultiEnv){
 const revision=/^[a-f0-9]{40}$/.test(env.ROOZ_RELEASE_SHA||'')?env.ROOZ_RELEASE_SHA:null;
 const respond=(body:Record<string,unknown>,status:number)=>Response.json({
  environment:'staging',version:'multiuser-beta',revision,...body,
 },{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
 if(env.MAINTENANCE_MODE==='true')return respond({status:'maintenance',code:'STAGING_MAINTENANCE_MODE'},503);
 if(!env.DB)return respond({status:'error',code:'STAGING_DB_BINDING_MISSING'},503);
 try{
  const result=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'mu_%'").all<{name:string}>();
  const tables=new Set(result.results.map(row=>row.name));
  const has=(required:string[])=>required.every(name=>tables.has(name));
  const cycleJournal=has(cycleTables),googleCalendar=has(googleTables)&&checkGoogleBindings(env).ok;
  const accountDeletion=tables.has('mu_account_deletions');
  const deletionReadiness=checkAccountDeletionReadiness(env);
  const feedback=has(feedbackTables);
  const usesD1Ledger=Boolean(env.DELETION_LEDGER_DB||env.DELETION_CHECKPOINT_DB);
  const ledgerReady=usesD1Ledger?await testDeletionLedgerAccess(env):deletionReadiness.ledgerConfigured;
  const readiness={cycleJournal,googleCalendar,accountDeletion,feedback,feedbackStorage:feedback,
   accountDeletionEnabled:deletionReadiness.enabled,deletionLedgerReady:ledgerReady};
  if(!(has(coreTables)&&cycleJournal&&has(googleTables)&&accountDeletion&&feedback)){
   return respond({status:'error',code:'STAGING_MIGRATION_REQUIRED',...readiness},503);
  }
  if(usesD1Ledger&&!ledgerReady)return respond({status:'error',code:'STAGING_DELETION_LEDGER_UNAVAILABLE',...readiness},503);
  if(!googleCalendar)return respond({status:'error',code:'STAGING_INTEGRATION_NOT_CONFIGURED',...readiness},503);
  return respond({status:'ok',...readiness},200);
 }catch{return respond({status:'error',code:'STAGING_DB_UNAVAILABLE'},503)}
}
