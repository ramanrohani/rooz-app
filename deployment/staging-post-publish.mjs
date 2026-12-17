import {setTimeout as delay} from 'node:timers/promises';

const stagingOrigin='https://therealraman.shop';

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
    await landing.body?.cancel();
    if(landing.ok)return;
   }
  }catch{ /* Retry during propagation without logging untrusted response details. */ }
 }
 throw Error('Upload finished, but Staging did not confirm the landing page, exact revision and schema.');
}
