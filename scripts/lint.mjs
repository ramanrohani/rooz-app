import {ESLint} from 'eslint';
import {readFileSync} from 'node:fs';
import {relative} from 'node:path';

// PR #2 predates the current lint rules. Keep its debt explicit without an
// unrelated rewrite; fail CI on any increase per file/rule. Strict lint remains
// available through npm run lint:strict. Remove allowances as debt is fixed.
const baseline=JSON.parse(readFileSync(new URL('../eslint-baseline.json',import.meta.url)));
const results=await new ESLint().lintFiles(['.']);
let existing=0,warnings=0,added=0;
for(const result of results){
 const file=relative(process.cwd(),result.filePath).replaceAll('\\','/'),counts={};
 warnings+=result.warningCount;
 for(const message of result.messages){
  if(message.severity!==2)continue;
  const rule=message.ruleId||'fatal',count=counts[rule]=(counts[rule]||0)+1;
  if(count<=(baseline.files[file]?.[rule]||0)){existing++;continue}
  added++;console.error(`${file}:${message.line}:${message.column} ${rule} ${message.message}`);
 }
}
console.log(`Lint: ${added} new errors; ${existing} existing errors allowed by PR #2 baseline; ${warnings} warnings.`);
process.exitCode=added?1:0;
