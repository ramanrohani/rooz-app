import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {assertTelegramUndoReadiness,telegramUndoReadinessQuery} from './staging-telegram-undo.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const cli=fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js',import.meta.url));
export const config='deployment/wrangler.staging.json';
export const database='rooz-staging';
export const readinessQuery=`SELECT
 EXISTS(SELECT 1 FROM d1_migrations WHERE name='0010_google_calendar.sql') AS google_migration,
 EXISTS(SELECT 1 FROM d1_migrations WHERE name='0011_account_deletion.sql') AS deletion_migration,
 EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='mu_account_deletions') AS deletion_table,
 (SELECT count(*) FROM pragma_table_info('mu_account_deletions') WHERE name IN
 ('user_id','receipt_hash','deleted_at','state','access_token_enc','refresh_token_enc','channels','attempts','next_attempt','lease_until')) AS deletion_columns,
 EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND tbl_name='mu_account_deletions' AND name='mu_account_deletions_due') AS deletion_index,
 EXISTS(SELECT 1 FROM d1_migrations WHERE name='0012_feedback_system.sql') AS feedback_migration,
 (SELECT count(*) FROM sqlite_master WHERE type='table' AND name IN
 ('mu_feedback_reports','mu_feedback_attachments','mu_feedback_audit_log','mu_feedback_attachment_budget')) AS feedback_tables,
 (SELECT count(*) FROM sqlite_master WHERE type='trigger' AND name IN ('mu_feedback_attachment_reserve','mu_feedback_attachment_release')) AS feedback_storage_triggers,
 EXISTS(SELECT 1 FROM d1_migrations WHERE name='0009_telegram_webhook_updates.sql') AS telegram_migration,
 (SELECT count(*) FROM pragma_table_info('mu_telegram_updates') WHERE name IN
 ('update_id','status','owner','lease_until','attempts','received_at','completed_at')) AS telegram_columns,
 EXISTS(SELECT 1 FROM mu_limits WHERE key='telegram-webhook-active' AND count=1) AS telegram_webhook_active,
 (SELECT count(*) FROM sqlite_master WHERE type='table' AND name IN
 ('mu_gcal_connections','mu_gcal_calendars','mu_gcal_event_mappings','mu_gcal_outbox')) AS google_tables`;

export function wrangler(args,{env=process.env,publish=false}={}){
 const result=spawnSync(process.execPath,[cli,...args],{cwd:root,encoding:'utf8',env,stdio:publish?'inherit':undefined});
 if(result.error||result.status!==0)throw Error(`Staging Wrangler command failed: ${args.slice(0,2).join(' ')} (exit ${result.status??'unknown'})`);
 return result.stdout;
}

export function assertMigrationReadiness(row){
 if(row?.google_migration!==1||row?.deletion_migration!==1||row?.deletion_table!==1||row?.deletion_columns!==10||
  row?.deletion_index!==1||row?.google_tables!==4){
  throw Error('Staging schema is not ready. Verify 0010 and apply only migration 0011 using the staging runbook.');
 }
}

export function assertTelegramReadiness(row){
 const pending=row?.telegram_migration===0&&row.telegram_columns===0&&row.telegram_webhook_active===0;
 const ready=row?.telegram_migration===1&&row.telegram_columns===7;
 if(!pending&&!ready)throw Error('Staging Telegram webhook state and migration 0009 schema are inconsistent.');
}

export function assertFeedbackReadiness(row){
 if(row?.feedback_migration!==1||row?.feedback_tables!==4||row?.feedback_storage_triggers!==2){
  throw Error('Staging feedback schema and attachment cleanup trigger must be verified after 0012.');
 }
}

export function readRemoteReadiness(env=process.env){
 const result=JSON.parse(wrangler(['d1','execute',database,'--remote','--config',config,'--command',readinessQuery,'--json'],{env}));
 return result[0]?.success===true?result[0]?.results?.[0]:null;
}

export function checkRemoteTelegramUndoReadiness(env){
 const result=JSON.parse(wrangler(['d1','execute',database,'--remote','--config',config,'--command',telegramUndoReadinessQuery,'--json'],{env}));
 const rows=Array.isArray(result)&&result.length===1&&result[0]?.success===true?result[0].results:null;
 assertTelegramUndoReadiness(rows);
}

export function assertMigrationPending(row){
 if(row?.google_migration!==1||row?.google_tables!==4||row?.deletion_migration!==0||
  row?.deletion_table!==0||row?.deletion_columns!==0||row?.deletion_index!==0){
  throw Error('Expected applied 0010 and a clean 0011 pending state. Resolve schema drift before writing.');
 }
}

export function checkRemoteReadiness(env=process.env){
 const row=readRemoteReadiness(env);
 assertMigrationReadiness(row);
 assertFeedbackReadiness(row);
 assertTelegramReadiness(row);
 console.log('Staging D1 ledger, account deletion schema, index and Google tables verified.');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)checkRemoteReadiness();
