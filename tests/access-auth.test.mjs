import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
const source=ts.transpileModule(readFileSync('lib/access-auth.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {verifyAccess}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const jwk=await crypto.subtle.exportKey('jwk',pair.publicKey);jwk.kid='test-key';
const originalFetch=globalThis.fetch;globalThis.fetch=async()=>Response.json({keys:[jwk]});
const config={ACCESS_TEAM_DOMAIN:'test.cloudflareaccess.com',ACCESS_AUD:'aud',OWNER_EMAIL:'owner@test.invalid',PARTNER_EMAIL:'partner@test.invalid'};
async function token(overrides={}){const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url');let body=b64({alg:'RS256',kid:'test-key'})+'.'+b64({iss:'https://test.cloudflareaccess.com',aud:['aud'],sub:'one',email:'owner@test.invalid',exp:Date.now()/1000+60,...overrides});let sig=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,new TextEncoder().encode(body));return body+'.'+Buffer.from(sig).toString('base64url')}
try{assert.equal((await verifyAccess(await token(),config)).userId,'access:one');for(const overrides of [{aud:['wrong']},{iss:'https://evil.invalid'},{email:'third@test.invalid'},{exp:1}])assert.equal(await verifyAccess(await token(overrides),config),null);const t=await token();assert.equal(await verifyAccess(t.slice(0,-10)+'AAAAAAAAAA',config),null);assert.equal(await verifyAccess('',config),null);console.log('PASS: Access JWT signature, audience, issuer, expiry and two-email allowlist.')}finally{globalThis.fetch=originalFetch}
