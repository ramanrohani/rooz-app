// Canonical Staging only. This is not a normal release or an additional login system.
export const STAGING_ORIGIN='https://therealraman.shop';
export const LIMITED_GOOGLE_CODE='STAGING_LIMITED_GOOGLE_DEFERRED';
export const LIMITED_TELEGRAM_CODE='STAGING_LIMITED_TELEGRAM_DEFERRED';
export const LIMITED_TELEGRAM_MESSAGE='تلگرام در این نسخهٔ استیجینگ موقتاً غیرفعال است.';
export const LIMITED_GOOGLE_MESSAGE='تقویم گوگل در این نسخهٔ استیجینگ موقتاً غیرفعال است.';
export type StagingIntegrationModeEnv={STAGING_GOOGLE_DISABLED?:string;STAGING_TELEGRAM_DISABLED?:string;STAGING_TELEGRAM_DISABLED_APPROVED_SHA?:string;TELEGRAM_BOT_TOKEN?:string;TELEGRAM_WEBHOOK_SECRET?:string;STAGING_GOOGLE_DISABLED_APPROVED_SHA?:string;APP_ENV?:string;AUTH_MODE?:string;APP_ORIGIN?:string;ROOZ_RELEASE_SHA?:string;GOOGLE_CLIENT_ID?:string;GOOGLE_CLIENT_SECRET?:string;GOOGLE_REDIRECT_URI?:string};
export function stagingIntegrationMode(env:StagingIntegrationModeEnv):'off'|'google-deferred'|'invalid'{
 const telegramOff=env.STAGING_TELEGRAM_DISABLED===undefined||env.STAGING_TELEGRAM_DISABLED==='false';
 if(env.STAGING_GOOGLE_DISABLED===undefined||env.STAGING_GOOGLE_DISABLED==='false')return telegramOff?'off':'invalid';
 // This owner-approved variant defers BOTH providers. Missing/false Telegram
 // in a Google-disabled handoff is not permission to reuse the old bot.
 if(env.STAGING_TELEGRAM_DISABLED!=='true'||env.STAGING_TELEGRAM_DISABLED_APPROVED_SHA!==env.ROOZ_RELEASE_SHA||env.TELEGRAM_BOT_TOKEN||env.TELEGRAM_WEBHOOK_SECRET)return 'invalid';
 return env.STAGING_GOOGLE_DISABLED==='true'&&env.APP_ENV==='staging'&&env.AUTH_MODE==='multiuser'&&env.APP_ORIGIN===STAGING_ORIGIN&&/^[a-f0-9]{40}$/.test(env.ROOZ_RELEASE_SHA||'')&&env.STAGING_GOOGLE_DISABLED_APPROVED_SHA===env.ROOZ_RELEASE_SHA&&!env.GOOGLE_CLIENT_ID&&!env.GOOGLE_CLIENT_SECRET&&!env.GOOGLE_REDIRECT_URI?'google-deferred':'invalid';
}
export const googleOmitted=(env:StagingIntegrationModeEnv)=>stagingIntegrationMode(env)!=='off';
export const telegramOmitted=(env:StagingIntegrationModeEnv)=>stagingIntegrationMode(env)!=='off';
export function disabledTelegramResponse(){return modeJson({error:LIMITED_TELEGRAM_MESSAGE,configured:false,connected:false,code:LIMITED_TELEGRAM_CODE})}
export function modeJson(body:Record<string,unknown>,status=503){return Response.json(body,{status,headers:{'Cache-Control':'private, no-store, max-age=0','CDN-Cache-Control':'no-store','Cloudflare-CDN-Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'}})}
export function disabledGoogleResponse(request:Request,env:StagingIntegrationModeEnv):Response{
 if(stagingIntegrationMode(env)!=='google-deferred'||new URL(request.url).origin!==STAGING_ORIGIN)return modeJson({status:'blocked',code:'STAGING_INTEGRATION_SCOPE_INVALID'});
 if(request.method==='GET'&&new URL(request.url).pathname==='/api/google-calendar/status')return modeJson({configured:false,connected:false,syncEnabled:false,autoSync:false,exportGoalSessions:false,status:'disconnected',statusReason:LIMITED_GOOGLE_CODE,configError:LIMITED_GOOGLE_MESSAGE,code:LIMITED_GOOGLE_CODE,calendars:[],conflicts:[]},200);
 return modeJson({error:LIMITED_GOOGLE_MESSAGE,code:LIMITED_GOOGLE_CODE});
}
export function disabledCleanupHasNoWork(job:{access_token_enc:string;refresh_token_enc:string;channels:string}){
 try{const channels:unknown=JSON.parse(job.channels);return job.access_token_enc===''&&job.refresh_token_enc===''&&Array.isArray(channels)&&channels.length===0;}catch{return false}
}
