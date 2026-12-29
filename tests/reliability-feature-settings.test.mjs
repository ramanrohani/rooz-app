import assert from 'node:assert/strict';
import {test} from 'node:test';
import {importTestBundle} from './helpers/coverage.mjs';
const {saveFeaturePreference}=await importTestBundle("export {saveFeaturePreference} from './lib/feature-settings'");

function fixture(t,{active='a',switchAfterRead=false,wrongReadOwner=false}={}){
 const saved=globalThis.fetch,history=[],settings={a:['tasks'],b:['goals']};
 globalThis.fetch=async(_url,init)=>{
  const method=init.method||'GET',expected=new Headers(init.headers).get('X-Rooz-Account');
  history.push({method,expected});
  if(expected!==active)return Response.json({error:'Account changed'},{status:409});
  if(method==='GET'){
   const snapshot={ownerId:wrongReadOwner?'b':active,revision:2,state:{features:settings[active]}};
   if(switchAfterRead)active='b';
   return Response.json(snapshot);
  }
  settings[active]=JSON.parse(init.body).features;
  return Response.json({ok:true});
 };
 t.after(()=>{globalThis.fetch=saved});
 return {history,settings};
}
test('normal ordinary display preferences are written to the same account',async t=>{
 const f=fixture(t);
 await saveFeaturePreference('a','reminders',true);
 assert.deepEqual(f.settings,{a:['tasks','reminders'],b:['goals']});
 assert.deepEqual(f.history,[{method:'GET',expected:'a'},{method:'POST',expected:'a'}]);
});
test('a stale ordinary settings page cannot write the newly selected account',async t=>{
 const f=fixture(t,{active:'b'});
 await assert.rejects(saveFeaturePreference('a','reminders',true));
 assert.deepEqual(f.history,[{method:'GET',expected:'a'}]);
 assert.deepEqual(f.settings,{a:['tasks'],b:['goals']});
});
test('the requested account is retained if the selected account changes during the operation',async t=>{
 const f=fixture(t,{switchAfterRead:true});
 await assert.rejects(saveFeaturePreference('a','reminders',true));
 assert.deepEqual(f.history,[{method:'GET',expected:'a'},{method:'POST',expected:'a'}]);
 assert.deepEqual(f.settings,{a:['tasks'],b:['goals']});
});
test('mismatched response ownership prevents an ordinary preference write',async t=>{
 const f=fixture(t,{wrongReadOwner:true});
 await assert.rejects(saveFeaturePreference('a','reminders',true));
 assert.deepEqual(f.history,[{method:'GET',expected:'a'}]);
 assert.deepEqual(f.settings,{a:['tasks'],b:['goals']});
});
