import {readFileSync} from 'node:fs';
const config=JSON.parse(readFileSync(new URL('./wrangler.staging.json',import.meta.url),'utf8'));
const failures=[];
if(config.keep_vars!==false)failures.push('Staging must replace dashboard plaintext variables on deploy');
if(!config.secrets?.required?.includes('MAIL_API_KEY')||config.secrets.required.includes('RESEND_API_KEY'))failures.push('Require MAIL_API_KEY as the staging mail secret');
if(!config.secrets?.required?.includes('TELEGRAM_BOT_TOKEN'))failures.push('Require the existing staging Telegram bot secret');
if(!config.secrets?.required?.includes('TELEGRAM_WEBHOOK_SECRET'))failures.push('Require the staging Telegram webhook secret');
const googleSecrets=['GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','GOOGLE_TOKEN_ENCRYPTION_KEY'];
if(!googleSecrets.every(binding=>config.secrets?.required?.includes(binding)))failures.push('Require the existing Google Calendar secret bindings');
if(['RESEND_API_KEY','MAIL_API_KEY','TELEGRAM_BOT_TOKEN','TELEGRAM_WEBHOOK_SECRET',...googleSecrets].some(key=>Object.hasOwn(config.vars||{},key)))failures.push('Secret values must never be stored in Wrangler vars');
if(config.observability?.redact_query_string!==true||config.observability?.logs?.invocation_logs!==false||
 config.observability?.traces?.enabled!==false)failures.push('Redact callback queries and disable invocation logs and traces');
if(config.name!=='rooz-staging')failures.push('Worker must be rooz-staging');
const routes=config.routes;
if(!Array.isArray(routes)||routes.length!==1||routes[0]?.pattern!=='therealraman.shop'||routes[0]?.custom_domain!==true||Object.keys(routes[0]).some(key=>!['pattern','custom_domain'].includes(key)))failures.push('Only the approved therealraman.shop Custom Domain is allowed');
if(config.route!==undefined||config.env!==undefined)failures.push('Route aliases and environment overrides are forbidden');
if(config.workers_dev!==true)failures.push('Keep the existing workers.dev staging endpoint');
if(config.vars?.APP_ORIGIN!=='https://therealraman.shop')failures.push('APP_ORIGIN must match the approved staging domain');
if(config.vars?.GOOGLE_REDIRECT_URI!=='https://therealraman.shop/api/google-calendar/callback')failures.push('Google callback must match the approved staging domain');
if(config.vars?.APP_ENV!=='staging')failures.push('APP_ENV must be staging');
if(config.vars?.AUTH_MODE!=='multiuser')failures.push('AUTH_MODE must be multiuser');
if(config.vars?.MAIL_FROM!=='Rooz <no-reply@therealraman.shop>')failures.push('MAIL_FROM must match the approved staging sender');
if(JSON.stringify(config.triggers?.crons)!=='["* * * * *"]')failures.push('Keep the once-per-minute staging Cron');
const bindings=config.d1_databases||[];
if(bindings.length!==1||bindings[0].binding!=='DB'||bindings[0].database_name!=='rooz-staging')failures.push('Only the staging DB binding is allowed');
if(bindings[0]?.database_id!=='025e94e3-8371-4dd3-8d61-b5f32070f355')failures.push('D1 must match the approved staging database ID');
if(bindings[0]?.migrations_dir!=='../staging-migrations')failures.push('Only staging migrations are allowed');
const approvedBuckets={
 DELETION_LEDGER_BUCKET:'rooz-staging-deletion-ledger',
 FEEDBACK_ATTACHMENTS_BUCKET:'rooz-staging-feedback-attachments',
};
const r2=config.r2_buckets||[];
if(r2.length!==Object.keys(approvedBuckets).length||Object.entries(approvedBuckets).some(([binding,bucket])=>
 !r2.some(row=>row.binding===binding&&row.bucket_name===bucket&&Object.keys(row).length===2))){
 failures.push('Only the pinned private Staging R2 bindings are allowed');
}
if(config.vars?.ACCOUNT_DELETION_ENABLED!=='false')failures.push('Account deletion requires a separately verified and approved activation release');
if(['DELETION_LEDGER_ENCRYPTION_KEY','DELETION_LEDGER_DATA_KEYS','GITHUB_FEEDBACK_TOKEN','FEEDBACK_ADMIN_EMAILS',
 'FEEDBACK_ADMIN_USER_IDS','FEEDBACK_ADMIN_TELEGRAM_CHAT_ID'].some(key=>Object.hasOwn(config.vars||{},key))){
 failures.push('Recovery keys and private feedback credentials belong in Worker secrets');
}
if(failures.length){console.error(failures.join('\n'));process.exit(1)}
console.log('Staging Worker, approved domain, origin, pinned D1 ID and migration directory passed static checks.');
