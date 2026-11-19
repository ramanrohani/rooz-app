import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
const src=ts.transpileModule(readFileSync('lib/internal-auth.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const a=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
const r=await a.hashPassword('test-only-password-raman'),b=await a.hashPassword('test-only-password-baran');
assert.ok(await a.checkPassword('test-only-password-raman',r));assert.equal(await a.checkPassword('wrong',r),false);assert.notEqual(r,await a.hashPassword('test-only-password-raman'));
const config={SESSION_SECRET:'test-only-secret-abcdefghijklmnopqrstuvwxyz',RAMAN_PASSWORD_HASH:r,BARAN_PASSWORD_HASH:b};
for(const name of ['raman','baran']){const token=await a.createSession(name,config);assert.equal((await a.sessionUser(a.COOKIE+'='+token,config)).userId,'internal:'+name);assert.equal(await a.sessionUser(a.COOKIE+'='+token+'tampered',config),null);assert.equal(await a.sessionUser(a.COOKIE+'='+token,{...config,SESSION_SECRET:'changed-secret-abcdefghijklmnopqrstuvwxyz'}),null);assert.equal(await a.sessionUser(a.COOKIE+'='+token,{...config,[name==='raman'?'RAMAN_PASSWORD_HASH':'BARAN_PASSWORD_HASH']:await a.hashPassword('changed-password')}),null)}
assert.equal(await a.sessionUser('',config),null);console.log('PASS: salted password hashing, incorrect-password rejection, both accounts, tampered session, key rotation and password rotation.');
