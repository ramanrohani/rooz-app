import {publicPage} from '../lib/public-pages';
import {needsOnboarding,onboardingRequest} from '../lib/onboarding';
import {stagingHealth} from '../lib/staging-health';
import {authRequest,currentUser,reply,type MultiEnv} from '../lib/multiuser-auth';
import {dataRequest} from '../lib/multiuser-data';
import {cycleRequest} from '../lib/multiuser-cycle';
import {goalsRequest} from '../lib/multiuser-goals';
import {telegramRequestMulti,runTelegramMulti} from '../lib/multiuser-telegram';
import {telegramWebhook} from '../lib/telegram-webhook';
import {accountPage,accountScript} from '../lib/multiuser-pages';
import {telegramRequest,runTelegram,type TelegramEnv} from '../lib/telegram';
import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";

const worker = {
  async scheduled(_event: ScheduledController, env: Cloudflare.Env, ctx: ExecutionContext) { ctx.waitUntil(((env as unknown as MultiEnv).AUTH_MODE==='multiuser'?runTelegramMulti(env as unknown as MultiEnv):runTelegram(env as unknown as TelegramEnv)).catch(()=>console.error("Telegram scheduled delivery failed"))); },
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {

    const multi=env as unknown as MultiEnv;
    if(multi.AUTH_MODE==='multiuser'){
     const path=new URL(request.url).pathname;
     try{
      if(multi.APP_ENV!=='staging')return reply({error:'Staging configuration required'},503);
      if(path==='/health')return stagingHealth(multi);
      if(path==='/welcome-preview.js')return new Response('',{status:410});
      if(['/privacy','/terms','/support','/data-deletion'].includes(path))return publicPage(request,multi,path);
      if(path==='/multiuser-account.js')return new Response(accountScript,{headers:{'Content-Type':'text/javascript','Cache-Control':'no-store'}});
      if(path==='/auth/continue')return Response.redirect(new URL('/account?mode=login',request.url).href,302);
      if(path==='/onboarding'){
       const user=await currentUser(request.headers.get('cookie')||'',multi);
       if(!user)return Response.redirect(new URL('/account?mode=login',request.url).href,302);
       if(!await needsOnboarding(multi,user.id)&&new URL(request.url).searchParams.get('revisit')!=='1')return Response.redirect(new URL('/',request.url).href,302);
      }
      if(path==='/login'||path==='/account'){
       const mode=new URL(request.url).searchParams.get('mode')||'login';
       if(['partner','disconnect'].includes(mode))return Response.redirect(new URL('/?page=settings',request.url).href,302);
       if(mode==='register'&&await currentUser(request.headers.get('cookie')||'',multi))return Response.redirect(new URL('/',request.url).href,302);
       return accountPage(mode);
      }
      if(path.startsWith('/api/')){
       if(path==='/api/telegram/webhook')return await telegramWebhook(request,multi);
       if(Number(request.headers.get('Content-Length')||0)>20000)return reply({error:'درخواست بزرگ است.'},413);
       if(path.startsWith('/api/auth/'))return await authRequest(request,multi);
       if(path==='/api/onboarding')return await onboardingRequest(request,multi);
       if(path==='/api/calendar')return await dataRequest(request,multi);
       if(path==='/api/cycle')return await cycleRequest(request,multi);
       if(path==='/api/goals')return await goalsRequest(request,multi);
       if(path==='/api/telegram')return await telegramRequestMulti(request,multi);
       return reply({error:'یافت نشد'},404);
      }
      if(path==='/'){
       const user=await currentUser(request.headers.get('cookie')||'',multi);
       if(!user)return publicPage(request,multi,path);
       if(await needsOnboarding(multi,user.id))return Response.redirect(new URL('/onboarding',request.url).href,302);
      }
     }catch(error){return error instanceof RangeError?reply({error:error.message},400):reply({error:'درخواست انجام نشد؛ دوباره تلاش کن.'},500)}
    }
    if(new URL(request.url).pathname==='/api/telegram')return telegramRequest(request,env as unknown as TelegramEnv);
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    const response=await runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
    const pathname=new URL(request.url).pathname;
    if(pathname==='/'||pathname==='/login'||pathname==='/onboarding'||pathname.startsWith('/api/')){
      const headers=new Headers(response.headers);headers.set('Cache-Control','private, no-store, max-age=0');headers.set('CDN-Cache-Control','no-store');headers.set('Cloudflare-CDN-Cache-Control','no-store');headers.set('Vary','Cookie');
      return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
    }
    return response;
  },
};

export default worker;


