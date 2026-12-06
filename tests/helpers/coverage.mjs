import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build,transformSync} from 'esbuild';

const coverageDirectory=process.env.NODE_V8_COVERAGE;

export async function importTestBundle(contents,options={}){
 const configuration={stdin:{contents,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',...options};
 if(!coverageDirectory){
  const {outputFiles}=await build({...configuration,write:false});
  return import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
 }
 const filename=coverageBundlePath('node.mjs');
 await build({...configuration,outfile:filename,sourcemap:'inline'});
 return import(pathToFileURL(filename));
}

export function coverageBundlePath(name){
 if(!coverageDirectory)return undefined;
 const directory=join(coverageDirectory,'bundles',randomUUID());
 mkdirSync(directory,{recursive:true});
 return resolve(directory,name);
}

export function coverageSource(source,file){
 return transformSync(source,{loader:'ts',format:'esm',target:'es2022',sourcefile:resolve(file),sourcemap:'inline'}).code;
}

export async function captureBrowserCoverage(page,scriptURL,filename){
 if(!filename)return async()=>{};
 await page.coverage.startJSCoverage({resetOnNavigation:false});
 return async()=>{
  const entries=await page.coverage.stopJSCoverage();
  const result=entries.filter(entry=>entry.url===scriptURL).map(({functions})=>({url:pathToFileURL(filename).href,functions}));
  if(!result.length)throw Error('The tested browser bundle did not produce coverage.');
  writeFileSync(join(coverageDirectory,'chromium-'+randomUUID()+'.json'),JSON.stringify({result}));
 };
}
