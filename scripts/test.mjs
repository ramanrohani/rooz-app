import {readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';

const mode=process.argv[2]||'unit';
if(!['unit','browser','webkit'].includes(mode))throw Error('Unknown test mode');
const files=readdirSync('tests').filter(name=>name.endsWith('.test.mjs')&&name.includes('-browser.')===(mode!=='unit')).sort();
const result=spawnSync(process.execPath,['--test','--test-concurrency=1',...files.map(name=>'tests/'+name)],{
 stdio:'inherit',env:{...process.env,...(mode==='webkit'?{BROWSER:'webkit'}:{})},
});
if(result.error)throw result.error;
process.exit(result.status??1);
