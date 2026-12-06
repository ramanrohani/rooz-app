import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {database} from './helpers/d1.mjs';

const {outputFiles}=await build({
 stdin:{contents:`export * from './lib/multiuser-auth';
 export * from './lib/multiuser-data';export * from './lib/multiuser-goals';
 export * from './lib/multiuser-cycle';export * from './lib/onboarding';
 export * from './lib/google-calendar';export * from './lib/telegram-webhook';`,resolveDir:process.cwd()},
 bundle:true,platform:'node',format:'esm',write:false,
});
const api=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const origin='https://staging.test';

test('anonymous API boundaries and malformed or oversized bodies do not reach private reads or writes',async ()=>{
 const {sql,db}=database();
 try{
  const env={DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:origin};
  for(const [path,handler] of [
   ['/api/calendar',api.dataRequest],['/api/goals',api.goalsRequest],['/api/cycle',api.cycleRequest],
   ['/api/onboarding',api.onboardingRequest],['/api/google-calendar/status',api.googleCalendarRequest],
  ]){
   const response=await handler(new Request(origin+path),env);
   assert.equal(response.status,401,path);
   assert.match(response.headers.get('cache-control'),/no-store/);
  }
  await assert.rejects(api.readBody(new Request(origin,{method:'POST',body:' '.repeat(20001)})),RangeError);
  await assert.rejects(api.readBody(new Request(origin,{method:'POST',body:'{'})),RangeError);
 }finally{sql.close()}
});

test('registration responses are uniform and expired recovery does not revoke a valid session',async t=>{
 const {sql,db}=database();
 t.after(()=>sql.close());
 const env={DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:origin,MAIL_API_KEY:'synthetic',MAIL_FROM:'test@example.test'};
 const change=(path,body,headers={})=>new Request(origin+'/api/auth/'+path,{method:'POST',headers:{Origin:origin,...headers},body:JSON.stringify(body)});
 const password='Synthetic test password';
 const session=api.randomToken(),expired=api.randomToken();
 sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run('a','known@example.test','A',await api.passwordHash(password));
 sql.prepare('INSERT INTO mu_sessions(hash,user_id,expires) VALUES(?,?,?)').run(await api.digest(session),'a',Date.now()+60000);
 sql.prepare('INSERT INTO mu_tokens(hash,user_id,kind,expires) VALUES(?,?,?,?)').run(await api.digest(expired),'a','reset',Date.now()-1);
 const cookie=api.sessionCookie+'='+session;
 const send=t.mock.method(globalThis,'fetch',async()=>Response.json({ok:true}));
 const known=await api.authRequest(change('signup-start',{email:'known@example.test'}),env);
 const fresh=await api.authRequest(change('signup-start',{email:'new@example.test'}),env);
 assert.equal(known.status,fresh.status);
 assert.deepEqual(await known.json(),await fresh.json());
 assert.equal(send.mock.callCount(),1);
 for(const email of ['known@example.test','new@example.test']){
  assert.equal((await api.authRequest(change('signup-resend',{email}),env)).status,429);
 }
 assert.equal((await api.authRequest(change('reset',{token:expired,password:'New synthetic password'}),env)).status,400);
 assert.equal((await api.currentUser(cookie,env)).id,'a');
 assert.equal((await api.authRequest(change('logout',{}, {Origin:'https://other.test',Cookie:cookie}),env)).status,403);
 assert.equal((await api.currentUser(cookie,env)).id,'a');
 const revoked=await api.authRequest(change('logout',{}, {Cookie:cookie}),env);
 assert.match(revoked.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Lax; Max-Age=0/);
 assert.equal(await api.currentUser(cookie,env),null);
});
