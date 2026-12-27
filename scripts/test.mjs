import {readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {availableParallelism} from 'node:os';

const mode=process.argv[2]||'unit';
if(!['unit','browser','webkit','coverage'].includes(mode))throw Error('Unknown test mode');
const files=readdirSync('tests').filter(name=>{
 if(!name.endsWith('.test.mjs'))return false;
 const browser=name.includes('-browser.');
 if(mode==='coverage')return !browser||name==='account-data-browser.test.mjs'||name==='ui-browser.test.mjs'||name==='settings-feedback-browser.test.mjs';
 return browser===(mode!=='unit');
}).sort((a,b)=>a.localeCompare(b,'en'));
if(!files.length)throw Error(`No tests found for ${mode}`);
// Each browser file starts its own server and browser. Bound peak memory on CI runners.
const concurrency=Number(process.env.ROOZ_TEST_CONCURRENCY??Math.min(availableParallelism(),mode==='unit'?4:2));
if(!Number.isSafeInteger(concurrency)||concurrency<1)throw Error('ROOZ_TEST_CONCURRENCY must be a positive integer');
const result=spawnSync(process.execPath,['--test',`--test-concurrency=${concurrency}`,...files.map(name=>'tests/'+name)],{
 stdio:'inherit',env:{...process.env,...(mode==='unit'?{}:{BROWSER:mode==='webkit'?'webkit':'chromium'})},
});
if(result.error)throw result.error;
process.exit(result.status??1);
