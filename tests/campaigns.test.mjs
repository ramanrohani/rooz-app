import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './helpers/d1.mjs';
import {importTestBundle} from './helpers/coverage.mjs';
const {campaignContent,publishCampaignBatch,campaignRequest,suggestionsRequest,dataRequest,digest,sendCampaignTelegram,defaultPreferences}=await importTestBundle(`
 export {campaignContent} from './lib/campaigns';export {publishCampaignBatch} from './lib/campaign-delivery';
 export {campaignRequest} from './lib/admin/campaigns';export {suggestionsRequest} from './lib/suggestions';
 export {sendCampaignTelegram} from './lib/campaign-telegram';export {defaultPreferences} from './lib/notifications';
 export {dataRequest} from './lib/multiuser-data';export {digest} from './lib/multiuser-auth';
`);
test('campaign drafts require review, batch eligibility and explicit idempotent event acceptance',async t=>{
 const {db,sql}=database();t.after(()=>sql.close());
 const now=Date.now(),origin='https://synthetic.invalid',token='3'.repeat(64),actor={id:'ops',role:'super',hash:'admin-fixture',authenticated_at:now};
 const env={APP_ENV:'staging',NOTIFICATIONS_ENABLED:'true',CAMPAIGNS_ENABLED:'true',APP_ORIGIN:origin,DB:db};
 const insert=sql.prepare("INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,'fixture',1)");
 for(let i=0;i<45;i++){const id='u'+String(i).padStart(2,'0');insert.run(id,id+'@synthetic.invalid',id)}
 sql.exec("INSERT INTO mu_spaces(id,kind) VALUES('solo','solo');INSERT INTO mu_members VALUES('u00','solo','solo');UPDATE ops_user_state SET suspended=1 WHERE user_id='u01'");
 sql.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').run(await digest(token),'u00',now+3600000);
 sql.prepare("INSERT INTO ops_admins(id,handle,role,password_hash,totp_envelope,created_at) VALUES('ops','fixture','super','fixture','fixture',?)").run(now);
 sql.prepare('INSERT INTO ops_sessions VALUES(?,?,?,?,?)').run(actor.hash,actor.id,now,now+3600000,now+3600000);
 const admin=(body,who=actor)=>campaignRequest(new Request(origin+'/api/admin/campaigns',{method:'POST',body:JSON.stringify(body)}),env,who);
 const request=(path,body,user='u00')=>new Request(origin+'/api/'+path,{method:body?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json',Cookie:'__Host-rooz_staging='+token,'X-Rooz-Account':user},body:body&&JSON.stringify(body)});
 sql.prepare("INSERT INTO mu_notice_preferences(user_id,settings) VALUES('u00',?)").run(JSON.stringify({inApp:false,push:false,telegram:false,categories:['suggestions']}));
 const content={type:'suggestion',fa:{title:'پیشنهاد',message:'پیام'},en:{title:'Occasion',message:'A synthetic message'},audience:'all',users:[],channels:['inApp'],action:'',timezone:'UTC',
  event:{date:'2027-03-21',start:'09:00',end:'10:00',allDay:false,color:'#baa6da',reminder:15,location:''}};
 assert.equal(campaignContent({...content,action:'javascript:alert(1)'}),null);
 assert.equal((await admin({action:'preview',content},{...actor,role:'read'})).status,403);
 const saved=await admin({action:'save',name:'Synthetic',content,publishAt:now,expires:now+3600000});
 assert.equal(saved.status,200);const {id}=await saved.json();
 assert.equal((await (await admin({action:'preview',content})).json()).estimate,44);
 assert.equal((await admin({action:'image',id,revision:1,image:Buffer.from('<svg></svg>').toString('base64')})).status,400);
 const cover=readFileSync('public/icons/icon-192.png').toString('base64');
 const imageAudits=()=>sql.prepare("SELECT count(*) n FROM ops_audit WHERE action='campaign_image' AND target_id=? AND outcome='ok'").get(id).n;
 const coverCount=()=>sql.prepare('SELECT count(*) n FROM ops_campaign_images WHERE campaign=?').get(id).n;
 const revision=()=>sql.prepare('SELECT revision FROM ops_campaigns WHERE id=?').get(id).revision;
 const batch=db.batch.bind(db);
 const race=async body=>{
  db.batch=async statements=>{sql.prepare('UPDATE ops_campaigns SET revision=revision+1 WHERE id=?').run(id);return batch(statements)};
  try{return await admin(body)}finally{db.batch=batch}
 };
 const staleUpload=await race({action:'image',id,revision:1,image:cover});
 assert.equal(staleUpload.status,409);
 assert.equal((await staleUpload.json()).code,'campaign_conflict');
 assert.equal(coverCount(),0);assert.equal(imageAudits(),0);assert.equal(revision(),2);
 assert.equal((await admin({action:'image',id,revision:2,image:null})).status,200);
 assert.equal(revision(),2);assert.equal(imageAudits(),0);
 const staleRemove=await race({action:'image',id,revision:2,image:null});
 assert.equal(staleRemove.status,409);assert.equal((await staleRemove.json()).code,'campaign_conflict');
 assert.equal(coverCount(),0);assert.equal(imageAudits(),0);assert.equal(revision(),3);
 const upload=await admin({action:'image',id,revision:3,image:cover});
 assert.equal(upload.status,200);assert.equal(coverCount(),1);assert.equal(imageAudits(),1);assert.equal(revision(),4);
 assert.equal((await admin({action:'publish',id,revision:4,estimate:44})).status,403);
 assert.equal((await admin({action:'publish',id,revision:4,estimate:44,confirm:true})).status,200);
 assert.equal((await admin({action:'publish',id,revision:4,estimate:44,confirm:true})).status,409);
 await publishCampaignBatch(env,now);assert.equal(sql.prepare('SELECT count(*) n FROM ops_campaign_recipients').get().n,39);
 await publishCampaignBatch(env,now);await publishCampaignBatch(env,now);
 assert.equal(sql.prepare('SELECT count(*) n FROM ops_campaign_recipients').get().n,44);
 assert.equal(sql.prepare('SELECT count(*) n FROM mu_records').get().n,0);
 const cards=await (await suggestionsRequest(request('suggestions'),env)).json();
 const image=await suggestionsRequest(request('suggestions?image='+id),env);
 assert.equal(image.headers.get('Content-Type'),'image/png');
 assert.equal(image.headers.get('Cache-Control'),'private, no-store');
 assert.equal(cards.campaigns[0].event.date,'2027-03-21');assert.equal(cards.campaigns[0].users,undefined);
 assert.equal((await suggestionsRequest(request('suggestions',{id,action:'view'},'u02'),env)).status,409);
 assert.equal((await suggestionsRequest(request('suggestions',{id,action:'view'}),env)).status,200);
 assert.equal(sql.prepare("SELECT COUNT(viewed) AS n FROM ops_campaign_recipients").get().n,1);
 const body={action:'save',suggestion:id,suggestionAccount:'u00',event:{title:'Customized',date:'2027-03-21',start:'09:00',end:'10:30',category:'personal',notes:'',visibility:'details',shared:false}};
 const first=await (await dataRequest(request('calendar',body),env)).json();
 const again=await (await dataRequest(request('calendar',body),env)).json();
 assert.equal(first.id,again.id);assert.equal(sql.prepare('SELECT count(*) n FROM mu_records').get().n,1);
 assert.equal((await admin({action:'cancel',id,confirm:true})).status,200);
 assert.equal(sql.prepare('SELECT count(*) n FROM mu_records').get().n,1);
});

test('campaign wall times reject DST gaps and folds and retain Tehran date semantics',async()=>{
 const {localInstant}=await importTestBundle("export * from './lib/campaign-time'");
 assert.equal(localInstant('2026-03-08','02:30','America/New_York'),NaN);
 assert.equal(localInstant('2026-11-01','01:30','America/New_York'),NaN);
 assert.equal(localInstant('2026-03-21','00:00','Asia/Tehran'),Date.parse('2026-03-20T20:30Z'));
});

test('campaign Telegram sends only opted-in linked recipients and suppresses duplicate provider requests',async t=>{
 const {db,sql}=database();t.after(()=>sql.close());
 const now=Date.now();
 const env={APP_ENV:'staging',NOTIFICATIONS_ENABLED:'true',CAMPAIGNS_ENABLED:'true',CAMPAIGN_TELEGRAM_ENABLED:'true',
  APP_ORIGIN:'https://synthetic.invalid',DB:db,TELEGRAM_BOT_TOKEN:'synthetic-fixture'};
 const content={type:'general',fa:{title:'Title',message:'Message'},en:{title:'Title',message:'Message'},audience:'all',users:[],channels:['telegram'],action:'',timezone:'UTC'};
 sql.exec("INSERT INTO mu_users(id,email,name,password,verified) VALUES('u','u@synthetic.invalid','u','dummy',1),('v','v@synthetic.invalid','v','dummy',1);INSERT INTO mu_telegram(user_id,chat_id) VALUES('u','123'),('v','456')");
 sql.prepare('INSERT INTO mu_notice_preferences(user_id,settings) VALUES(?,?)').run('u',JSON.stringify(defaultPreferences));
 sql.prepare("INSERT INTO ops_campaigns(id,name,content,state,created,updated,publish_at,expires) VALUES('c','Campaign',?,'scheduled',?,?,?,?)")
  .run(JSON.stringify(content),now,now,now,now+60000);
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.match(String(url),/^https:\/\/api\.telegram\.org\//);
  assert.equal(JSON.parse(init.body).chat_id,'123');
  return Response.json({ok:true,result:{message_id:1}});
 });
 await publishCampaignBatch(env,now);
 await sendCampaignTelegram(env,now);
 await sendCampaignTelegram(env,now);
 assert.equal(fetch.mock.callCount(),1);
 assert.deepEqual(sql.prepare('SELECT user_id,telegram_status FROM ops_campaign_recipients').all().map(row=>[row.user_id,row.telegram_status]),[['u','accepted']]);
 sql.exec("UPDATE ops_campaign_recipients SET telegram_status='ambiguous' WHERE campaign='c'");
 await publishCampaignBatch(env,now);
 assert.equal(sql.prepare("SELECT state FROM ops_campaigns WHERE id='c'").get().state,'failed');

});
