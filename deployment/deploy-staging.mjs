import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyWorkerMetadata} from './staging-worker-metadata.mjs';
import {assertFeedbackReadiness,assertMigrationPending,assertMigrationReadiness,assertTelegramReadiness,checkRemoteTelegramUndoReadiness,readRemoteReadiness,wrangler} from './staging-d1.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const config='deployment/wrangler.staging.json';
const workflow='ramanrohani/rooz-app/.github/workflows/deploy-cloudflare.yml@refs/heads/feature/multiuser-staging';
const sha=process.env.GITHUB_SHA;
if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_EVENT_NAME!=='workflow_dispatch'||
 process.env.GITHUB_WORKFLOW_REF!==workflow||!/^[a-f0-9]{40}$/.test(sha||'')||
 execFileSync('/usr/bin/git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()!==sha){
 throw Error('Use the verified GitHub Actions deployment workflow on feature/multiuser-staging.');
}
for(const name of ['CLOUDFLARE_API_TOKEN','CLOUDFLARE_D1_READ_TOKEN','CLOUDFLARE_ACCOUNT_ID']){
 if(!process.env[name])throw Error(`Missing staging environment credential or variable: ${name}`);
}
execFileSync(process.execPath,['deployment/check-staging.mjs'],{cwd:root,stdio:'inherit'});
const {CLOUDFLARE_D1_READ_TOKEN:d1Token,DELETION_LEDGER_ENCRYPTION_KEY:rootKey,DELETION_LEDGER_DATA_KEYS:dataKeys,...workerEnv}=process.env;
const bindings=JSON.parse(wrangler(['secret','list','--config',config],{env:workerEnv}));
for(const name of ['MAIL_API_KEY','TELEGRAM_BOT_TOKEN','TELEGRAM_WEBHOOK_SECRET','GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','GOOGLE_TOKEN_ENCRYPTION_KEY']){
 if(!bindings.some(binding=>binding.name===name&&binding.type==='secret_text')){
  throw Error(`Missing required secret binding on rooz-staging: ${name}`);
 }
}
console.log('Cloudflare Worker credential can read the expected rooz-staging secret names.');
await verifyWorkerMetadata(workerEnv);
const readOnlyD1Env={...workerEnv,CLOUDFLARE_API_TOKEN:d1Token};
const row=readRemoteReadiness(readOnlyD1Env);
assertTelegramReadiness(row);
checkRemoteTelegramUndoReadiness(readOnlyD1Env);
console.log('Staging D1 migration 0022 receipt and four Telegram Undo triggers verified.');
if(process.env.ROOZ_PUBLISH_STAGING!=='true'){
 if(row?.deletion_migration===1)assertMigrationReadiness(row);
 else assertMigrationPending(row);
 console.log('Cloudflare D1 credential passed the staging-only schema check.');
 console.log(`Staging migration readiness: 0011=${row.deletion_migration===1}, 0012=${row.feedback_migration===1}.`);
 process.exit(0);
}
assertMigrationReadiness(row);
assertFeedbackReadiness(row);
const current=execFileSync('gh',['api','repos/ramanrohani/rooz-app/git/ref/heads/feature/multiuser-staging','--jq','.object.sha'],{env:workerEnv,encoding:'utf8'}).trim();
if(current!==sha)throw Error('Staging HEAD changed before publication.');
if(!rootKey||!dataKeys)throw Error('Staging escrowed ledger keys are required for publication.');
const deletionEnabled=process.env.ROOZ_ENABLE_ACCOUNT_DELETION==='true';
if(deletionEnabled&&process.env.ROOZ_DELETION_RECOVERY_APPROVED_SHA!==sha){
 throw Error('Account deletion activation requires an exact-revision recovery approval in the protected Staging environment.');
}
const secretDir=mkdtempSync(join(tmpdir(),'rooz-staging-worker-secrets-'));
try{
 const secretFile=join(secretDir,'keys.json');
 writeFileSync(secretFile,JSON.stringify({DELETION_LEDGER_ENCRYPTION_KEY:rootKey,DELETION_LEDGER_DATA_KEYS:dataKeys}),{mode:0o600});
 wrangler(['deploy','--config',config,'--var',`ROOZ_RELEASE_SHA:${sha}`,'--var',`ACCOUNT_DELETION_ENABLED:${deletionEnabled}`,'--secrets-file',secretFile],{env:workerEnv,publish:true});
}finally{rmSync(secretDir,{recursive:true,force:true})}
for(let attempt=0;attempt<12;attempt++){
 try{
  const response=await fetch('https://therealraman.shop/health',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});
  const body=await response.json();
  if(response.ok&&body.environment==='staging'&&body.revision===sha&&
   body.accountDeletion===true&&body.accountDeletionEnabled===deletionEnabled&&body.feedback===true&&body.feedbackStorage===true&&body.deletionLedgerReady===true&&body.cycleJournal===true&&body.googleCalendar===true){
   const landing=await fetch('https://therealraman.shop/',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});
   await landing.body?.cancel();
   if(landing.ok){
    console.log(`Staging landing page and health confirmed revision ${sha}`);
    process.exit(0);
   }
  }
 }catch{ /* Retry during propagation. */ }
 await new Promise(resolve=>setTimeout(resolve,5000));
}
throw Error('Upload finished, but Staging did not confirm the landing page, exact revision and schema.');
