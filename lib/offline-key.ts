import {currentUser,randomToken,reply,type MultiEnv} from './multiuser-auth';

const prefix='__Host-rooz_local=';
function device(cookie:string){
 return cookie.split(';').map(v=>v.trim()).find(v=>v.startsWith(prefix))?.slice(prefix.length);
}

// A short-lived wrapping secret for this browser. Never accepted for authentication.
// Rotate on *every* session change, including registration and account deletion.
export function localCookie(response:Response,install=false){
 if(!install&&!response.headers.has('Set-Cookie'))return response;
 const headers=new Headers(response.headers);
 headers.append('Set-Cookie',prefix+(install?randomToken():'')+'; Path=/; Secure; SameSite=Strict; Max-Age='+(install?86400:0));
 return new Response(response.body,{headers,status:response.status});
}

export function needsDevice(cookie:string){
 return !/^[a-f0-9]{64}$/.test(device(cookie)||'');
}

// One random data key per account. The existing private space and account erasure
// own its lifetime. Neither login credentials nor session IDs enter local storage.
export async function offlineKey(request:Request,env:MultiEnv){
 const cookie=request.headers.get('cookie')||'';
 if(request.method!=='POST'||request.headers.get('origin')!==new URL(request.url).origin||
    needsDevice(cookie)||request.headers.get('X-Rooz-Device')!==device(cookie))return reply({},403);
 const user=await currentUser(cookie,env);
 if(!user||user.id!==request.headers.get('X-Rooz-Account'))return reply({},401);
 const id='offline:'+user.id;
 const lookup=()=>env.DB.prepare("SELECT body FROM mu_records WHERE id=? AND owner_id=? AND kind='offline_key'").bind(id,user.id).first<{body:string}>();
 let row=await lookup();
 if(!row){
  await env.DB.prepare("INSERT OR IGNORE INTO mu_records(id,space_id,owner_id,kind,body,updated) SELECT ?,space_id,user_id,'offline_key',?,? FROM mu_members WHERE user_id=? AND kind='solo'")
   .bind(id,JSON.stringify({key:randomToken()}),Date.now(),user.id).run();
  row=await lookup();
 }
 return row?reply({account:user.id,key:JSON.parse(row.body).key}):reply({},503);
}
