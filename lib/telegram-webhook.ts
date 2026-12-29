import {telegramOmitted,disabledTelegramResponse} from './staging-integration-mode';
import {readBody,reply,RequestTooLarge,type MultiEnv} from './multiuser-auth';
import {processTelegramIncoming,startTelegramCallbackAck,type TelegramIncomingUpdate} from './multiuser-telegram';

const secretMatches=(actual:string|null,expected:string)=>{
 if(!actual||!expected||actual.length!==expected.length)return false;
 let mismatch=0;
 for(let i=0;i<expected.length;i++)mismatch|=actual.charCodeAt(i)^expected.charCodeAt(i);
 return mismatch===0;
};

// Telegram retries a non-2xx response. Keep the request open until processing
// and the D1 completion marker finish, rather than acknowledging a waitUntil task.
export async function telegramWebhook(req:Request,env:MultiEnv):Promise<Response>{
 if(telegramOmitted(env))return disabledTelegramResponse();
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 if(env.APP_ENV!=='staging'||env.AUTH_MODE!=='multiuser'||!env.DB||!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_WEBHOOK_SECRET)return reply({error:'Unavailable'},503);
 if(new URL(req.url).origin!==env.APP_ORIGIN)return reply({error:'Forbidden'},403);
 if(!secretMatches(req.headers.get('X-Telegram-Bot-Api-Secret-Token'),env.TELEGRAM_WEBHOOK_SECRET))return reply({error:'Forbidden'},403);
 if(!(req.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))return reply({error:'Invalid content type'},415);
 if(Number(req.headers.get('Content-Length')||0)>1048576)return reply({error:'Request too large'},413);
 let update:unknown;
 try{update=await readBody(req,1048576)}catch(error){
  return error instanceof RequestTooLarge
   ?reply({error:'Request too large'},413):reply({error:'Invalid JSON'},400);
 }
 const parsed=update&&typeof update==='object'?update as {update_id?:unknown}:null;
 const updateId=parsed?.update_id;
 if(typeof updateId!=='number'||!Number.isSafeInteger(updateId)||updateId<0)return reply({error:'Invalid update'},400);
 const incoming=update as TelegramIncomingUpdate;
 const startedAt=Date.now(),id=updateId,owner=crypto.randomUUID(),db=env.DB;
 try{
  const mode=await db.prepare("SELECT count FROM mu_limits WHERE key='telegram-webhook-active'").first<{count:number}>();
  if(mode?.count!==1)return reply({error:'Webhook inactive'},503);
  const ack=startTelegramCallbackAck(env,incoming);
  // The final polling response can have been processed and persisted locally
  // before Telegram observes a subsequent offset. Those IDs may be delivered
  // again during cutover, so honor the durable polling checkpoint.
  const legacy=await db.prepare("SELECT count FROM mu_limits WHERE key='telegram-offset'").first<{count:number}>();
  if(legacy&&id<legacy.count){if(ack)await ack;return reply({ok:true,duplicate:true})}
  const now=Date.now();
  const claim=await db.prepare("INSERT INTO mu_telegram_updates(update_id,status,owner,lease_until,received_at) VALUES(?,'processing',?,?,?) ON CONFLICT(update_id) DO UPDATE SET status='processing',owner=excluded.owner,lease_until=excluded.lease_until,attempts=attempts+1 WHERE status='retry' OR (status='processing' AND lease_until<?) RETURNING update_id").bind(id,owner,now+120000,now,now).first<{update_id:number}>();
  if(!claim){
   const existing=await db.prepare('SELECT status FROM mu_telegram_updates WHERE update_id=?').bind(id).first<{status:string}>();
   if(ack)await ack;
   return existing?.status==='done'?reply({ok:true,duplicate:true}):reply({error:'Processing'},503);
  }
  try{
   await processTelegramIncoming(env,incoming,ack,'webhook');
   const done=await db.prepare("UPDATE mu_telegram_updates SET status='done',lease_until=0,completed_at=? WHERE update_id=? AND owner=? AND status='processing'").bind(Date.now(),id,owner).run();
   if(!done.meta.changes)throw Error('UPDATE_CLAIM_LOST');
   console.info('Telegram webhook timing',JSON.stringify({durationMs:Date.now()-startedAt,status:200}));
   return reply({ok:true});
  }catch(error){
   try{await db.prepare("UPDATE mu_telegram_updates SET status='retry',lease_until=0 WHERE update_id=? AND owner=? AND status='processing'").bind(id,owner).run()}catch{console.error('Telegram webhook claim recovery failed')}
   console.error('Telegram webhook processing failed',JSON.stringify({durationMs:Date.now()-startedAt,code:error instanceof Error&&/^TELEGRAM_API_\d{3}$/.test(error.message)?error.message:'PROCESSING_ERROR'}));
   return reply({error:'Retry later'},503);
  }
 }catch{
  console.error('Telegram webhook D1 unavailable');
  return reply({error:'Retry later'},503);
 }
}
