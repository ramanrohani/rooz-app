import {readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';

const mode=process.argv[2]||'unit';
if(!['unit','browser','webkit','coverage'].includes(mode))throw Error('Unknown test mode');
const files=readdirSync('tests').filter(name=>{
 if(!name.endsWith('.test.mjs'))return false;
 const browser=name.includes('-browser.');
 if(mode==='coverage')return !browser||name==='account-data-browser.test.mjs'||name==='ui-browser.test.mjs'||name==='settings-feedback-browser.test.mjs';
 return browser===(mode!=='unit');
}).sort((a,b)=>a.localeCompare(b,'en'));
const result=spawnSync(process.execPath,['--test','--test-concurrency=1',...files.map(name=>'tests/'+name)],{
 stdio:'inherit',env:{...process.env,...(mode==='webkit'?{BROWSER:'webkit'}:mode==='coverage'?{BROWSER:'chromium'}:{})},
});
if(result.error)throw result.error;
process.exit(result.status??1);
