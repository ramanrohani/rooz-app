import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './helpers/d1.mjs';
import {importTestBundle} from './helpers/coverage.mjs';
const {deviceRequest,runWebPush,pushEndpoint,digest,defaultPreferences,publishCampaignBatch}=await importTestBundle("export * from './lib/web-push'; export {digest} from './lib/multiuser-auth'; export {defaultPreferences} from './lib/notifications'; export {publishCampaignBatch} from './lib/campaign-delivery'");
test('VAPID wake-ups use a valid audience signature and the current account and session',async t=>{
 const {db,sql}=database();t.after(()=>sql.close());
 const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const env={DB:db,APP_ORIGIN:'https://synthetic.invalid',NOTIFICATIONS_ENABLED:'true',WEB_PUSH_ENABLED:'true',
  VAPID_PRIVATE_KEY:(await crypto.subtle.exportKey('jwk',keys.privateKey)).d,VAPID_PUBLIC_KEY:Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey)).toString('base64url'),
  VAPID_SUBJECT:'mailto:ops@synthetic.invalid',PUSH_ENCRYPTION_KEY:'34'.repeat(32)};
 const now=Date.now(),token='a'.repeat(64),endpoint='https://fcm.googleapis.com/fcm/send/synthetic';
 sql.exec("INSERT INTO mu_users(id,email,name,password,verified) VALUES('u','u@synthetic.invalid','u','dummy',1)");
 sql.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').run(await digest(token),'u',now+360000);
 sql.prepare('INSERT INTO mu_notice_preferences(user_id,settings) VALUES(?,?)').run('u',JSON.stringify({...defaultPreferences,push:true}));
 const req=body=>new Request(env.APP_ORIGIN+'/api/notifications/devices',{method:'POST',headers:{Origin:env.APP_ORIGIN,Cookie:'__Host-rooz_staging='+token,'X-Rooz-Account':'u'},body:JSON.stringify(body)});
 assert.equal(pushEndpoint('https://fcm.googleapis.com.synthetic.invalid/path'),null);
 assert.equal((await deviceRequest(req({action:'register',endpoint}),env)).status,200);
 assert.match(sql.prepare('SELECT endpoint_enc FROM mu_push_devices').get().endpoint_enc,/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
 let status=201,calls=0;
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  calls++;assert.equal(url,endpoint);assert.equal(init.redirect,'manual');
  const [header,payload,sig]=init.headers.Authorization.slice(8).split(',')[0].split('.');
  assert.equal(JSON.parse(Buffer.from(payload,'base64url')).aud,new URL(endpoint).origin);
  assert.ok(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},keys.publicKey,Buffer.from(sig,'base64url'),Buffer.from(header+'.'+payload)));
  return new Response(null,{status});
 });
 const insert=id=>sql.prepare("INSERT INTO mu_notices(id,user_id,category,created,expires) VALUES(?,'u','test',?,?)").run(id,now,now+86400000);
 insert('one');await runWebPush(env,now);await runWebPush(env,now);
 assert.equal(calls,1);assert.equal(sql.prepare('SELECT status FROM mu_push_jobs').get().status,'accepted');
 assert.deepEqual(await (await deviceRequest(req({action:'wake',endpoint}),env)).json(),{show:true});
 const wake=async()=>await (await deviceRequest(req({action:'wake',endpoint}),env)).json();
 sql.prepare("INSERT INTO ops_campaigns(id,name,content,state,created,updated,publish_at,expires) VALUES('c','Wake regression','{}','published',?,?,?,?)").run(now,now,now,now+3600000);
 sql.exec("UPDATE mu_notices SET campaign='c' WHERE id='one'; INSERT INTO ops_campaign_recipients(campaign,user_id,telegram_status) VALUES('c','u','failed')");
 await publishCampaignBatch({...env,APP_ENV:'staging',CAMPAIGNS_ENABLED:'true'},now);
 assert.equal(sql.prepare("SELECT state FROM ops_campaigns WHERE id='c'").get().state,'failed');
 assert.deepEqual(await wake(),{show:true});
 for(const state of ['cancelled','expired']){
  sql.prepare("UPDATE ops_campaigns SET state=? WHERE id='c'").run(state);
  assert.deepEqual(await wake(),{show:false});
 }
 sql.prepare("UPDATE ops_campaigns SET state='failed',expires=? WHERE id='c'").run(now-1);
 assert.deepEqual(await wake(),{show:false});
 sql.prepare("UPDATE ops_campaigns SET expires=? WHERE id='c'").run(now+3600000);
 sql.prepare("UPDATE mu_notices SET expires=? WHERE id='one'").run(now-1);
 assert.deepEqual(await wake(),{show:false});
 status=503;insert('two');await runWebPush(env,now);await runWebPush(env,now);
 assert.equal(calls,2);assert.equal(sql.prepare("SELECT status FROM mu_push_jobs WHERE notice='two'").get().status,'ambiguous');
 status=410;insert('three');await runWebPush(env,now);
 assert.equal(sql.prepare('SELECT count(*) n FROM mu_push_devices').get().n,0);
 await deviceRequest(req({action:'register',endpoint}),env);
 sql.exec('DELETE FROM mu_sessions');assert.equal(sql.prepare('SELECT count(*) n FROM mu_push_devices').get().n,0);
});
