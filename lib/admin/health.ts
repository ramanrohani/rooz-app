import {telegramOmitted} from '../staging-integration-mode';
import { configured, json, type AdminEnv } from './auth';
import { dayMs } from './time';
import { stagingHealth } from '../staging-health';
import { checkGoogleBindings } from '../google-calendar';
import { checkAccountDeletionReadiness } from '../account-data';

export const services=[
 'worker','d1','telegram_bot','telegram_webhook','google_calendar','email','cron','account_deletion',
 'feedback_retention','application_errors',
] as const;
type Service=typeof services[number];
type HealthCode='check_failed'|'job_failed'|'delivery_failed'|'webhook_failed'|'application_exception'|'not_ready';

export async function recordHealth(env:AdminEnv,service:Service,code:HealthCode|null,startedAt:number) {
 if (!configured(env)) return;
 const now=Date.now();
 try {
  await env.DB.batch([
   env.DB.prepare(`INSERT INTO ops_health_latest(service,success_at,failure_at,latency_ms,error_code) VALUES(?,?,?,?,?)
    ON CONFLICT(service) DO UPDATE SET success_at=COALESCE(excluded.success_at,success_at),
    failure_at=COALESCE(excluded.failure_at,failure_at),latency_ms=excluded.latency_ms,
    error_code=COALESCE(excluded.error_code,error_code)`)
    .bind(service,code?null:now,code?now:null,now-startedAt,code),
   env.DB.prepare(`INSERT INTO ops_health_daily(day,service,samples,failures) VALUES(?,?,1,?)
    ON CONFLICT(day,service) DO UPDATE SET samples=samples+1,failures=failures+excluded.failures`)
    .bind(Math.floor(now/dayMs),service,code?1:0),
  ]);
 } catch {
  console.warn({component:'rooz-admin',event:'health_write_failed',service});
 }
}

export async function readinessSample(env:AdminEnv) {
 const start=Date.now();
 try {
  await env.DB.prepare('SELECT 1 AS ready').first();
  await recordHealth(env,'d1',null,start);
 } catch {
  await recordHealth(env,'d1','check_failed',start);
 }
 const checkStarted=Date.now();
 const response=await stagingHealth(env);
 await recordHealth(env,'worker',response.ok?null:'not_ready',checkStarted);
}

export async function adminHealth(env:AdminEnv) {
 const now=Date.now();
 const day=Math.floor(now/dayMs);
 const [last,counts]=await Promise.all([
  env.DB.prepare('SELECT * FROM ops_health_latest').all<{service:Service;success_at:number|null;failure_at:number|null;latency_ms:number;error_code:HealthCode|null}>(),
  env.DB.prepare(`SELECT service,SUM(samples) AS samples,SUM(failures) AS failures FROM ops_health_daily
   WHERE day BETWEEN ? AND ? GROUP BY service`).bind(day-6,day).all<{service:Service;samples:number;failures:number}>(),
 ]);
 const ready:Partial<Record<Service,boolean>>={
  telegram_bot:!telegramOmitted(env)&&Boolean(env.TELEGRAM_BOT_TOKEN),
  telegram_webhook:!telegramOmitted(env)&&Boolean(env.TELEGRAM_WEBHOOK_SECRET&&env.TELEGRAM_BOT_TOKEN),
  google_calendar:checkGoogleBindings(env).ok,
  account_deletion:checkAccountDeletionReadiness(env).enabled,
  email:Boolean(env.MAIL_API_KEY&&env.MAIL_FROM),
 };
 const scheduled=new Set<Service>(['worker','d1','telegram_bot','google_calendar','cron','account_deletion','feedback_retention']);
 return json({checkedAt:now,items:services.map(service=>{
  const row=last.results.find(item=>item.service===service);
  const stats=counts.results.find(item=>item.service===service);
  const observed=Math.max(row?.failure_at ?? 0,row?.success_at ?? 0);
  const recentFailure=(row?.failure_at ?? 0)>(row?.success_at ?? 0);
  const stale=scheduled.has(service)&&now-observed>30*60000;
  const status=ready[service]===false?'unknown':
   !observed?'unknown':stale?'degraded':recentFailure?(row?.success_at?'degraded':'unavailable'):'operational';
  return {service,status,configured:ready[service] ?? null,lastSuccess:row?.success_at ?? null,
   lastFailure:row?.failure_at ?? null,latency:row?.latency_ms ?? null,error:row?.error_code ?? null,
   failures:stats?.failures ?? null,
   rate:stats&&service!=='application_errors'?stats.failures/stats.samples:null};
 })});
}
