import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './helpers/d1.mjs';
import {importTestBundle} from './helpers/coverage.mjs';
const {campaignContent,publishCampaignBatch,campaignRequest,suggestionsRequest,dataRequest,digest}=await importTestBundle(`
 export {campaignContent} from './lib/campaigns';export {publishCampaignBatch} from './lib/campaign-delivery';
 export {campaignRequest} from './lib/admin/campaigns';export {suggestionsRequest} from './lib/suggestions';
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
 const content={type:'suggestion',fa:{title:'پیشنهاد',message:'پیام'},en:{title:'Occasion',message:'A synthetic message'},audience:'all',users:[],channels:['inApp'],action:'',timezone:'UTC',
  event:{date:'2027-03-21',start:'09:00',end:'10:00',allDay:false,color:'#baa6da',reminder:15,location:''}};
 assert.equal(campaignContent({...content,action:'javascript:alert(1)'}),null);
 assert.equal((await admin({action:'preview',content},{...actor,role:'read'})).status,403);
 const saved=await admin({action:'save',name:'Synthetic',content,publishAt:now,expires:now+3600000});
 assert.equal(saved.status,200);const {id}=await saved.json();
 assert.equal((await (await admin({action:'preview',content})).json()).estimate,44);
 assert.equal((await admin({action:'publish',id,revision:1,estimate:44})).status,403);
 assert.equal((await admin({action:'publish',id,revision:1,estimate:44,confirm:true})).status,200);
 assert.equal((await admin({action:'publish',id,revision:1,estimate:44,confirm:true})).status,409);
 await publishCampaignBatch(env,now);assert.equal(sql.prepare('SELECT count(*) n FROM ops_campaign_recipients').get().n,39);
 await publishCampaignBatch(env,now);await publishCampaignBatch(env,now);
 assert.equal(sql.prepare('SELECT count(*) n FROM ops_campaign_recipients').get().n,44);
 assert.equal(sql.prepare('SELECT count(*) n FROM mu_records').get().n,0);
 const cards=await (await suggestionsRequest(request('suggestions'),env)).json();
 assert.equal(cards.campaigns[0].event.date,'2027-03-21');assert.equal(cards.campaigns[0].users,undefined);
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
