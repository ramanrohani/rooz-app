import {setTimeout as delay} from 'node:timers/promises';

const stagingOrigin='https://therealraman.shop';

// This smoke check identifies the public landing page. It is not a login journey.
const maxLandingBytes=32*1024;
async function isRoozamaLanding(response){
 const type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
 if(response.status!==200||type!=='text/html'||!response.body){
  await response.body?.cancel();
  return false;
 }
 const reader=response.body.getReader(),prefix=new Uint8Array(maxLandingBytes);
 let used=0;
 try{
  while(used<maxLandingBytes){
   const {done,value}=await reader.read();
   if(done)break;
   const part=value.subarray(0,maxLandingBytes-used);
   prefix.set(part,used);used+=part.length;
  }
 }finally{
  try{await reader.cancel()}finally{reader.releaseLock()}
 }
 const html=new TextDecoder().decode(prefix.subarray(0,used));
 return /^\s*<!doctype html>/i.test(html)&&
  html.includes('<meta property="og:site_name" content="Roozama">')&&
  html.includes('href="/account?mode=login"');
}

export async function assertPublishedStagingHealthy({sha,deletionEnabled,fetchImpl=fetch,sleep=delay}){
 const options=()=>({cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});
 for(let attempt=0;attempt<12;attempt++){
  if(attempt>0)await sleep(5000);
  try{
   const response=await fetchImpl(stagingOrigin+'/health',options());
   const body=await response.json();
   if(response.ok&&body?.status==='ok'&&body.environment==='staging'&&body.revision===sha&&
    body.accountDeletion===true&&body.accountDeletionEnabled===deletionEnabled&&body.feedback===true&&
    body.feedbackStorage===true&&body.deletionLedgerReady===true&&body.cycleJournal===true&&body.googleCalendar===true){
    const landing=await fetchImpl(stagingOrigin+'/',options());
    if(await isRoozamaLanding(landing))return;
   }
  }catch{ /* Retry during propagation without logging untrusted response details. */ }
 }
 throw Error('Upload finished, but Staging did not confirm the landing page, exact revision and schema.');
}
