import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import test from 'node:test';

test('application forms use Roozama date and time controls',()=>{
 const offenders=[];
 for(const root of ['app','lib','public']){
  for(const entry of readdirSync(root,{recursive:true,withFileTypes:true})){
   if(!entry.isFile()||!/[.](?:[jt]sx?|html)$/.test(entry.name))continue;
   const path=join(entry.parentPath,entry.name);
   const source=readFileSync(path,'utf8');
   if(/\btype\s*:\s*["'](?:date|time|datetime-local|month|week)["']/.test(source)||/<input\b(?:(?!\/>|<input)[\s\S])*?\btype\s*=\s*\{?\s*["'](?:date|time|datetime-local|month|week)["']/i.test(source))offenders.push(path);
  }
 }
 assert.deepEqual(offenders,[]);
});
import {importTestBundle} from './helpers/coverage.mjs';
const {calendarMonth,key,parse}=await importTestBundle("export {calendarMonth} from './lib/picker-calendar';export {key,parse} from './lib/calendar'");
test('calendar navigation spans leap and common Esfand and Gregorian February',()=>{
 for(const [input,offset,calendar,expected] of [
  ['2025-03-20',1,'persian','2025-03-21'],
  ['2025-03-21',-1,'persian','2025-02-19'],
  ['2024-03-19',1,'persian','2024-03-20'],
  ['2024-02-29',1,'gregory','2024-03-01'],
  ['2023-02-28',1,'gregory','2023-03-01'],
  ['2024-01-31',-1,'gregory','2023-12-01']
 ])assert.equal(key(calendarMonth(parse(input),offset,calendar)),expected);
});
