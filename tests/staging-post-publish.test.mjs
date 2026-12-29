import assert from 'node:assert/strict';
import {test} from 'node:test';
import {publicPage} from './helpers/public-pages.mjs';
import {assertPublishedStagingHealthy} from '../deployment/staging-post-publish.mjs';

const origin='https://therealraman.shop';
const sha='a'.repeat(40);
const healthy={
 status:'ok',environment:'staging',revision:sha,accountDeletion:true,accountDeletionEnabled:true,
 feedback:true,feedbackStorage:true,deletionLedgerReady:true,cycleJournal:true,googleCalendar:true,
};
const failed=/Staging did not confirm the landing page, exact revision and schema/;

const realLanding=()=>publicPage(new Request(origin+'/'),{APP_ENV:'staging',APP_ORIGIN:origin},'/');
const htmlResponse=body=>new Response(body,{headers:{'content-type':'text/html; charset=utf-8'}});
function fixture(health,landing=realLanding){
 const checks=[],delays=[];
 const result=assertPublishedStagingHealthy({
  sha,deletionEnabled:true,
  fetchImpl:async(url,options)=>{
   checks.push({url,options});
   if(url===origin+'/health')return health(checks.length);
   if(url===origin+'/')return landing();
   throw Error('Unexpected request in fixture');
  },
  sleep:async ms=>delays.push(ms),
 });
 return {checks,delays,result};
}

test('published Staging passes only after healthy exact-SHA JSON and a reachable homepage',async()=>{
 const {checks,delays,result}=fixture(()=>Response.json(healthy));
 await result;
 assert.deepEqual(checks.map(check=>check.url),[origin+'/health',origin+'/']);
 assert.deepEqual(delays,[]);
 for(const {options} of checks){
  assert.equal(options.cache,'no-store');
  assert.equal(options.redirect,'error');
  assert.ok(options.signal instanceof AbortSignal);
 }
});

test('published Staging rejects unhealthy JSON even if its HTTP response and all flags look healthy',async()=>{
 const {checks,delays,result}=fixture(()=>Response.json({...healthy,status:'error'}));
 await assert.rejects(result,failed);
 assert.deepEqual(checks.map(check=>check.url),Array(12).fill(origin+'/health'));
 assert.deepEqual(delays,Array(11).fill(5000));
});

test('published Staging rejects incorrect contract fields and non-success responses',async t=>{
 for(const [name,response] of [
  ['missing body status',()=>Response.json({...healthy,status:undefined})],
  ['wrong revision',()=>Response.json({...healthy,revision:'b'.repeat(40)})],
  ['wrong environment',()=>Response.json({...healthy,environment:'production'})],
  ['deletion not enabled',()=>Response.json({...healthy,accountDeletionEnabled:false})],
  ['ledger not ready',()=>Response.json({...healthy,deletionLedgerReady:false})],
  ['HTTP 503',()=>Response.json(healthy,{status:503})],
  ['malformed JSON',()=>new Response('unavailable')],
 ]){
  await t.test(name,async()=>{
   const {checks,result}=fixture(response);
   await assert.rejects(result,failed);
   assert.equal(checks.length,12);
   assert.ok(checks.every(check=>check.url===origin+'/health'));
  });
 }
});

test('published Staging rejects an unreachable homepage even after its health passes',async()=>{
 const {checks,delays,result}=fixture(()=>Response.json(healthy),()=>new Response('unavailable',{status:503}));
 await assert.rejects(result,failed);
 assert.equal(checks.length,24);
 assert.equal(checks.filter(check=>check.url===origin+'/').length,12);
 assert.deepEqual(delays,Array(11).fill(5000));
});

test('published Staging allows time for the new version to propagate',async()=>{
 const {checks,delays,result}=fixture(n=>Response.json({...healthy,revision:n===1?'b'.repeat(40):sha}));
 await result;
 assert.deepEqual(checks.map(check=>check.url),[origin+'/health',origin+'/health',origin+'/']);
 assert.deepEqual(delays,[5000]);
});


test('published Staging rejects misleading HTTP successes and non-Roozama landing pages',async t=>{
 const marker='<meta property="og:site_name" content="Roozama">';
 const login='<a href="/account?mode=login">Login</a>';
 for(const [name,landing] of [
  ['204 without page',()=>new Response(null,{status:204})],
  ['200 plain text',()=>new Response('Maintenance')],
  ['unrelated HTML',()=>htmlResponse('<!doctype html><html><title>Maintenance</title></html>')],
  ['wrong MIME even with both markers',()=>new Response('<!doctype html>'+marker+login)],
  ['brand marker without sign-in link',()=>htmlResponse('<!doctype html>'+marker)],
  ['sign-in link without brand marker',()=>htmlResponse('<!doctype html>'+login)],
  ['identity only after bounded prefix',()=>htmlResponse('<!doctype html>'+' '.repeat(32*1024)+marker+login)],
 ]){
  await t.test(name,async()=>{
   const {checks,result}=fixture(()=>Response.json(healthy),landing);
   await assert.rejects(result,failed);
   assert.equal(checks.length,24);
  });
 }
});

test('published Staging accepts identifiable real landing on a chunk boundary',async()=>{
 const contents=new TextEncoder().encode(await realLanding().text());
 let index=0;
 const landing=()=>htmlResponse(new ReadableStream({pull(controller){
  if(index>=contents.length)return controller.close();
  controller.enqueue(contents.subarray(index,index+137)); index+=137;
 }}));
 const {checks,delays,result}=fixture(()=>Response.json(healthy),landing);
 await result;
 assert.deepEqual(checks.map(check=>check.url),[origin+'/health',origin+'/']);
 assert.deepEqual(delays,[]);
 assert.ok(index>137,'The landing response was actually read from multiple chunks');
});
