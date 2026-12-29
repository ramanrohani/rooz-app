export class Unconfirmed extends Error {}
export async function postJson(url:string,body:Record<string,unknown>,account?:string){
 const en=navigator.language.startsWith('en');
 try{
  return await fetchWithTimeout(url,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json',...(account===undefined?{}:{'X-Rooz-Account':account})},body:JSON.stringify(body)},undefined,async response=>{
   if(response.status===401)throw Error(en?'Session expired. Sign in again.':'نشست پایان یافته است. دوباره وارد شو.');
   if(response.status===408||response.status===429||response.status>=500)throw new Unconfirmed(en?'Try again later.':'بعداً دوباره تلاش کن.');
   const result=await response.json() as {error?:string;ok?:boolean};
   if(!response.ok||!result||result.error||(body.action==='refresh_schedule'?!Array.isArray((result as {goals?:unknown}).goals):result.ok!==true))throw Error(en?'Request failed. Check your data and try again.':result?.error||'درخواست انجام نشد. دوباره تلاش کن.');
   return result;
  });
 }catch(error){
  if(error instanceof Error&&error.name==='Error')throw error;
  throw new Unconfirmed(en?'No confirmation. Reconnect and check before retrying.':'تأیید دریافت نشد. پس از اتصال، وضعیت را بررسی و دوباره تلاش کن.');
 }
}

/** Fetch timeout using APIs available in Safari 16. */
export function fetchWithTimeout(input:RequestInfo|URL,init?:RequestInit,timeoutMs?:number):Promise<Response>;
export function fetchWithTimeout<T>(input:RequestInfo|URL,init:RequestInit,timeoutMs:number|undefined,consume:(response:Response)=>T|Promise<T>):Promise<T>;
export async function fetchWithTimeout<T>(input:RequestInfo|URL,init:RequestInit={},timeoutMs=15000,consume?:(response:Response)=>T|Promise<T>):Promise<Response|T>{
 const controller=new AbortController();
 const abort=()=>controller.abort();
 if(init.signal?.aborted)controller.abort();
 else init.signal?.addEventListener('abort',abort,{once:true});
 const timer=setTimeout(abort,timeoutMs);
 try{
  const response=await fetch(input,{...init,signal:controller.signal});
  // A fetch resolves at headers. Body consumers must remain inside this
  // deadline and continue listening to caller cancellation until finished.
  return consume?await consume(response):response;
 }
 finally{clearTimeout(timer);init.signal?.removeEventListener('abort',abort)}
}
