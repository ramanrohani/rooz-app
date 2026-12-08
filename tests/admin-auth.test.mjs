import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { database } from './helpers/d1.mjs';

const compiled=await build({
 stdin:{contents:`export * from './lib/admin/routes'; export * from './lib/admin/totp'; export {passwordHash} from './lib/multiuser-auth';`,resolveDir:process.cwd()},
 bundle:true,write:false,platform:'node',format:'esm',
});
const {adminRequest,totp,sealTotp,passwordHash}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const origin='https://admin.example.test';
const key='ab'.repeat(32);
const secret=Uint8Array.from(Buffer.from('12345678901234567890'));
const password='registry-stable-test-password';
const hash=await passwordHash(password);

async function setup(){
 const {sql,db}=database();
 const env={DB:db,AUTH_MODE:'multiuser',APP_ENV:'staging',APP_ORIGIN:origin,ADMIN_TOTP_KEY:key};
 const id='test-admin';
 sql.prepare('INSERT INTO ops_admins(id,handle,role,password_hash,totp_envelope,created_at) VALUES(?,?,?,?,?,?)')
  .run(id,'operator','super',hash,await sealTotp(secret,key,id),Date.now());
 function call(path, options={}){
  const {payload,headers={},...init}=options;
  return adminRequest(new Request(origin+path,{
   ...init,
   ...(payload&&{method:'POST',body:JSON.stringify(payload)}),
   headers:{Origin:origin,'Content-Type':'application/json',...headers},
  }),env);
 }
 const code=await totp(secret,Math.floor(Date.now()/30000));
 return {env,sql,call,credentials:{handle:'operator',password,otp:code}};
}

test('RFC 6238 SHA-1 vectors',async()=>{
 assert.equal(await totp(secret,1,8),'94287082');
 assert.equal(await totp(secret,37037036,8),'07081804');
});

test('ordinary sessions, client roles and cross-origin requests do not grant admin access',async()=>{
 const {call,credentials,env}=await setup();
 const headers={Cookie:'__Host-rooz_staging='+'a'.repeat(64),'X-Admin-Role':'super'};
 assert.equal((await call('/admin',{headers})).status,401);
 for (const route of ['/api/admin/session','/api/admin/feedback','/api/admin/users','/api/admin/unknown']) {
  assert.equal((await call(route,{headers})).status,401);
 }
 assert.equal((await call('/api/admin/sign-in',{payload:credentials,headers:{Origin:'https://attacker.example'}})).status,401);
 env.APP_ENV='production';
 assert.equal((await call('/admin')).status,404);
});

test('MFA sign-in is atomic, replay protected, audited and individually revocable',async()=>{
 const {call,credentials,sql}=await setup();
 assert.equal((await call('/api/admin/sign-in',{payload:{...credentials,otp:'abc'}})).status,400);
 const results=await Promise.all([1,2].map(()=>call('/api/admin/sign-in',{payload:credentials})));
 assert.deepEqual(results.map(result=>result.status).sort(),[200,401]);
 const session=results.find(result=>result.ok).headers.get('Set-Cookie');
 assert.match(session,/HttpOnly; SameSite=Strict/);
 const headers={Cookie:session.split(';')[0]};
 assert.equal((await call('/api/admin/session',{headers})).status,200);
 assert.throws(()=>sql.exec('UPDATE ops_audit SET outcome=\'ok\''),/append-only/);
 assert.throws(()=>sql.exec('DELETE FROM ops_audit'),/audit retention/);
 assert.equal((await call('/api/admin/sign-out',{payload:{},headers})).status,200);
 assert.equal((await call('/api/admin/session',{headers})).status,401);
 assert.equal(sql.prepare("SELECT count(*) n FROM ops_audit WHERE action='sign_in' AND outcome='ok'").get().n,1);
});
