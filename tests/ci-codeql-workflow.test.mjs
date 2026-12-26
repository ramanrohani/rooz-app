import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {test} from 'node:test';

const workflows=new URL('../.github/workflows/',import.meta.url);
const readWorkflow=(name)=>readFileSync(new URL(name,workflows),'utf8');

test('one CodeQL workflow retains the protected checks and gates publication on its uploaded analysis',()=>{
 const workflowFiles=readdirSync(workflows).filter(name=>/\.ya?ml$/.test(name));
 const scanners=workflowFiles.filter(name=>/github\/codeql-action\/analyze@/.test(readWorkflow(name)));
 assert.deepEqual(scanners,['ci.yml']);

 const ci=readWorkflow('ci.yml');
 assert.match(ci,/^  pull_request:\s*$/m);
 assert.match(ci,/^  push:\n    branches: \[[^\n]*feature\/multiuser-staging/m);
 assert.match(ci,/^  verify:\s*$/m);
 const quality=ci.split(/^  codequality:\s*$/m)[1]||'';
 assert.match(quality,/^    name: Code quality and security analysis\s*$/m);
 assert.match(quality,/^    needs: verify\s*$/m);
 assert.match(quality,/^      security-events: write\s*$/m);
 assert.match(quality,/^[ \t]+output: codeql-results\s*$/m);
 assert.doesNotMatch(quality,/\b(?:continue-on-error:\s+true|upload:\s+(?:false|never))\b/);
 const analysis=quality.search(/github\/codeql-action\/analyze@/);
 assert.ok(analysis>=0&&quality.indexOf('run: node deployment/check-codeql-release.mjs')>analysis);
});
