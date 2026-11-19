import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {createInterface} from 'node:readline/promises';
const origin='https://rooz-staging.wtframanwtf.workers.dev';
const cli=createInterface({input:process.stdin,output:process.stdout});
async function request(path,body,cookie=''){
 const response=await fetch(origin+path,{method:body?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie},...(body?{body:JSON.stringify(body)}:{})});
 const data=await response.json();return {response,data};
}
try{
 const health=await request('/health');assert.equal(health.data.version,'multiuser-beta');
 const accounts=[];
 for(let i=0;i<3;i++){
  const email=(await cli.question('Test email '+(i+1)+' (use a separate address you control): ')).trim();
  const password=randomBytes(24).toString('base64url');
  const registered=await request('/api/auth/register',{email,password,name:'آزمایش '+(i+1)});
  assert.equal(registered.response.status,200,'Registration failed: '+registered.data.error);
  await cli.question('Open the email verification link, click Continue, then press Enter here. ');
  const login=await request('/api/auth/login',{email,password});assert.equal(login.response.status,200,'Login failed; email may not be verified or already registered');
  accounts.push({cookie:login.response.headers.get('set-cookie').split(';')[0],email,password});
 }
 const [a,b,c]=accounts;
 const post=(account,body)=>request('/api/calendar',body,account.cookie);
 const read=account=>request('/api/calendar',null,account.cookie);
 const event={title:'آزمایش جداسازی',date:'2099-01-01',start:'09:00',end:'10:00',category:'personal',notes:'test',visibility:'busy',shared:false,repeat_rule:'none',reminder_minutes:0};
 const created=await post(a,{action:'save',event});assert.equal(created.response.status,200);
 const third=await read(c);assert.equal(third.data.events.length,0);
 const denied=await post(c,{action:'delete',id:created.data.id,revision:1});assert.equal(denied.response.status,404);
 const invitation=await post(a,{action:'invite'});
 const token=new URL(invitation.data.url).hash.slice(1);
 assert.equal((await post(b,{action:'accept',token})).response.status,200);
 assert.equal((await post(c,{action:'accept',token})).response.status,409);
 assert.equal((await read(b)).data.events[0].title,'زمان مشغول');
 assert.equal((await post(a,{action:'disconnect',confirm:true})).response.status,200);
 assert.equal((await read(a)).data.events.length,1);
 assert.equal((await read(b)).data.events.length,0);
 for(const account of accounts){
  assert.equal((await request('/api/auth/logout',{},account.cookie)).response.status,200);
  assert.equal((await read(account)).response.status,401);
 }
 console.log('PASS: remote three-account email verification, login/logout, Solo/Couple, privacy, IDOR, invite replay and disconnect retention.');
 console.log('Test accounts remain in staging. Use email password recovery for further testing. Real Telegram, reset email, UI and concurrency verification remain manual.');
}catch(error){console.error('FAIL:',error.message);process.exitCode=1}
finally{cli.close()}
