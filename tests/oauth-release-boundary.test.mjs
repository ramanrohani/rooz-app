import assert from 'node:assert/strict';
import {test} from 'node:test';
import {database} from './helpers/d1.mjs';
import {importTestBundle} from './helpers/coverage.mjs';

const {worker}=await importTestBundle("export {default as worker} from './worker/index'",{
 define:{'import.meta.env.DEV':'false'},
 plugins:[{name:'unreached-framework',setup(build){
  build.onResolve({filter:/^vinext\/server\/fetch-handler$/},()=>({path:'framework',namespace:'oauth-probe'}));
  build.onLoad({filter:/^framework$/,namespace:'oauth-probe'},()=>({contents:'export default {fetch(){throw Error("unexpected framework call")}}'}));
 }}],
});
const origin='https://calendar-fixture.example.test', ctx={waitUntil(){throw Error('unexpected scheduled work')}};

test('this Staging-only candidate refuses Production multiuser routes before OAuth, the framework or any provider access',async t=>{
 let requests=0;
 t.mock.method(globalThis,'fetch',async()=>{requests++;throw Error('unexpected network')});
 for(const path of ['/health','/api/google-calendar/connect','/api/google-calendar/callback?code=synthetic&state=synthetic','/privacy']){
  const res=await worker.fetch(new Request(origin+path),{AUTH_MODE:'multiuser',APP_ENV:'production',APP_ORIGIN:origin},ctx);
  assert.equal(res.status,503,path);assert.equal((await res.json()).error,'Staging configuration required');
 }
 assert.equal(requests,0);
});

test('Staging Google health reflects binding/schema shape, even for an unregistered synthetic client; no provider call',async t=>{
 const {db,sql}=database();t.after(()=>sql.close());
 let requests=0;t.mock.method(globalThis,'fetch',async()=>{requests++;throw Error('unexpected network')});
 const env={AUTH_MODE:'multiuser',APP_ENV:'staging',APP_ORIGIN:origin,DB:db,
  GOOGLE_CLIENT_ID:'synthetic-unregistered',GOOGLE_CLIENT_SECRET:['fixture','not','a','credential'].join('-'),
  GOOGLE_REDIRECT_URI:origin+'/api/google-calendar/callback',
  GOOGLE_TOKEN_ENCRYPTION_KEY:Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url')};
 const read=async input=>{const r=await worker.fetch(new Request(origin+'/health'),input,ctx);return [r.status,await r.json()]};
 const [status,healthy]=await read(env);assert.equal(status,200);assert.equal(healthy.googleCalendar,true);
 const [badStatus,bad]=await read({...env,GOOGLE_REDIRECT_URI:origin+'/wrong'});assert.equal(badStatus,503);assert.equal(bad.googleCalendar,false);
 assert.equal(requests,0);
});
