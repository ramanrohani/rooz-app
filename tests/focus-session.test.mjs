import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

const source=ts.transpileModule(readFileSync('lib/focus-session.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {completedFocusMinutes}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
for(const [seconds,minutes] of [[0,0],[6,0],[30,0],[59,0],[60,1],[61,1],[90,2]]){
 assert.equal(completedFocusMinutes(seconds*1000),minutes,`${seconds} active seconds`);
}
assert.equal(completedFocusMinutes(30_000+30_000),1,'paused time is excluded by accumulating only active segments');
assert.equal(completedFocusMinutes(-1),0);
