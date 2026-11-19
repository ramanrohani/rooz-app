import {env} from 'cloudflare:workers';
import type {AccessConfig} from '../../../lib/access-auth';
export async function GET(request:Request){
 const config=env as unknown as AccessConfig,url=new URL(request.url);
 if(config.AUTH_MODE==='cloudflare-access'){
  if(!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(config.ACCESS_TEAM_DOMAIN||'')||!config.ACCESS_AUD)return new Response('تنظیمات ورود Cloudflare کامل نشده است.',{status:503});
  // This protected navigation performs Access authentication, then returns home.
  return Response.redirect(url.origin+'/auth/session',302);
 }
 return Response.redirect(url.origin+'/signin-with-chatgpt?return_to=%2F',302);
}
