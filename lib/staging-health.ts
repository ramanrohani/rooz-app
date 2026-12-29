import {stagingIntegrationMode,telegramOmitted,modeJson} from './staging-integration-mode';
import {configured as adminConfigured} from './admin/auth';
import {hasValidEncryptionKey} from './google-calendar-crypto';
import type {MultiEnv} from './multiuser-auth';
import {checkGoogleBindings} from './google-calendar';
import {checkAccountDeletionReadiness,testDeletionLedgerAccess,deletionCronRecentlyProved} from './account-data';

const coreTables=['mu_users','mu_sessions','mu_tokens','mu_limits','mu_spaces','mu_members','mu_invites','mu_records','mu_telegram','mu_deliveries','mu_signup_codes','mu_private_preferences','mu_goals','mu_goal_sessions'];
const cycleTables=['mu_cycle_days','mu_period_cycles','mu_cycle_settings'];
const feedbackTables=['mu_feedback_reports','mu_feedback_attachments','mu_feedback_audit_log','mu_feedback_attachment_budget'];
const googleTables=['mu_gcal_connections','mu_gcal_calendars','mu_gcal_event_mappings','mu_gcal_outbox','mu_gcal_oauth_states','mu_gcal_watch_channels'];
export async function stagingHealth(env:MultiEnv){
 const revision=/^[a-f0-9]{40}$/.test(env.ROOZ_RELEASE_SHA||'')?env.ROOZ_RELEASE_SHA:null;
 const respond=(body:Record<string,unknown>,status:number)=>Response.json({
  environment:'staging',version:'multiuser-beta',revision,...body,
 },{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
 if(stagingIntegrationMode(env)==='invalid')return respond({status:'error',code:'STAGING_INTEGRATION_SCOPE_INVALID'},503);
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

// Cheap per-request/config and scheduler fence. Actual D1/schema/ledger/provider
// health is proved separately, never by a boolean or by the normal /health.
export function canonicalLimitedConfig(env:MultiEnv){
 return stagingIntegrationMode(env)==='google-deferred'&&Boolean(env.DB&&env.DELETION_LEDGER_DB&&env.DELETION_CHECKPOINT_DB)&&new Set([env.DB,env.DELETION_LEDGER_DB,env.DELETION_CHECKPOINT_DB]).size===3&&!env.DELETION_LEDGER_STORE&&env.ACCOUNT_DELETION_ENABLED==='true'&&env.ACCOUNT_DELETION_DEDICATED_CRON==='true'&&checkAccountDeletionReadiness(env).ready&&hasValidEncryptionKey(env.GOOGLE_TOKEN_ENCRYPTION_KEY)&&hasValidEncryptionKey(env.PUSH_ENCRYPTION_KEY)&&Boolean(env.MAIL_API_KEY&&env.MAIL_FROM==='Rooz <no-reply@therealraman.shop>')&&!env.TELEGRAM_BOT_TOKEN&&!env.TELEGRAM_WEBHOOK_SECRET&&env.CAMPAIGN_TELEGRAM_ENABLED!=='true'&&adminConfigured(env);
}
export async function canonicalLimitedHealth(env:MultiEnv){
 const result={environment:'staging',revision:env.ROOZ_RELEASE_SHA||null,mode:'integration-deferred',googleCalendar:false,telegramDeferred:telegramOmitted(env),normalHealthReady:false,runtimeReady:false,externalProofRequired:true,mailConfigured:Boolean(env.MAIL_API_KEY&&env.MAIL_FROM==='Rooz <no-reply@therealraman.shop>'),telegramConfigured:!telegramOmitted(env)&&Boolean(env.TELEGRAM_BOT_TOKEN&&env.TELEGRAM_WEBHOOK_SECRET),adminConfigured:adminConfigured(env),dedicatedDeletionReady:false,code:'STAGING_NON_GOOGLE_GATE_FAILED'};
 const report=(patch:Record<string,unknown>={})=>modeJson({status:'limited-runtime-only',...result,...patch});
 if(!canonicalLimitedConfig(env)||env.MAINTENANCE_MODE==='true')return report();
 try{
  const maintenance=await env.DB.prepare("SELECT COUNT(*) AS n FROM ops_flags WHERE name='maintenance' AND enabled=1 AND scope IN ('staging','global')").first<{n:number}>();if(maintenance?.n!==0)return report({code:'STAGING_MAINTENANCE_MODE'});
  const health=await stagingHealth(env),body=await health.json() as Record<string,unknown>;
  if(health.status!==503||body.code!=='STAGING_INTEGRATION_NOT_CONFIGURED'||body.googleCalendar!==false||!['cycleJournal','accountDeletion','feedback','feedbackStorage','accountDeletionEnabled','deletionLedgerReady'].every(k=>body[k]===true))return report();
  const google=await env.DB.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM mu_gcal_connections) AND NOT EXISTS(SELECT 1 FROM mu_gcal_oauth_states) AND NOT EXISTS(SELECT 1 FROM mu_gcal_calendars) AND NOT EXISTS(SELECT 1 FROM mu_gcal_event_mappings) AND NOT EXISTS(SELECT 1 FROM mu_gcal_outbox) AND NOT EXISTS(SELECT 1 FROM mu_gcal_watch_channels) AND NOT EXISTS(SELECT 1 FROM mu_account_deletions WHERE access_token_enc<>'' OR refresh_token_enc<>'' OR (channels<>'[]' AND NOT(next_attempt=-1 AND state='pending' AND channels='{"hadTelegram":0}'))) AND NOT EXISTS(SELECT 1 FROM mu_records WHERE kind='events' AND (json_extract(body,'$.external_source')='google' OR json_extract(body,'$.originated_in_google')=1 OR json_extract(body,'$.source_timezone') IS NOT NULL OR json_extract(body,'$.google_start_iso') IS NOT NULL OR json_extract(body,'$.google_end_iso') IS NOT NULL)) THEN 1 ELSE 0 END AS isolated`).first<{isolated:number}>();
  if(google?.isolated!==1)return report({code:'STAGING_GOOGLE_DATA_PRESENT'});
  const dedicated=await deletionCronRecentlyProved(env.DB);if(!dedicated)return report({code:'STAGING_DELETION_CRON_UNVERIFIED'});
  const isolated=await env.DB.prepare("SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM mu_telegram) AND NOT EXISTS(SELECT 1 FROM mu_telegram_drafts) AND NOT EXISTS(SELECT 1 FROM mu_telegram_updates) AND NOT EXISTS(SELECT 1 FROM mu_limits WHERE key LIKE 'telegram-%' OR key LIKE 'cycle-reminders:%' OR key LIKE 'cycle-send:%') AND NOT EXISTS(SELECT 1 FROM ops_campaign_recipients WHERE telegram_status IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM mu_account_deletions WHERE json_extract(channels,'$.hadTelegram')=1) THEN 1 ELSE 0 END AS isolated").first<{isolated:number}>();if(isolated?.isolated!==1)return report({code:'STAGING_TELEGRAM_DATA_PRESENT',dedicatedDeletionReady:true});
  return report({runtimeReady:true,dedicatedDeletionReady:true,code:'STAGING_GOOGLE_DEFERRED_RUNTIME_ONLY'});
 }catch{return report({code:'STAGING_LIMITED_READINESS_UNAVAILABLE'})}
}
