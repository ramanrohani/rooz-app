import {lstatSync,readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

export function assertCodeqlRelease(reports){
 const runs=reports.flatMap(report=>report.runs||[]);
 if(runs.length===0||!runs.every(run=>run.tool?.driver?.name?.startsWith('CodeQL')&&Array.isArray(run.results)&&
  (run.invocations===undefined||Array.isArray(run.invocations)&&run.invocations.every(invocation=>invocation.executionSuccessful===true)))){
  throw Error('No complete CodeQL analysis was found. Deployment remains blocked.');
 }
 const failures=new Set();
 for(const run of runs){
  const rules=[...(run.tool.driver.rules||[]),...(run.tool.extensions||[]).flatMap(component=>component.rules||[])];
  const ruleById=new Map(rules.map(rule=>[rule.id,rule]));
  for(const result of run.results){
   const ruleId=result.ruleId??result.rule?.id;
   const properties=ruleById.get(ruleId)?.properties;
   if(!ruleById.has(ruleId))throw Error('CodeQL reported a result without rule metadata.');
   const severity=properties?.['security-severity'];
   if(severity===undefined&&!properties?.tags?.includes('security'))continue;
   const score=Number(severity);
   if(severity===undefined||String(severity).trim()===''||!Number.isFinite(score)||score<0||score>10){
    throw Error('CodeQL reported a security result without a valid severity score.');
   }
   if(score>=7)failures.add(ruleId);
  }
 }
 if(failures.size)throw Error(`CodeQL reports High or Critical findings: ${[...failures].sort((a,b)=>a.localeCompare(b,'en')).join(', ')}`);
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==2)throw Error('CodeQL accepts reports only from the checked-out codeql-results directory.');
 const directory=fileURLToPath(new URL('../codeql-results',import.meta.url));
 if(!lstatSync(directory).isDirectory())throw Error('CodeQL results must be in a real directory.');
 const files=readdirSync(directory,{withFileTypes:true}).filter(entry=>entry.name.endsWith('.sarif'));
 if(files.some(entry=>!entry.isFile()))throw Error('CodeQL results must be regular files.');
 const reports=files.map(entry=>JSON.parse(readFileSync(join(directory,entry.name),'utf8')));
 assertCodeqlRelease(reports);
 console.log('Complete CodeQL results contain no High or Critical findings.');
}
