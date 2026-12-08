import { actorFor, authenticate, can, configured, denied, headers, json, problem, safePost, signOut, type AdminEnv } from './auth';
import { RequestTooLarge } from '../multiuser-auth';

import { auditList, listAdministrators, updateAdministrator } from './administrators';
import { changeFlag, listFlags } from './flags';
import { adminHealth } from './health';
import { feedbackAttachment, feedbackDetail, listFeedback, reportIdPattern, updateFeedback } from './feedback';
import { handleAdminGitHub } from '../feedback';
import { dashboard } from './dashboard';
import { changeUser, listUsers } from './users';

export const isAdminPath = (path:string) => path==='/admin' || path.startsWith('/admin/') ||
 path==='/api/admin' || path.startsWith('/api/admin/');

export async function adminRequest(request:Request,env:AdminEnv) {
 if (!configured(env)) return problem('not_found',404);
 const url = new URL(request.url);
 const path = url.pathname;
 try {
  if (url.origin!==env.APP_ORIGIN) return problem('not_found',404);
  if (request.method==='POST' && !safePost(request,env)) return await denied(request,env,null,'origin');
  if (path==='/api/admin/sign-in' && request.method==='POST') return await authenticate(request,env,null);
  const actor = await actorFor(request,env.DB);
  if (path==='/admin' || path==='/admin/') {
   if (request.method!=='GET') return problem('method_not_allowed',405);
   const en = url.searchParams.get('lang')==='en';
   const title = en?'Roozama administration':'مدیریت روزاما';
   return new Response(`<!doctype html><html lang="${en?'en':'fa'}" dir="${en?'ltr':'rtl'}">
    <head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
    <body><main><h1>${title}</h1><p>${actor?title:en?'Administrator sign-in required':'ورود مدیر لازم است'}</p></main></body></html>`,
    {status:actor?200:401,headers:headers('text/html; charset=utf-8')});
  }
  if (!actor) return denied(request,env,null,'admin_api');
  if (path==='/api/admin/session' && request.method==='GET') return json({handle:actor.handle,role:actor.role});
  if (path==='/api/admin/reauthenticate' && request.method==='POST') return await authenticate(request,env,actor);
  if (path==='/api/admin/sign-out' && request.method==='POST') return await signOut(env.DB,actor);
  if (path==='/api/admin/dashboard' && request.method==='GET') {
   return can(actor.role,'dashboard')?await dashboard(env.DB,url):await denied(request,env,actor,'dashboard');
  }
  if (path==='/api/admin/users' && request.method==='GET') {
   return can(actor.role,'users')?await listUsers(env.DB,actor,url):await denied(request,env,actor,'users');
  }
  if (path==='/api/admin/health' && request.method==='GET') {
   return can(actor.role,'health')?await adminHealth(env):await denied(request,env,actor,'health');
  }
  if (path==='/api/admin/feedback' || path.startsWith('/api/admin/feedback/')) {
   if (!can(actor.role,'feedback')) return await denied(request,env,actor,'feedback');
   const [, , , , id, action, attachment, extra]=path.split('/');
   if (!id && request.method==='GET') return await listFeedback(env.DB,url);
   if (!reportIdPattern.test(id) || extra) return problem('not_found',404);
   if (request.method==='GET' && !action) return await feedbackDetail(env.DB,actor,id);
   if (request.method==='GET' && action==='attachments' && reportIdPattern.test(attachment)) {
    return await feedbackAttachment(env.DB,actor,id,attachment);
   }
   if (request.method==='POST' && !attachment && action==='update') return await updateFeedback(request,env.DB,actor,id);
   if (request.method==='POST' && !attachment && (action==='github-preview'||action==='github-issue')) {
    if (!can(actor.role,'roles')) return await denied(request,env,actor,'feedback_export');
    const response=await handleAdminGitHub(request,url,id,action==='github-preview'?'preview':'create',env,actor);
    return new Response(response.body,{status:response.status,headers:headers('application/json; charset=utf-8')});
   }
   return problem('not_found',404);
  }
  if (path==='/api/admin/flags') {
   if (!can(actor.role,'flags')) return await denied(request,env,actor,'flags');
   if (request.method==='GET') return await listFlags(env.DB);
   if (request.method==='POST') return await changeFlag(request,env.DB,actor);
  }
  if (path==='/api/admin/audit' && request.method==='GET') {
   return can(actor.role,'audit')?await auditList(env.DB,url):await denied(request,env,actor,'audit');
  }
  if (path==='/api/admin/administrators' && request.method==='GET') {
   return can(actor.role,'roles')?await listAdministrators(env.DB):await denied(request,env,actor,'roles');
  }
  const adminAction=/^\/api\/admin\/administrators\/([a-f0-9-]{36})\/(update|revoke)$/.exec(path);
  if (adminAction && request.method==='POST' && reportIdPattern.test(adminAction[1])) {
   return can(actor.role,'roles')?await updateAdministrator(request,env.DB,actor,adminAction[1],adminAction[2])
    :await denied(request,env,actor,'roles');
  }
  const userAction=/^\/api\/admin\/users\/([a-zA-Z0-9_-]{1,80})\/(suspend_user|restore_user|revoke_user_sessions)$/.exec(path);
  if (userAction && request.method==='POST') {
   return can(actor.role,'user_write')?await changeUser(request,env.DB,actor,userAction[1],userAction[2])
    :await denied(request,env,actor,'user_write');
  }
  return problem('not_found',404);
 } catch (error) {
  if (error instanceof RequestTooLarge) return problem('request_too_large',413);
  if (error instanceof RangeError) return problem('invalid_request',400);
  console.warn({component:'rooz-admin',event:'admin_request_failed'});
  return problem('admin_unavailable',503);
 }
}
