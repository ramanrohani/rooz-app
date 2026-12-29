import {fetchWithTimeout} from './browser-fetch';

const changed=()=>Error('حساب تغییر کرده است؛ صفحه را تازه کن.');
type FeatureState={ownerId:string;state:{features:string[]};revision:number};

// Bind ordinary settings to the account the UI was actually showing.
// The server already honors X-Rooz-Account on both methods.
export async function saveFeaturePreference(account:string,id:string,enabled:boolean,current=()=>true){
 if(!account||!current())throw changed();
 const expected={'X-Rooz-Account':account};
 const status=await fetchWithTimeout<FeatureState>('/api/onboarding',{credentials:'include',cache:'no-store',headers:expected},undefined,async response=>{
  if(!response.ok)throw Error('تنظیمات دریافت نشد.');
  return await response.json() as FeatureState;
 });
 if(status?.ownerId!==account||!current())throw changed();
 if(!Array.isArray(status.state?.features)||!status.state.features.every(feature=>typeof feature==='string')||!Number.isInteger(status.revision))throw Error('تنظیمات دریافت نشد.');
 const features=enabled?[...new Set([...status.state.features,id])]:status.state.features.filter(feature=>feature!==id);
 await fetchWithTimeout('/api/onboarding',{method:'POST',credentials:'include',headers:{...expected,'Content-Type':'application/json'},body:JSON.stringify({action:'features',revision:status.revision,features})},undefined,async response=>{
  const result=await response.json() as {ok?:boolean;error?:string};
  if(!response.ok||result?.ok!==true)throw Error(result?.error||'ذخیره نشد.');
 });
 if(!current())throw changed();
}
