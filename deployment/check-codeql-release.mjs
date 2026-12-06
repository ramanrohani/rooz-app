import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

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
 if(failures.size)throw Error(`CodeQL reports High or Critical findings: ${[...failures].sort().join(', ')}`);
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const directory=process.argv[2];
 const reports=readdirSync(directory).filter(file=>file.endsWith('.sarif')).map(file=>JSON.parse(readFileSync(join(directory,file),'utf8')));
 assertCodeqlRelease(reports);
 console.log('Complete CodeQL results contain no High or Critical findings.');
}
