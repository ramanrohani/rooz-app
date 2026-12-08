import {discoveryResponse, noIndex, publicPaths} from '../lib/seo';
import {publicPage} from '../lib/public-pages';
import {needsOnboarding,onboardingRequest} from '../lib/onboarding';
import {stagingHealth} from '../lib/staging-health';
import {monitorStagingJob,recordStagingFailure} from '../lib/staging-monitoring';
import {authRequest,currentUser,reply,RequestTooLarge,type MultiEnv} from '../lib/multiuser-auth';
import {dataRequest} from '../lib/multiuser-data';
import {cycleRequest} from '../lib/multiuser-cycle';
import {goalsRequest} from '../lib/multiuser-goals';
import {telegramRequestMulti,runTelegramMulti} from '../lib/multiuser-telegram';
import {telegramWebhook} from '../lib/telegram-webhook';
import {googleCalendarRequest,runGoogleCalendarCron,flushConnectionOutbox,type GoogleCalendarEnv} from '../lib/google-calendar';
import {accountPage,accountScript} from '../lib/multiuser-pages';
import {accountDataRequest,runAccountDeletionCleanup,withDeletionAccessGuard} from '../lib/account-data';
import {feedbackRequest,runFeedbackRetentionCleanup} from '../lib/feedback';
import {deletionStatusPage,deletionStatusScript} from '../lib/account-deletion-page';
import {telegramRequest,runTelegram,type TelegramEnv} from '../lib/telegram';
import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";

const worker = {
  async scheduled(_event: ScheduledController, env: Cloudflare.Env, ctx: ExecutionContext) {
   const multi = env as unknown as GoogleCalendarEnv;
   if (multi.MAINTENANCE_MODE==='true') {
    console.info({component:'rooz-staging',event:'scheduled_skipped_maintenance'});
    return;
   }
   if (multi.AUTH_MODE==='multiuser' && multi.APP_ENV==='staging') {
    ctx.waitUntil(monitorStagingJob('telegram',()=>runTelegramMulti(multi)));
    ctx.waitUntil(monitorStagingJob('google_calendar',()=>runGoogleCalendarCron(multi)));
    ctx.waitUntil(monitorStagingJob('account_deletion',()=>runAccountDeletionCleanup(multi)));
    ctx.waitUntil(monitorStagingJob('feedback_retention',()=>runFeedbackRetentionCleanup(multi)));
   }else{
    ctx.waitUntil((multi.AUTH_MODE==='multiuser'?runTelegramMulti(multi):runTelegram(env as unknown as TelegramEnv)).catch(()=>console.error("Telegram scheduled delivery failed")));
   }
  },
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    const response = await worker.handleRequest(request, env, ctx);
    if (response.headers.has('X-Robots-Tag')) return response;
    const headers = new Headers(response.headers);
    headers.set('X-Robots-Tag', noIndex);
    return new Response(response.body, {status: response.status, statusText: response.statusText, headers});
  },
  async handleRequest(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>): Promise<Response> {

    const multi=withDeletionAccessGuard(env as unknown as MultiEnv);
    const url = new URL(request.url);
    // Keep staging crawlable for noindex discovery, including during maintenance.
    // The existing application gate continues to reserve multiuser mode for staging.
    const discovery = discoveryResponse(request, multi.APP_ENV === 'production' ? {} : multi);
    if (discovery) return discovery;
    if(multi.AUTH_MODE==='multiuser'){
     const path=new URL(request.url).pathname;
     try{
      if(multi.APP_ENV!=='staging')return reply({error:'Staging configuration required'},503);
      if(path==='/health')return stagingHealth(multi);
      if(multi.MAINTENANCE_MODE==='true')return reply({error:'سرویس موقتاً در حال نگهداری و بازیابی است.',code:'STAGING_MAINTENANCE_MODE'},503,{'Retry-After':'300'});
      if(path==='/welcome-preview.js')return new Response('',{status:410});
      const publicPath = publicPaths.find(page => page === path);
      if (publicPath && publicPath !== '/') return publicPage(request, multi, publicPath);
      if ((request.method === 'GET' || request.method === 'HEAD') &&
          publicPaths.some(page => page !== '/' && path === page + '/')) {
       url.pathname = path.slice(0, -1);
       return Response.redirect(url, 308);
      }
      if(path==='/multiuser-account.js')return new Response(accountScript,{headers:{'Content-Type':'text/javascript','Cache-Control':'no-store'}});
      if(path==='/account/deletion'&&request.method==='GET')return deletionStatusPage();
      if(path==='/account/deletion.js'&&request.method==='GET')return deletionStatusScript();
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
       if(path==='/api/google-calendar/webhook')return await googleCalendarRequest(request,multi as GoogleCalendarEnv,ctx);
       if(path==='/api/feedback'||path.startsWith('/api/feedback/')||path==='/api/admin/feedback'||path.startsWith('/api/admin/feedback/')){
        return await feedbackRequest(request,multi,ctx);
       }
       if(Number(request.headers.get('Content-Length')||0)>20000)return reply({error:'درخواست بزرگ است.'},413);
       if(path.startsWith('/api/auth/')){
        const response=await authRequest(request,multi,ctx);
        if(path==='/api/auth/login'&&response.status===401)recordStagingFailure('auth_login_rejected');
        return response;
       }
       if(path.startsWith('/api/account/'))return await accountDataRequest(request,multi,ctx);
       if(path==='/api/onboarding')return await onboardingRequest(request,multi);
       if(path==='/api/calendar'){
        const res=await dataRequest(request,multi);
        if(request.method==='POST'&&res.ok){
         ctx.waitUntil((async()=>{const u=await currentUser(request.headers.get('cookie')||'',multi);if(!u)return;const c=await multi.DB.prepare("SELECT id FROM mu_gcal_connections WHERE user_id=? AND status='connected' AND sync_enabled=1").bind(u.id).first<{id:string}>();if(c)await flushConnectionOutbox(multi as GoogleCalendarEnv,c.id,5)})().catch(()=>recordStagingFailure('google_outbox_failed')));
        }
        return res;
       }
       if(path==='/api/cycle')return await cycleRequest(request,multi);
       if(path==='/api/goals'){
        const res=await goalsRequest(request,multi);
        if(request.method==='POST'&&res.ok){
         ctx.waitUntil((async()=>{const u=await currentUser(request.headers.get('cookie')||'',multi);if(!u)return;const c=await multi.DB.prepare("SELECT id FROM mu_gcal_connections WHERE user_id=? AND status='connected' AND sync_enabled=1").bind(u.id).first<{id:string}>();if(c)await flushConnectionOutbox(multi as GoogleCalendarEnv,c.id,5)})().catch(()=>recordStagingFailure('google_outbox_failed')));
        }
        return res;
       }
       if(path==='/api/telegram')return await telegramRequestMulti(request,multi);
       if(path==='/api/google-calendar'||path.startsWith('/api/google-calendar/'))return await googleCalendarRequest(request,multi as GoogleCalendarEnv,ctx);
       return reply({error:'یافت نشد'},404);
      }
      if(path==='/'){
       const user=await currentUser(request.headers.get('cookie')||'',multi);
       if(!user)return publicPage(request,multi,path);
       if(await needsOnboarding(multi,user.id))return Response.redirect(new URL('/onboarding',request.url).href,302);
      }
     }catch(error){
      if(error instanceof RequestTooLarge)return reply({error:'درخواست بزرگ است.'},413);
      if(error instanceof RangeError)return reply({error:'درخواست نامعتبر است.'},400);
      recordStagingFailure('application_exception');
      return reply({error:'درخواست انجام نشد؛ دوباره تلاش کن.'},500);
     }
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
    const response=await runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx)).catch((error:unknown)=>{
     if(multi.APP_ENV!=='staging')throw error;
     recordStagingFailure('application_exception');
     return reply({error:'درخواست انجام نشد؛ دوباره تلاش کن.'},500);
    });
    const pathname=new URL(request.url).pathname;
    if(pathname==='/'||pathname==='/login'||pathname==='/onboarding'||pathname.startsWith('/api/')){
      const headers=new Headers(response.headers);headers.set('Cache-Control','private, no-store, max-age=0');headers.set('CDN-Cache-Control','no-store');headers.set('Cloudflare-CDN-Cache-Control','no-store');headers.set('Vary','Cookie');
      if((env as unknown as MultiEnv).APP_ENV==='staging'){
       headers.append('Content-Security-Policy',"frame-ancestors 'none'");
       headers.set('X-Content-Type-Options','nosniff');
       headers.set('Referrer-Policy','no-referrer');
      }
      return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
    }
    return response;
  },
};

export default worker;


