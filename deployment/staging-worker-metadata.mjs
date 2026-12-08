const account='ab5fe0581d2bc199e6550ddaaef27565';
const service='/workers/services/rooz-staging';
const defaultEnv=service+'/environments/production';
const domain='therealraman.shop';
const customDomains='/workers/domains/records?page=0&per_page=5&service=rooz-staging&environment=production';

async function inspect(token,path,required){
 const endpoint='/accounts/'+account+path;
 let response;
 try{
  response=await fetch('https://api.cloudflare.com/client/v4'+endpoint,{
   headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(8000),
  });
 }catch{
  if(required)throw Error('Cloudflare metadata request did not complete: GET '+path);
  console.log('Optional Cloudflare metadata request did not complete: GET '+path);
  return null;
 }
 const payload=await response.json().catch(()=>null);
 const codes=Array.isArray(payload?.errors)?payload.errors.map(item=>item?.code).filter(Number.isSafeInteger):[];
 console.log('Cloudflare metadata: GET %s HTTP %d; codes=%s',path,response.status,codes.join(',')||'none');
 if(response.ok&&payload?.success===true)return payload.result;
 if(required)throw Error('Cloudflare denied or could not verify required Staging metadata: GET '+path);
 return null;
}

export async function verifyWorkerMetadata(env){
 if(env.CLOUDFLARE_ACCOUNT_ID!==account)throw Error('Cloudflare account does not match the approved Staging target.');
 const token=env.CLOUDFLARE_API_TOKEN;
 const current=await inspect(token,service,true);
 if(current?.default_environment?.environment!=='production'||!current.default_environment.script){
  throw Error('The existing rooz-staging default environment was not verified.');
 }
 const source=current.default_environment.script.last_deployed_from;
 console.log('Staging Worker metadata source: %s',source==='dash'?'dashboard':source==='api'?'API':'other');
 const bindings=await inspect(token,defaultEnv+'/bindings',true);
 if(!Array.isArray(bindings)||bindings.some(binding=>['r2_bucket','service'].includes(binding.type))){
  throw Error('Unexpected remote R2 or Worker service binding on rooz-staging.');
 }
 await inspect(token,defaultEnv+'/subdomain',true);
 await inspect(token,defaultEnv,true);
 await inspect(token,'/workers/scripts/rooz-staging/schedules',true);
 await inspect(token,defaultEnv+'/routes?show_zonename=true',false);
 const domains=await inspect(token,customDomains,false);
 if(domains!==null&&(!Array.isArray(domains)||!domains.some(row=>row?.hostname===domain&&row.service==='rooz-staging'))){
  throw Error('The existing Staging Custom Domain does not point to rooz-staging.');
 }
 const response=await fetch('https://therealraman.shop/health',{
  cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000),
 });
 if(!response.ok||(await response.json()).environment!=='staging'){
  throw Error('The existing Staging Custom Domain did not answer its health check.');
 }
}
