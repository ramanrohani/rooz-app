import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkRemoteReadiness,wrangler} from './staging-d1.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const config='deployment/wrangler.staging.json';
const workflow='ramanrohani/rooz-app/.github/workflows/deploy-cloudflare.yml@refs/heads/feature/multiuser-staging';
const sha=process.env.GITHUB_SHA;
if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_EVENT_NAME!=='workflow_dispatch'||
 process.env.GITHUB_WORKFLOW_REF!==workflow||!/^[a-f0-9]{40}$/.test(sha||'')||
 execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()!==sha){
 throw Error('Use the verified GitHub Actions deployment workflow on feature/multiuser-staging.');
}
for(const name of ['CLOUDFLARE_API_TOKEN','CLOUDFLARE_D1_READ_TOKEN','CLOUDFLARE_ACCOUNT_ID']){
 if(!process.env[name])throw Error(`Missing staging environment credential or variable: ${name}`);
}
execFileSync(process.execPath,['deployment/check-staging.mjs'],{cwd:root,stdio:'inherit'});
checkRemoteReadiness({...process.env,CLOUDFLARE_API_TOKEN:process.env.CLOUDFLARE_D1_READ_TOKEN});
const bindings=JSON.parse(wrangler(['secret','list','--config',config]));
for(const name of ['MAIL_API_KEY','TELEGRAM_BOT_TOKEN','TELEGRAM_WEBHOOK_SECRET','GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','GOOGLE_TOKEN_ENCRYPTION_KEY']){
 if(!bindings.some(binding=>binding.name===name&&binding.type==='secret_text')){
  throw Error(`Missing required secret binding on rooz-staging: ${name}`);
 }
}
wrangler(['deploy','--config',config,'--var',`ROOZ_RELEASE_SHA:${sha}`],{publish:true});
for(let attempt=0;attempt<12;attempt++){
 try{
  const response=await fetch('https://therealraman.shop/health',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});
  const body=await response.json();
  if(response.ok&&body.environment==='staging'&&body.revision===sha&&
   body.accountDeletion===true&&body.cycleJournal===true&&body.googleCalendar===true){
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
