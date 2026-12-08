import { actorFor, authenticate, configured, denied, headers, json, problem, safePost, signOut, type AdminEnv } from './auth';
import { RequestTooLarge } from '../multiuser-auth';

export const isAdminPath = (path:string) => path==='/admin' || path.startsWith('/admin/') ||
 path==='/api/admin' || path.startsWith('/api/admin/');

export async function adminRequest(request:Request,env:AdminEnv) {
 if (!configured(env)) return problem('not_found',404);
 const url = new URL(request.url);
 const path = url.pathname;
 try {
  if (url.origin!==env.APP_ORIGIN) return problem('not_found',404);
  if (request.method==='POST' && !safePost(request,env)) return denied(request,env,null,'origin');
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
  return problem('not_found',404);
 } catch (error) {
  if (error instanceof RequestTooLarge) return problem('request_too_large',413);
  if (error instanceof RangeError) return problem('invalid_request',400);
  console.warn({component:'rooz-admin',event:'admin_request_failed'});
  return problem('admin_unavailable',503);
 }
}
