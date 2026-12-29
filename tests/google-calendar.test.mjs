import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {importTestBundle} from './helpers/coverage.mjs';
import {database} from './helpers/d1.mjs';

const api=await importTestBundle(`export * from './lib/google-calendar';
 export * from './lib/google-calendar-crypto'; export * from './lib/google-calendar-events';
 export * from './lib/multiuser-auth'; export * from './lib/multiuser-data';`);
const key = api.toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
const origin = 'https://staging.test';
const path = '/api/google-calendar/';
const calendar = 'synthetic@example.test';
const today = api.instantToTehran(Date.now()).date;
const remoteEvent = {id:'remote',etag:'"one"',summary:'Private external event',description:'Private external notes',
 start:{dateTime:today+'T10:00:00+03:30'},end:{dateTime:today+'T11:00:00+03:30'}};

test('token envelopes bind user and purpose and authenticate encrypted bytes', async ()=>{
 const seal = ()=>api.encryptSecret('synthetic-token',key,'a','refresh_token');
 const cipher=await seal();
 assert.notEqual(cipher,await seal());
 assert.equal(await api.decryptSecret(cipher,key,'a','refresh_token'),'synthetic-token');
 await assert.rejects(api.decryptSecret(cipher,key,'b','refresh_token'));
 await assert.rejects(api.decryptSecret(cipher,key,'a','access_token'));
 const parts=cipher.split('.');
 parts[2]=(parts[2][0]==='A'?'B':'A')+parts[2].slice(1);
 await assert.rejects(api.decryptSecret(parts.join('.'),key,'a','refresh_token'));
 assert.equal(api.hasValidEncryptionKey(api.toBase64Url(new Uint8Array(32))),false);
 assert.equal(api.hasValidEncryptionKey('invalid'),false);
 for(const len of [0,1,2,3,31,32,33,4096]){
  const raw=crypto.getRandomValues(new Uint8Array(len));
  const encoded=api.toBase64Url(raw);
  assert.equal(encoded.includes('='),false);
  assert.deepEqual(api.fromBase64Url(encoded),raw);
 }
 const hexKey=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
 assert.equal(api.hasValidEncryptionKey(hexKey),true);
 const hexSealed=await api.encryptSecret('hex-key-token',hexKey,'a','access_token');
 assert.equal(await api.decryptSecret(hexSealed,hexKey,'a','access_token'),'hex-key-token');
 assert.equal(api.hasValidEncryptionKey('='.repeat(50000)),false);
 await assert.rejects(api.decryptSecret('v1.'+'='.repeat(50000)+'.'+'='.repeat(50000),key,'a','refresh_token'));
});

test('Google event dates round trip all-day and midnight boundaries; DST and recurrence are normalized', ()=>{
 const allDay=api.normalizeGoogleEventToRooz({start:{date:'2026-11-03'},end:{date:'2026-11-06'}});
 assert.equal(allDay.end_date,'2026-11-05');
 assert.deepEqual(api.roozEventToGooglePayload(allDay,'local').end,{date:'2026-11-06'});
 const dst=api.parseGoogleInstantMs({dateTime:'2026-07-10T09:00:00',timeZone:'America/New_York'});
 assert.deepEqual(api.instantToTehran(dst),{date:'2026-07-10',time:'16:30'});
 const midnight=api.normalizeGoogleEventToRooz({start:{dateTime:'2026-07-10T22:00:00+03:30'},end:{dateTime:'2026-07-11T00:00:00+03:30'}});
 assert.equal(midnight.ends_at_midnight,true);
 assert.equal(Date.parse(api.roozEventToGooglePayload(midnight,'local').end.dateTime),Date.parse('2026-07-11T00:00:00+03:30'));
 const recurring=api.normalizeGoogleEventToRooz({...remoteEvent,recurrence:['RRULE:FREQ=WEEKLY;COUNT=3;BYDAY=MO,WE','EXDATE;VALUE=DATE:20261104']});
 assert.ok(recurring.rrule_raw.some(rule=>rule.includes('COUNT=3')));
 assert.deepEqual(recurring.excluded_occurrence_dates,['2026-11-04']);
});

test('staged OAuth and sync lifecycle with synthetic users and mocked Google', async t=>{
 const {sql,db}=database();
 t.after(()=>sql.close());
 const cookies={};
 for(const [label,id,token] of [['first','a','a'],['second','a','b'],['partner','b','c']]){
  if(label!=='second'){
   sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run(id,id+'@test.example',id,'unused');
   sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(id);
   sql.prepare("INSERT INTO mu_members VALUES(?,?,'solo')").run(id,id);
  }
  sql.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').run(await api.digest(token.repeat(64)),id,Date.now()+120000);
  cookies[label]=api.sessionCookie+'='+token.repeat(64);
 }
 const env={DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:origin,
  GOOGLE_CLIENT_ID:'test-client',GOOGLE_CLIENT_SECRET:'test-client-secret',GOOGLE_REDIRECT_URI:origin+path+'callback',GOOGLE_TOKEN_ENCRYPTION_KEY:key};
 let verifier, phase='initial', eventReads=0, remoteWrites=[], refreshCalls=0, refreshFailure=false, omitRefresh=false, badScopes=false, revokeFailure=false;
 let exchangeError='', calendarError=false, hidePrimary=false;
 const json=(value,status=200)=>Response.json(value,{status});
 const fixtureCalendars=[{id:calendar,summary:'Work',primary:true,accessRole:'owner'},{id:'reader',summary:'Reader',accessRole:'reader'}];
 t.mock.method(globalThis,'fetch',async (input,init={})=>{
  const url=new URL(input);
  assert.equal(init.redirect,'manual','Google API requests must reject redirects under the pinned Workers compatibility date');
  if(url.hostname==='oauth2.googleapis.com'&&url.pathname==='/token'){
   const form=new URLSearchParams(init.body);
   if(form.get('grant_type')==='refresh_token'){
    refreshCalls++;
    assert.equal(form.get('refresh_token'),'synthetic-refresh');
    return refreshFailure?json({error:'invalid_grant'},400):json({access_token:'renewed-token',expires_in:3600});
   }
   assert.equal(form.get('redirect_uri'),env.GOOGLE_REDIRECT_URI);
   verifier=form.get('code_verifier');
   if(exchangeError==='redirect')return new Response(null,{status:307,headers:{Location:'https://unexpected.test/token'}});
   if(exchangeError)return json({error:exchangeError,error_description:'sensitive synthetic detail'},400);
   return json({access_token:'synthetic-access',...(!omitRefresh&&{refresh_token:'synthetic-refresh'}),scope:badScopes?'':api.GOOGLE_REQUIRED_SCOPES.join(' '),expires_in:3600});
  }
  if(url.hostname==='oauth2.googleapis.com'&&url.pathname==='/revoke')return revokeFailure?json({},400):json({});
  assert.equal(url.hostname,'www.googleapis.com');
  if(url.pathname.endsWith('/users/me/calendarList')){
   if(calendarError)return json({error:{errors:[{reason:'accessNotConfigured'}]}},403);
   return json({items:hidePrimary?fixtureCalendars.slice(1):fixtureCalendars});
  }
  if(url.pathname.endsWith('/events')&&(init.method||'GET')==='GET'){
   if(url.searchParams.has('privateExtendedProperty'))return json({items:[]});
   eventReads++;
   if(phase==='recover'&&url.searchParams.has('syncToken'))return json({},410);
   if(phase==='incomplete')return json({items:[],nextPageToken:String(eventReads)});
   if(phase==='changes')return json({items:[
    {...remoteEvent,recurrence:['RRULE:FREQ=DAILY;COUNT=3']},
    {id:'cancelled-instance',status:'cancelled',recurringEventId:remoteEvent.id,originalStartTime:{dateTime:today+'T10:00:00+03:30'}},
   ],nextSyncToken:'changes-token'});
   if(phase==='initial'&&!url.searchParams.has('pageToken'))return json({items:[remoteEvent],nextPageToken:'next'});
   if(phase==='initial')return json({items:[{...remoteEvent,id:'transparent',transparency:'transparent'}],nextSyncToken:'first-token'});
   return json({items:[remoteEvent],nextSyncToken:'full-token'});
  }
  if(url.pathname.includes('/events/')&&init.method==='GET')return json({...remoteEvent,etag:'"remote-edit"',summary:'Remote version'});
  if(url.pathname.includes('/events')){
   const body=init.body?JSON.parse(init.body):null;
   const headers=new Headers(init.headers);
   remoteWrites.push({method:init.method,body,etag:headers.get('if-match')});
   if(init.method==='PATCH'||init.method==='PUT')return phase==='conflict'?json({},412):json({id:'outbound',etag:'"updated"'});
   if(init.method==='DELETE')return new Response(null,{status:204});
   if(init.method==='POST')return json({id:'outbound-'+body.extendedProperties.private.roozEventId,etag:'"created"'});
  }
  assert.fail('Unexpected mock request '+url.pathname);
 });
 const call=(endpoint,body,user='first',requestOrigin=origin,headers={})=>api.googleCalendarRequest(new Request(origin+path+endpoint,{
  method:body===undefined?'GET':'POST',
  headers:{...(cookies[user]&&{Cookie:cookies[user]}),Origin:requestOrigin,'Content-Type':'application/json',...headers},
  ...(body!==undefined&&{body:JSON.stringify(body)}),
 }),env);
 const read=async(...args)=>(await call(...args)).json();
 const connect=async()=>new URL((await read('connect',{})).url);
 const callback=(url,user='first',error='')=>call('callback?'+new URLSearchParams({state:url.searchParams.get('state'),...(error?{error}:{code:'mock-code'})}),undefined,user);
 const result=r=>new URL(r.headers.get('location')).searchParams.get('gcal');
 assert.equal((await call('status',undefined,'guest')).status,401);
 assert.equal((await call('connect',{},'first','https://wrong.test')).status,403);
 assert.equal(api.checkGoogleBindings({...env,GOOGLE_REDIRECT_URI:'https://wrong.test/callback'}).ok,false);
 let auth=await connect();
 assert.equal(result(await callback(auth,'second','access_denied')),'denied');
 assert.equal(result(await callback(auth,'first','access_denied')),'denied');
 assert.equal(result(await callback(auth)),'invalid_state');
 auth=await connect();
 assert.equal(result(await callback(auth,'partner')),'invalid_state');
 assert.equal(result(await callback(auth,'second')),'invalid_state');
 assert.ok(sql.prepare('SELECT 1 FROM mu_gcal_oauth_states WHERE state_hash=?').get(await api.digest(auth.searchParams.get('state'))));
 auth=await connect();
 sql.exec('UPDATE mu_gcal_oauth_states SET expires_at=0');
 assert.equal(result(await callback(auth)),'expired_state');
 exchangeError='redirect';
 assert.equal(result(await callback(await connect())),'exchange_failed');
 exchangeError='invalid_client';
 auth=await connect();
 const clientFailure=await callback(auth);
 assert.equal(result(clientFailure),'google_client_error');
 assert.doesNotMatch(clientFailure.headers.get('location'),/sensitive|synthetic|invalid_client/);
 assert.equal(result(await callback(auth)),'invalid_state');
 exchangeError='invalid_grant';
 assert.equal(result(await callback(await connect())),'google_grant_invalid');
 exchangeError='';
 calendarError=true;
 assert.equal(result(await callback(await connect())),'google_api_disabled');
 calendarError=false;
 hidePrimary=true;
 assert.equal(result(await callback(await connect())),'google_identity_unverified');
 hidePrimary=false;
 badScopes=true;
 assert.equal(result(await callback(await connect())),'missing_scopes');
 badScopes=false;
 sql.exec("CREATE TRIGGER force_calendar_write_failure BEFORE INSERT ON mu_gcal_calendars BEGIN SELECT RAISE(ABORT, 'forced failure'); END;");
 assert.equal(result(await callback(await connect())),'google_save_failed');
 assert.equal((await read('status')).connected,false);
 sql.exec('DROP TRIGGER force_calendar_write_failure');
 sql.exec("DELETE FROM mu_limits");
 auth=await connect();
 assert.equal(result(await callback(auth)),'connected');
 assert.equal(auth.searchParams.get('code_challenge_method'),'S256');
 assert.equal(auth.searchParams.get('code_challenge'),createHash('sha256').update(verifier).digest('base64url'));
 assert.equal(result(await callback(auth)),'invalid_state');
 const conn=()=>sql.prepare("SELECT * FROM mu_gcal_connections WHERE user_id='a'").get();
 const refreshCipher=conn().refresh_token_enc;
 assert.match(refreshCipher,/^v1\./);
 omitRefresh=true;
 assert.equal(result(await callback(await connect())),'connected');
 assert.equal(conn().refresh_token_enc,refreshCipher);
 assert.equal((await read('status',undefined,'partner')).connected,false);
 const status=await read('status');
 assert.equal(status.syncEnabled,false);
 assert.doesNotMatch(JSON.stringify(status),/synthetic-(access|refresh)|token_enc/);
 const settings=(syncMode,exportCalendarId=null,selectedImportCalendarIds=[calendar],extra={})=>
  call('settings',{syncMode,exportCalendarId,selectedImportCalendarIds,...extra});
 assert.equal((await settings('export_only','reader')).status,400);
 assert.equal((await settings('two_way',calendar,[])).status,400);
 assert.equal((await settings('import_only')).status,200);
 const synced=await read('sync',{});
 assert.equal(synced.syncSummary?.imported,2,JSON.stringify(synced));
 assert.equal(remoteWrites.length,0);
 phase='recover';
 assert.equal((await read('sync',{})).syncSummary?.imported,0);
 assert.equal(sql.prepare('SELECT sync_token FROM mu_gcal_calendars WHERE calendar_id=?').get(calendar).sync_token,'full-token');
 const copies=()=>sql.prepare("SELECT * FROM mu_records WHERE owner_id='a' AND kind='events'").all();
 assert.ok(copies().some(r=>JSON.parse(r.body).title===remoteEvent.summary));
 sql.exec('UPDATE mu_gcal_calendars SET sync_token=NULL');
 phase='incomplete';
 const previousCount=copies().length;
 assert.equal((await call('sync',{})).status,502);
 assert.equal(copies().length,previousCount,'an incomplete listing cannot delete imported events');
 phase='recover';
 sql.exec("INSERT INTO mu_spaces(id,kind) VALUES('shared','couple'); INSERT INTO mu_members VALUES('a','shared','couple'),('b','shared','couple')");
 const partnerResponse=await api.dataRequest(new Request(origin+'/api/calendar',{headers:{Cookie:cookies.partner}}),env);
 const partnerData=await partnerResponse.json();
 assert.equal(partnerData.events.length,1);
 assert.equal(partnerData.events[0].title,'زمان مشغول');
 assert.doesNotMatch(JSON.stringify(partnerData),/Private external|synthetic@example|google_start_iso|external_source/);
 phase='changes';
 assert.equal((await read('sync',{})).syncSummary?.imported,0);
 assert.deepEqual(copies().map(r=>JSON.parse(r.body)).find(r=>r.title===remoteEvent.summary).excluded_occurrence_dates,[today]);
 assert.equal((await settings('export_only',calendar,[])).status,200);
 const save=async event=>api.dataRequest(new Request(origin+'/api/calendar',{method:'POST',headers:{Cookie:cookies.first,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({action:'save',event})}),env);
 const draft={title:'Local opted in',date:today,start:'08:00',end:'09:00',category:'personal',notes:'Synthetic',visibility:'busy',shared:false,google_sync:true};
 sql.prepare("INSERT INTO mu_goals(id,owner_id,space_id,title,target,start_date,deadline,period,session_minutes,created_at,updated_at) VALUES('goal','a','a','Synthetic goal',120,?,?,'daily',60,0,0)").run(today,today);
 sql.prepare("INSERT INTO mu_goal_sessions(id,goal_id,date,start,end,created_by,created_at) VALUES('session','goal',?,'12:00','13:00','a',0)").run(today);
 sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES('cycle','a','a','cycle_consent','{}',0)").run();
 const added=await (await save(draft)).json();
 assert.ok(added.id);
 assert.equal((await save({...draft,title:'Local opted out',google_sync:false})).status,200);
 const readCount=eventReads;
 const outbound=await read('sync',{});
 assert.equal(outbound.syncSummary?.exported,1,JSON.stringify(outbound));
 assert.equal(eventReads,readCount);
 assert.deepEqual(remoteWrites.map(x=>x.body.summary),['Local opted in']);
 assert.equal((await settings('two_way',calendar)).status,200);
 phase='conflict';
 assert.equal((await save({...draft,id:added.id,revision:1,title:'Local version'})).status,200);
 const conflict=await read('sync',{});
 assert.equal(conflict.conflicts.length,1,JSON.stringify(conflict));
 assert.equal(remoteWrites.at(-1).etag,'"created"');
 const mappingId=conflict.conflicts[0].mappingId;
 assert.equal((await call('sync',{action:'resolve_conflict',mappingId,resolution:'keep_google'},'partner')).status,400);
 assert.equal((await call('sync',{action:'resolve_conflict',mappingId,resolution:'keep_local'})).status,412);
 assert.equal(remoteWrites.at(-1).etag,'"remote-edit"');
 assert.equal((await read('status')).conflicts.length,1);
 assert.equal((await call('sync',{action:'resolve_conflict',mappingId,resolution:'keep_google'})).status,200);
 assert.equal(JSON.parse(copies().find(r=>r.id===added.id).body).title,'Remote version');
 assert.equal((await settings('export_only',calendar,[],{exportGoalSessions:true})).status,200);
 phase='recover';
 const goalSync=await read('sync',{});
 assert.equal(goalSync.syncSummary?.exported,1,JSON.stringify(goalSync));
 assert.equal(remoteWrites.at(-1).body.extendedProperties.private.roozKind,'goal_session');
 assert.equal(remoteWrites.at(-1).body.description,'');
 assert.ok(remoteWrites.every(write=>write.body?.extendedProperties?.private?.roozEventId!=='cycle'));
 const goalMap=sql.prepare("SELECT id FROM mu_gcal_event_mappings WHERE rooz_record_kind='goal_session'").get().id;
 sql.prepare("UPDATE mu_gcal_event_mappings SET sync_state='conflict',conflict_data=? WHERE id=?").run(JSON.stringify({remote:{deleted:true}}),goalMap);
 assert.equal((await call('sync',{action:'resolve_conflict',mappingId:goalMap,resolution:'keep_google'})).status,200);
 assert.equal(sql.prepare("SELECT status FROM mu_goal_sessions WHERE id='session'").get().status,'scheduled');
 assert.equal((await read('sync',{})).syncSummary?.exported,0);
 const channelId=crypto.randomUUID(),channelToken=api.randomToken();
 sql.prepare("INSERT INTO mu_gcal_watch_channels(channel_id,connection_id,user_id,calendar_id,resource_id,token_hash,expiration,last_message_number,created_at,updated_at) VALUES(?,?,'a',?,'resource',?,?,2,0,0)").run(channelId,conn().id,calendar,await api.digest(channelToken),Date.now()+60000);
 const webhook={ 'X-Goog-Channel-ID':channelId,'X-Goog-Channel-Token':channelToken,'X-Goog-Resource-ID':'resource','X-Goog-Message-Number':'2','X-Goog-Resource-State':'exists' };
 assert.equal((await call('webhook',{},'guest',origin,{...webhook,'X-Goog-Resource-ID':'wrong'})).status,403);
 assert.equal((await call('webhook',{},'guest',origin,{...webhook,'X-Goog-Message-Number':'3junk'})).status,400);
 assert.equal((await read('webhook',{},'guest',origin,webhook)).duplicate,true);
 // Give the watch a stopped status so disconnect exercises revocation without a channel HTTP fixture.
 sql.exec("UPDATE mu_gcal_watch_channels SET status='stopped'; UPDATE mu_gcal_connections SET token_expires_at=0");
 await Promise.all([read('calendars'),read('calendars')]);
 assert.equal(refreshCalls,1);
 assert.equal(conn().refresh_token_enc,refreshCipher);
 refreshFailure=true;
 sql.exec('UPDATE mu_gcal_connections SET token_expires_at=0');
 await read('calendars');
 assert.equal(conn().status,'reauth_required');
 assert.equal((await call('disconnect',{importedEventsAction:'keep'})).status,400);
 revokeFailure=true;
 const disconnected=await read('disconnect',{confirm:true,importedEventsAction:'keep'});
 assert.equal(disconnected.revoked,false);
 assert.match(disconnected.revocationWarning,/myaccount/);
 assert.equal(conn(),undefined);
 assert.ok(copies().some(r=>JSON.parse(r.body).title===remoteEvent.summary&&!JSON.parse(r.body).external_source));
 assert.ok(copies().some(r=>r.id===added.id));
 refreshFailure=false;
 omitRefresh=false;
 revokeFailure=false;
 assert.equal(result(await callback(await connect())),'connected');
 assert.equal((await settings('import_only')).status,200);
 phase='recover';
 assert.equal((await read('sync',{})).syncSummary?.imported,1);
 const removed=await read('disconnect',{confirm:true,importedEventsAction:'delete'});
 assert.equal(removed.revoked,true);
 assert.equal(removed.removedEvents,1);
 assert.ok(copies().some(r=>r.id===added.id));
});

test('multi-user isolation, shared event opt-in, active channel stop, duplicate prevention, deletion, and network errors', async t=>{
 const {sql,db}=database();
 t.after(()=>sql.close());
 const cookies={};
 for(const [label,id,token] of [['alice','u1','a'],['bob','u2','b']]){
  sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run(id,id+'@test.example',label,'unused');
  sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(id);
  sql.prepare("INSERT INTO mu_members VALUES(?,?,'solo')").run(id,id);
  sql.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').run(await api.digest(token.repeat(64)),id,Date.now()+120000);
  cookies[label]=api.sessionCookie+'='+token.repeat(64);
 }
 sql.exec("INSERT INTO mu_spaces(id,kind) VALUES('couple-1','couple'); INSERT INTO mu_members VALUES('u1','couple-1','couple'),('u2','couple-1','couple')");

 const env={DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:origin,
  GOOGLE_CLIENT_ID:'test-client',GOOGLE_CLIENT_SECRET:'test-client-secret',GOOGLE_REDIRECT_URI:origin+path+'callback',GOOGLE_TOKEN_ENCRYPTION_KEY:key};

 const writes=[];
 const stoppedChannels=[];
 let networkDown=false;
 let lookupExistingForId='';
 let remoteDeletedId='';
 let rateLimitOnce=false;

 const json=(value,status=200)=>Response.json(value,{status});
 t.mock.method(globalThis,'fetch',async (input,init={})=>{
  const url=new URL(input);
  if(networkDown)throw new TypeError('network down');
  if(url.hostname==='oauth2.googleapis.com'&&url.pathname==='/token'){
   const form=new URLSearchParams(init.body);
   const code=form.get('code')||'';
   const who=code==='bob-code'?'bob':'alice';
   return json({access_token:`${who}-access`,refresh_token:`${who}-refresh`,scope:api.GOOGLE_REQUIRED_SCOPES.join(' '),expires_in:3600});
  }
  if(url.hostname==='oauth2.googleapis.com'&&url.pathname==='/revoke')return json({});
  const authHeader=new Headers(init.headers).get('authorization')||'';
  const who=authHeader.includes('bob-access')?'bob':'alice';
  if(url.pathname.endsWith('/channels/stop')){
   stoppedChannels.push({who,body:JSON.parse(init.body)});
   return new Response(null,{status:204});
  }
  if(url.pathname.endsWith('/users/me/calendarList')){
   if(rateLimitOnce){rateLimitOnce=false;return new Response(JSON.stringify({error:{status:'RESOURCE_EXHAUSTED'}}),{status:429,headers:{'Retry-After':'1'}})}
   return json({items:[{id:`${who}@example.test`,summary:`${who} cal`,primary:true,accessRole:'owner'}]});
  }
  if(url.pathname.endsWith('/events')&&(init.method||'GET')==='GET'){
   if(url.searchParams.has('privateExtendedProperty')){
    const prop=url.searchParams.get('privateExtendedProperty')||'';
    if(lookupExistingForId&&prop===`roozEventId=${lookupExistingForId}`){
     return json({items:[{id:'already-created-on-google',etag:'"dup-guard"',updated:'2026-12-07T00:00:00Z'}]});
    }
    return json({items:[]});
   }
   const items=who==='alice'
    ? (remoteDeletedId ? [{id:'alice-private-g',status:'cancelled'}] : [{id:'alice-private-g',etag:'"a1"',summary:'Alice secret',start:{dateTime:today+'T14:00:00+03:30'},end:{dateTime:today+'T15:00:00+03:30'}}])
    : [{id:'bob-private-g',etag:'"b1"',summary:'Bob secret',start:{dateTime:today+'T16:00:00+03:30'},end:{dateTime:today+'T17:00:00+03:30'}}];
   return json({items,nextSyncToken:`${who}-tok`});
  }
  if(url.pathname.includes('/events')){
   const body=init.body?JSON.parse(init.body):null;
   writes.push({who,method:init.method,path:url.pathname,body});
   if(init.method==='DELETE')return new Response(null,{status:204});
   if(init.method==='POST')return json({id:`g-${who}-${body.extendedProperties.private.roozEventId}`,etag:'"e1"'});
   if(init.method==='PATCH')return json({id:'patched',etag:'"e2"'});
  }
  assert.fail('Unexpected mock request '+url.pathname);
 });

 const call=(endpoint,body,user='alice',requestOrigin=origin)=>api.googleCalendarRequest(new Request(origin+path+endpoint,{
  method:body===undefined?'GET':'POST',
  headers:{...(cookies[user]&&{Cookie:cookies[user]}),Origin:requestOrigin,'Content-Type':'application/json'},
  ...(body!==undefined&&{body:JSON.stringify(body)}),
 }),env);
 const dataCall=(body,user='alice')=>api.dataRequest(new Request(origin+'/api/calendar',{
  method:body===undefined?'GET':'POST',
  headers:{Cookie:cookies[user],Origin:origin,'Content-Type':'application/json'},
  ...(body!==undefined&&{body:JSON.stringify(body)}),
 }),env);

 // Unauthorized API requests across all endpoints
 for(const [ep,body] of [['status',undefined],['calendars',undefined],['connect',{}],['settings',{}],['sync',{}],['disconnect',{}]]){
  assert.equal((await call(ep,body,'guest')).status,401,`guest ${ep} must be 401`);
 }

 // Connect both Alice and Bob independently
 for(const who of ['alice','bob']){
  const authUrl=new URL((await (await call('connect',{},who)).json()).url);
  const cb=await call('callback?'+new URLSearchParams({state:authUrl.searchParams.get('state'),code:`${who}-code`}),undefined,who);
  assert.equal(new URL(cb.headers.get('location')).searchParams.get('gcal'),'connected');
  assert.equal((await call('settings',{syncMode:'two_way',exportCalendarId:`${who}@example.test`,selectedImportCalendarIds:[`${who}@example.test`]},who)).status,200);
 }

 // Reconnect URL includes login_hint for the user's connected email
 const reconnectUrl=new URL((await (await call('connect',{reconnect:true},'alice')).json()).url);
 assert.equal(reconnectUrl.searchParams.get('login_hint'),'alice@example.test');

 // HTTP 429 retry succeeds cleanly on calendar refresh
 rateLimitOnce=true;
 assert.equal((await call('calendars',{},'alice')).status,200);

 // Sync both accounts independently
 assert.equal((await (await call('sync',{},'alice')).json()).syncSummary.imported,1);
 assert.equal((await (await call('sync',{},'bob')).json()).syncSummary.imported,1);
 assert.equal((await (await call('status',undefined,'alice')).json()).accountEmail,'alice@example.test');
 assert.equal((await (await call('status',undefined,'bob')).json()).accountEmail,'bob@example.test');

 // Shared event without explicit google_sync=true is NOT exported to either account
 const sharedNoOpt=await (await dataCall({action:'save',event:{title:'Shared default',date:today,start:'10:00',end:'11:00',category:'personal',notes:'',visibility:'details',shared:true}},'alice')).json();
 assert.ok(sharedNoOpt.id);
 await call('sync',{},'alice');
 await call('sync',{},'bob');
 assert.equal(writes.length,0,'shared event without explicit opt-in must not export to either account');

 // Shared event with explicit google_sync=true exports ONLY to creator (Alice), never partner (Bob)
 const sharedOptIn=await (await dataCall({action:'save',event:{title:'Shared opted in',date:today,start:'11:00',end:'12:00',category:'personal',notes:'',visibility:'details',shared:true,google_sync:true}},'alice')).json();
 assert.ok(sharedOptIn.id);
 await call('sync',{},'alice');
 await call('sync',{},'bob');
 assert.deepEqual(writes.map(w=>`${w.who}:${w.method}:${w.body?.summary}`),['alice:POST:Shared opted in']);

 // Duplicate prevention: retry lookup finds existing remote event without calling POST again
 const dupEvt=await (await dataCall({action:'save',event:{title:'Retry safe',date:today,start:'18:00',end:'19:00',category:'personal',notes:'',visibility:'busy',shared:false,google_sync:true}},'alice')).json();
 lookupExistingForId=dupEvt.id;
 const writesBeforeDup=writes.length;
 await call('sync',{},'alice');
 assert.equal(writes.length,writesBeforeDup,'existing remote event found via privateExtendedProperty must not be POSTed again');
 lookupExistingForId='';

 // Local delete synchronizes DELETE to Google; remote cancelled deletes local imported event
 assert.equal((await dataCall({action:'delete',id:sharedOptIn.id,revision:1},'alice')).status,200);
 await call('sync',{},'alice');
 assert.equal(writes.at(-1).method,'DELETE');
 remoteDeletedId='alice-private-g';
 const afterRemoteDel=await (await call('sync',{},'alice')).json();
 assert.equal(afterRemoteDel.syncSummary.deleted,1);

 // Disconnecting partner removes partner visibility of Alice's imported Google events immediately
 const bobBefore=await (await dataCall(undefined,'bob')).json();
 assert.ok(bobBefore.couple);
 assert.equal((await dataCall({action:'disconnect',confirm:true},'alice')).status,200);
 const bobAfter=await (await dataCall(undefined,'bob')).json();
 assert.equal(bobAfter.couple,null);
 assert.ok(bobAfter.events.every(e=>e.owner_id==='u2'),'partner must not retain access to ex-partner events after disconnect');

 // Network failure returns 503 with Persian error and does not crash
 networkDown=true;
 const netFail=await call('sync',{},'bob');
 assert.equal(netFail.status,503);
 networkDown=false;

 // Active watch channel is stopped at Google BEFORE connection is marked disconnected
 const bobConn=sql.prepare("SELECT id FROM mu_gcal_connections WHERE user_id='u2'").get();
 const chId=crypto.randomUUID();
 sql.prepare("INSERT INTO mu_gcal_watch_channels(channel_id,connection_id,user_id,calendar_id,resource_id,token_hash,expiration,status,created_at,updated_at) VALUES(?,?,'u2','bob@example.test','res-bob',?,?, 'active',0,0)").run(chId,bobConn.id,await api.digest(api.randomToken()),Date.now()+60000);
 const discRes=await call('disconnect',{confirm:true,importedEventsAction:'delete'},'bob');
 assert.equal(discRes.status,200);
 assert.equal(stoppedChannels.length,1,'active watch channel must be stopped at Google on disconnect');
 assert.equal(stoppedChannels[0].body.id,chId);
});

async function automaticAccount(sql,id,{suspended=false,expired=false}={}){
 const now=Date.now(),idCal='cal-'+id,owner='connection-'+id,rec='event-'+id;
 const seal=(token,purpose)=>api.encryptSecret(token,key,id,purpose);
 sql.prepare("INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,'synthetic',1)").run(id,id+'@example.test',id);
 sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(id);
 sql.prepare("INSERT INTO mu_members(user_id,space_id,kind) VALUES(?,?,'solo')").run(id,id);
 sql.prepare('UPDATE ops_user_state SET suspended=? WHERE user_id=?').run(+suspended,id);
 sql.prepare("INSERT INTO mu_gcal_connections(id,user_id,access_token_enc,refresh_token_enc,token_expires_at,granted_scopes,sync_mode,sync_enabled,auto_sync,export_calendar_id,connected_at,updated_at) VALUES(?,?,?,?,?,?,'two_way',1,1,?,?,?)")
  .run(owner,id,await seal(id+'-access','access_token'),await seal(id+'-refresh','refresh_token'),expired?0:now+3600000,api.GOOGLE_REQUIRED_SCOPES.join(' '),idCal,now,now);
 sql.prepare("INSERT INTO mu_gcal_calendars(connection_id,user_id,calendar_id,summary,access_role,is_primary,is_writable,selected_import,sync_token,updated_at) VALUES(?,?,?,'Synthetic calendar','owner',1,1,1,'before',?)").run(owner,id,idCal,now);
 sql.prepare("INSERT INTO mu_gcal_watch_channels(channel_id,connection_id,user_id,calendar_id,resource_id,token_hash,expiration,last_message_number,dirty,created_at,updated_at) VALUES(?,?,?,?,'synthetic-watch','local-test-hash',?,2,1,?,?)").run('watch-'+id,owner,id,idCal,now+60000,now,now);
 const event=JSON.stringify({title:'Local event '+id,date:today,start:'12:00',end:'12:30',notes:'',visibility:'busy',repeat_rule:'none',google_sync:true});
 sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES(?,?,?,'events',?,?)").run(rec,id,id,event,now);
 sql.prepare("INSERT INTO mu_gcal_outbox(id,user_id,connection_id,rooz_record_kind,rooz_event_id,operation,target_calendar_id,payload,idempotency_key,next_attempt_at,created_at,updated_at) VALUES(?,?,?,'events',?,'upsert',?,?,?,?,?,?)")
  .run('entry-'+id,id,owner,rec,idCal,event,'idem-'+id,now,now,now);
 return {id,owner,idCal};
}
function automaticGoogleEnv(db){
 return {DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:origin,GOOGLE_CLIENT_ID:'synthetic-client',GOOGLE_CLIENT_SECRET:'synthetic-key',GOOGLE_REDIRECT_URI:origin+path+'callback',GOOGLE_TOKEN_ENCRYPTION_KEY:key};
}
function automaticSnapshot(sql,user){
 return {
  connection:sql.prepare('SELECT * FROM mu_gcal_connections WHERE user_id=?').get(user.id),
  calendar:sql.prepare('SELECT * FROM mu_gcal_calendars WHERE user_id=?').get(user.id),
  outbox:sql.prepare('SELECT * FROM mu_gcal_outbox WHERE user_id=?').get(user.id),
  watch:sql.prepare('SELECT * FROM mu_gcal_watch_channels WHERE user_id=?').get(user.id)
 };
}

test('automatic Google sync pauses suspended connections without starving active work, and resumes without unlink',async t=>{
 const {sql,db}=database();t.after(()=>sql.close());
 const env=automaticGoogleEnv(db);
 const paused=[];
 for(let i=0;i<6;i++)paused.push(await automaticAccount(sql,'paused-'+i,{suspended:true,expired:i>0}));
 const active=await automaticAccount(sql,'active');
 let allowed=active;const calls=[];
 t.mock.method(globalThis,'fetch',async (input,init={})=>{
  const url=new URL(input),method=init.method||'GET';
  assert.equal(new Headers(init.headers).get('Authorization'),'Bearer '+allowed.id+'-access');
  assert.equal(url.hostname,'www.googleapis.com');
  calls.push(url.pathname+':'+method);
  if(url.pathname.endsWith('/users/me/calendarList'))return Response.json({items:[{id:allowed.idCal,summary:'Synthetic calendar',accessRole:'owner',primary:true}]});
  if(url.pathname.endsWith('/channels/stop'))return new Response(null,{status:204});
  if(url.pathname.endsWith('/events/watch'))return Response.json({resourceId:'renewed-watch'});
  if(url.pathname.endsWith('/events')&&method==='GET')return Response.json(url.searchParams.has('privateExtendedProperty')?{items:[]}:{items:[],nextSyncToken:'after'});
  if(url.pathname.endsWith('/events')&&method==='POST')return Response.json({id:'saved-remote',etag:'"synced"'});
  assert.fail('Unexpected synthetic Google job');
 });
 const before=paused.map(user=>automaticSnapshot(sql,user));
 assert.deepEqual(await api.flushConnectionOutbox(env,paused[0].owner),{processed:0,conflicts:0,failed:0});
 assert.equal(calls.length,0);
 await api.runGoogleCalendarCron(env);
 assert.ok(calls.some(c=>c.endsWith('/events/watch:POST')));
 assert.ok(calls.some(c=>c.endsWith('/events:POST')));
 assert.ok(calls.some(c=>c.endsWith('/calendarList:GET')));
 assert.equal(automaticSnapshot(sql,active).calendar.sync_token,'after');
 assert.equal(automaticSnapshot(sql,active).outbox.status,'done');
 assert.deepEqual(paused.map(user=>automaticSnapshot(sql,user)),before,'pause preserves connection, watch, cursor and queue');
 allowed=paused[0];
 sql.prepare('UPDATE ops_user_state SET suspended=0 WHERE user_id=?').run(allowed.id);
 await api.runGoogleCalendarCron(env);
 assert.equal(automaticSnapshot(sql,allowed).outbox.status,'done');
 assert.equal(automaticSnapshot(sql,allowed).connection.id,allowed.owner);
 assert.equal(automaticSnapshot(sql,allowed).calendar.sync_token,'after');
});

test('a suspension pauses the next retry of a queued Google job without spending its retry budget',async t=>{
 const {sql,db}=database();t.after(()=>sql.close());
 const env=automaticGoogleEnv(db),account=await automaticAccount(sql,'retry-account');
 let calls=0;
 t.mock.method(globalThis,'fetch',async ()=>{
  calls++;
  sql.prepare('UPDATE ops_user_state SET suspended=1 WHERE user_id=?').run(account.id);
  return Response.json({message:'synthetic provider timeout'},{status:503});
 });
 const before=automaticSnapshot(sql,account);
 assert.deepEqual(await api.flushConnectionOutbox(env,account.owner),{processed:0,conflicts:0,failed:0});
 assert.equal(calls,1);
 const after=automaticSnapshot(sql,account);
 assert.equal(after.outbox.status,'pending');
 assert.equal(after.outbox.lease_until,0);
 assert.equal(after.outbox.attempts,before.outbox.attempts);
 assert.equal(after.outbox.payload,before.outbox.payload);
 assert.equal(after.outbox.last_error,before.outbox.last_error);
 assert.deepEqual(after.connection,before.connection);
});
