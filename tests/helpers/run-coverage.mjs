import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const scratch=mkdtempSync(join(tmpdir(),'rooz-coverage-'));
try{
 const scopes=['app','components','hooks','lib','worker','scripts'];
 const result=spawnSync(process.execPath,[
  'node_modules/c8/bin/c8.js','--temp-directory',scratch,'--reporter=lcovonly','--exclude-after-remap',
  '--extension=.ts','--extension=.tsx','--extension=.mjs',...scopes.map(scope=>'--include='+scope+'/**'),
  process.execPath,'scripts/test.mjs','coverage',
 ],{stdio:'inherit'});
 if(result.error)throw result.error;
 process.exitCode=result.status??1;
}finally{rmSync(scratch,{recursive:true,force:true})}
