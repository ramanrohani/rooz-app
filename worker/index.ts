import {sendCampaignTelegram} from '../lib/campaign-telegram';
import {suggestionsRequest} from '../lib/suggestions';
import {publishCampaignBatch} from '../lib/campaign-delivery';
import {insertPersonalDigests} from '../lib/notice-digests';
import {deviceRequest,runWebPush} from '../lib/web-push';
import {runNoticeSchedule} from '../lib/notice-schedule';
import {notificationsRequest} from '../lib/notifications';
import {analyticsRequest,runOperationsRetention,refreshAnalytics} from '../lib/admin/analytics';
import {featureEnabled} from '../lib/admin/flags';
import {configured as adminConfigured,type AdminEnv} from '../lib/admin/auth';
import {readinessSample,recordHealth} from '../lib/admin/health';
import {telegramChatAllowed} from '../lib/admin/users';
import {refreshPopulation} from '../lib/admin/dashboard';
import {adminRequest,isAdminPath} from '../lib/admin/routes';
import {publicPage} from '../lib/public-pages';
import {needsOnboarding,onboardingRequest} from '../lib/onboarding';
import {stagingHealth,canonicalLimitedHealth,canonicalLimitedConfig} from '../lib/staging-health';
import {disabledGoogleResponse,disabledTelegramResponse,googleOmitted,telegramOmitted,modeJson,stagingIntegrationMode,STAGING_ORIGIN} from '../lib/staging-integration-mode';
import {monitorStagingJob,recordStagingFailure} from '../lib/staging-monitoring';
import {authRequest,currentUser,reply,RequestTooLarge,type MultiEnv} from '../lib/multiuser-auth';
import {localCookie,needsDevice,offlineKey} from '../lib/offline-key';
import {dataRequest} from '../lib/multiuser-data';
import {cycleRequest} from '../lib/multiuser-cycle';
import {goalsRequest} from '../lib/multiuser-goals';
import {telegramRequestMulti,runTelegramMulti} from '../lib/multiuser-telegram';
import {telegramWebhook} from '../lib/telegram-webhook';
import {googleCalendarRequest,runGoogleCalendarCron,flushConnectionOutbox,type GoogleCalendarEnv} from '../lib/google-calendar';
import {accountPage,accountScript} from '../lib/multiuser-pages';
import {accountDataRequest,runAccountDeletionCleanup,runDedicatedAccountDeletionUnit,withDeletionAccessGuard,testDeletionLedgerAccess,deletionCronRecentlyProved} from '../lib/account-data';
import {dedicatedDeletionCron,dedicatedDeletionEnabled,deletionHttpBudget,deletionScheduledBudget,withDeletionD1Budget} from '../lib/staging-deletion-budget';
import {feedbackRequest,runFeedbackRetentionCleanup} from '../lib/feedback';
import {deletionStatusPage,deletionStatusScript} from '../lib/account-deletion-page';
import {telegramRequest,runTelegram,type TelegramEnv} from '../lib/telegram';
import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";

const worker = {
  async scheduled(event: ScheduledController, env: Cloudflare.Env, ctx: ExecutionContext) {
   const source = env as unknown as GoogleCalendarEnv & AdminEnv;
   const mode=stagingIntegrationMode(source);
   if(mode==='invalid'||(mode==='google-deferred'&&!canonicalLimitedConfig(source)))return;
   const dedicated=event.cron===dedicatedDeletionCron;
   const multi=dedicated&&dedicatedDeletionEnabled(source)?withDeletionD1Budget(source,deletionScheduledBudget):source;
   const admin=multi;
   if (multi.MAINTENANCE_MODE==='true'||await featureEnabled(admin,'maintenance')) {
    console.info({component:'rooz-staging',event:'scheduled_skipped_maintenance'});
    return;
   }
   if(dedicated) {
    if(dedicatedDeletionEnabled(multi))await monitorStagingJob('account_deletion',()=>runDedicatedAccountDeletionUnit(multi,event.scheduledTime));
    return;
   }
   if (multi.AUTH_MODE==='multiuser' && multi.APP_ENV==='staging') {

    if(multi.NOTIFICATIONS_ENABLED==='true'){
     const guarded=withDeletionAccessGuard(multi);
     ctx.waitUntil((async()=>{
      await runNoticeSchedule(guarded,event.scheduledTime);
      await insertPersonalDigests(guarded,event.scheduledTime);
      await runWebPush(guarded,event.scheduledTime);
      await publishCampaignBatch(guarded,event.scheduledTime);
      if(!telegramOmitted(guarded))await sendCampaignTelegram({...guarded,OPS_TELEGRAM_ALLOWED:(chatId:string)=>telegramChatAllowed(guarded.DB,chatId)},event.scheduledTime);
     })().catch(()=>recordStagingFailure('notifications_job_failed')));
    }
    const minute=Math.floor(event.scheduledTime/60000);
    const sample=adminConfigured(admin)&&minute%5===0;
    if(sample){
     ctx.waitUntil(recordHealth(admin,'cron',null,event.scheduledTime));
     if(minute%15===0)ctx.waitUntil(readinessSample(admin));
     if(minute%60===0){
      ctx.waitUntil(refreshPopulation(multi.DB).catch(()=>console.warn({component:'rooz-admin',event:'population_refresh_failed'})));
      ctx.waitUntil(refreshAnalytics(multi.DB).catch(()=>console.warn({component:'rooz-admin',event:'analytics_refresh_failed'})));
     }
    }
    ctx.waitUntil(runOperationsRetention(admin,event.scheduledTime)
     .catch(()=>console.warn({component:'rooz-admin',event:'retention_failed'})));
    const observe=(service:'telegram_bot'|'google_calendar'|'account_deletion'|'feedback_retention')=>sample?
     (success:boolean,startedAt:number)=>recordHealth(admin,service,success?null:'job_failed',startedAt):undefined;
    const telegram={...withDeletionAccessGuard(multi),OPS_TELEGRAM_ALLOWED:(chatId:string)=>telegramChatAllowed(multi.DB,chatId)};
    if(!telegramOmitted(multi))ctx.waitUntil(monitorStagingJob('telegram',()=>runTelegramMulti(telegram),observe('telegram_bot')));
    if(!googleOmitted(multi))ctx.waitUntil(monitorStagingJob('google_calendar',()=>runGoogleCalendarCron(multi),observe('google_calendar')));
    if(!dedicatedDeletionEnabled(multi))ctx.waitUntil(monitorStagingJob('account_deletion',()=>runAccountDeletionCleanup(multi),observe('account_deletion')));
    ctx.waitUntil(monitorStagingJob('feedback_retention',()=>runFeedbackRetentionCleanup(multi),observe('feedback_retention')));
   }else{
    ctx.waitUntil((multi.AUTH_MODE==='multiuser'?runTelegramMulti(multi):runTelegram(env as unknown as TelegramEnv)).catch(()=>console.error("Telegram scheduled delivery failed")));
   }
  },
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {

    let installLocal=false;
    const source=env as unknown as AdminEnv;
    const pathForLimit=new URL(request.url).pathname;
    const mode=stagingIntegrationMode(source);
    if(mode==='invalid'||(mode==='google-deferred'&&new URL(request.url).origin!==STAGING_ORIGIN))return modeJson({status:'blocked',code:'STAGING_INTEGRATION_SCOPE_INVALID'});
    if(mode==='google-deferred'){
     if(pathForLimit==='/health/staging-integrations-deferred')return canonicalLimitedHealth(source);
     if(telegramOmitted(source)&&(pathForLimit==='/api/telegram'||pathForLimit.startsWith('/api/telegram/')))return disabledTelegramResponse();
     if(pathForLimit.startsWith('/api/google-calendar/')||pathForLimit==='/api/google-calendar')return disabledGoogleResponse(request,source);
     if(pathForLimit!=='/health'&&!canonicalLimitedConfig(source))return modeJson({status:'blocked',code:'STAGING_NON_GOOGLE_CONFIGURATION_INCOMPLETE'});
    }else if(pathForLimit==='/health/staging-integrations-deferred')return modeJson({status:'blocked',code:'STAGING_INTEGRATION_MODE_NOT_ENABLED'},404);
    const admin=dedicatedDeletionEnabled(source)&&pathForLimit==='/api/account/delete'?
     withDeletionD1Budget(source,deletionHttpBudget):source;
    if(isAdminPath(new URL(request.url).pathname))return adminRequest(request,admin);
    const guarded=withDeletionAccessGuard(admin);
    const multi=admin.APP_ENV==='staging'?{...guarded,
     ...(mode==='google-deferred'?{STAGING_AUTH_BOOTSTRAP_GUARD:async(action:string)=>{
      try{
       if(['signup-start','signup-resend','signup-verify','signup-complete','register'].includes(action)&&!await deletionCronRecentlyProved(guarded.DB))return false;
       return await testDeletionLedgerAccess(guarded);
      }catch{return false}
     }}:{}),
     OPS_MAIL_RESULT:(ok:boolean,start:number)=>ctx.waitUntil(recordHealth(admin,'email',ok?null:'delivery_failed',start)),
     OPS_TELEGRAM_ALLOWED:(chatId:string)=>telegramChatAllowed(guarded.DB,chatId),
    }:guarded;
    if(multi.AUTH_MODE==='multiuser'){
     const path=new URL(request.url).pathname;
     try{
      if(multi.APP_ENV!=='staging')return reply({error:'Staging configuration required'},503);
      const maintenance=multi.MAINTENANCE_MODE==='true'||await featureEnabled(admin,'maintenance');
      if(path==='/health')return stagingHealth(maintenance?{...multi,MAINTENANCE_MODE:'true'}:multi);
      if(maintenance)return reply({error:'سرویس موقتاً در حال نگهداری و بازیابی است.',code:'STAGING_MAINTENANCE_MODE'},503,{'Retry-After':'300'});
      // Worker-first is mandatory for this scoped canonical release. Vinext
      // assumes hashed client chunks are normally routed by the asset service;
      // explicitly delegate ONLY the public generated build assets after the
      // exact host/config/maintenance guards. Never forward dynamic/data/API
      // paths or non-read methods, and never allow an alternate host bypass.
      if(mode==='google-deferred'&&(path.startsWith('/_next/static/')||path==='/vinext-client-entry-manifest.json')){
       if(request.method!=='GET'&&request.method!=='HEAD')return modeJson({code:'METHOD_NOT_ALLOWED'},405);
       // Generated build names have ASCII segments and file extensions. Do not
       // pass encoded separators or traversal-like names to the asset router.
       if(path!=='/vinext-client-entry-manifest.json'&&!/^\/_next\/static\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+$/.test(path))return modeJson({code:'ASSET_NOT_FOUND'},404);
       const assets=(env as unknown as {ASSETS?:Fetcher}).ASSETS;
       if(!assets)return modeJson({code:'STAGING_ASSET_BINDING_MISSING'});
       const headers=new Headers(request.headers);
       for(const name of ['Cookie','Authorization','Proxy-Authorization','Cf-Access-Jwt-Assertion'])headers.delete(name);
       return await assets.fetch(new Request(request.url,{method:request.method,headers}));
      }
      if(path==='/welcome-preview.js')return new Response('',{status:410});
      if(['/privacy','/terms','/support','/data-deletion'].includes(path))return publicPage(request,multi,path);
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
       const params=new URL(request.url).searchParams,mode=params.get('mode')||'login';
       if(['partner','disconnect'].includes(mode))return Response.redirect(new URL('/?page=settings',request.url).href,302);
       if(mode==='register'&&await currentUser(request.headers.get('cookie')||'',multi))return Response.redirect(new URL('/',request.url).href,302);
       return accountPage(mode,params.get('lang')==='en'?'en':'fa');
      }
      if(path.startsWith('/api/')){
       if(path==='/api/analytics/preferences'||path==='/api/analytics/activity')
        return await analyticsRequest(request,multi,path);
       if(path==='/api/telegram/webhook'){
        const startedAt=Date.now();
        const response=await telegramWebhook(request,multi);
        if(response.ok||response.status>=500)
         ctx.waitUntil(recordHealth(admin,'telegram_webhook',response.ok?null:'webhook_failed',startedAt));
        return response;
       }
       if(path==='/api/google-calendar/webhook')return await googleCalendarRequest(request,multi as GoogleCalendarEnv,ctx);
       if(path==='/api/feedback'||path.startsWith('/api/feedback/')){
        return await feedbackRequest(request,multi,ctx);
       }
       if(Number(request.headers.get('Content-Length')||0)>20000)return reply({error:'درخواست بزرگ است.'},413);
       if(path.startsWith('/api/auth/')){
        const response=await authRequest(request,multi,ctx);
        if(path==='/api/auth/login'&&response.status===401)recordStagingFailure('auth_login_rejected');
        return localCookie(response);
       }
       if(path==='/api/offline-key')return offlineKey(request,multi);
       if(path.startsWith('/api/account/'))return localCookie(await accountDataRequest(request,multi,ctx));
       if(path==='/api/suggestions')return await suggestionsRequest(request,multi);
       if(path==='/api/notifications/devices')return await deviceRequest(request,multi);
       if(path==='/api/notifications')return await notificationsRequest(request,multi);
       if(path==='/api/onboarding')return await onboardingRequest(request,multi);
       if(path==='/api/partner/invite-preview')return await dataRequest(request,multi);
       if(path==='/api/calendar'){
        const res=await dataRequest(request,multi);
        if(request.method==='POST'&&res.ok&&!googleOmitted(multi)){
         ctx.waitUntil((async()=>{const u=await currentUser(request.headers.get('cookie')||'',multi);if(!u)return;const c=await multi.DB.prepare("SELECT id FROM mu_gcal_connections WHERE user_id=? AND status='connected' AND sync_enabled=1").bind(u.id).first<{id:string}>();if(c)await flushConnectionOutbox(multi as GoogleCalendarEnv,c.id,5)})().catch(()=>recordStagingFailure('google_outbox_failed')));
        }
        return res;
       }
       if(path==='/api/cycle')return await cycleRequest(request,multi);
       if(path==='/api/goals'){
        const res=await goalsRequest(request,multi);
        if(request.method==='POST'&&res.ok&&!googleOmitted(multi)){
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
       installLocal=needsDevice(request.headers.get('cookie')||'');
      }
     }catch(error){
      if(error instanceof RequestTooLarge)return reply({error:'درخواست بزرگ است.'},413);
      if(error instanceof RangeError)return reply({error:'درخواست نامعتبر است.'},400);
      recordStagingFailure('application_exception');
      ctx.waitUntil(recordHealth(admin,'application_errors','application_exception',Date.now()));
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
      ctx.waitUntil(recordHealth(admin,'application_errors','application_exception',Date.now()));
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
      const page=new Response(response.body,{status:response.status,statusText:response.statusText,headers});
      return installLocal&&response.ok?localCookie(page,true):page;
    }
    return response;
  },
};

// Keep canonical diagnostic pages non-indexable and unshared; normal mode unchanged.
const normalFetch=worker.fetch;
worker.fetch=async function(request,env,ctx){
 const response=await normalFetch(request,env,ctx);
 if(stagingIntegrationMode(env as unknown as AdminEnv)==='off')return response;
 const headers=new Headers(response.headers);
 headers.set('Cache-Control','private, no-store, max-age=0');headers.set('CDN-Cache-Control','no-store');headers.set('Cloudflare-CDN-Cache-Control','no-store');headers.set('X-Robots-Tag','noindex, nofollow');
 return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
};
export default worker;
