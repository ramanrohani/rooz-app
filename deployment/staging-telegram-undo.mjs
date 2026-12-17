import {readFileSync} from 'node:fs';

const migration='0022_telegram_quick_undo_optional.sql';
const expectedNames={
 mu_quick_undo_unlink:'mu_telegram',
 mu_quick_undo_relink:'mu_telegram',
 mu_quick_undo_gcal:'mu_gcal_connections',
 mu_quick_undo_suspend:'ops_user_state',
};

export const telegramUndoReadinessQuery=`SELECT
 (SELECT count(*) FROM d1_migrations WHERE name='${migration}') AS applied,
 name,tbl_name,sql AS definition FROM sqlite_master
 WHERE type='trigger' AND name IN (${Object.keys(expectedNames).map(name=>"'"+name+"'").join(',')})`;

const canonical=definition=>definition.trim().replace(/;$/,'').trim().replace(/\s+/g,' ');

export function assertTelegramUndoReadiness(rows){
 const source=readFileSync(new URL('../staging-migrations/'+migration,import.meta.url),'utf8').replace(/\r\n/g,'\n');
 const expected=new Map();
 const rest=source.replace(/^CREATE TRIGGER (\w+) [^\n]+\n[\s\S]*?^END;/gm,(definition,name)=>{
  if(expected.has(name)||!Object.hasOwn(expectedNames,name))throw Error('Unexpected 0022 migration definition.');
  expected.set(name,canonical(definition));
  return '';
 }).replace(/^--.*$/gm,'').trim();
 if(rest||expected.size!==Object.keys(expectedNames).length)throw Error('Cannot verify the 0022 migration manifest.');
 if(!Array.isArray(rows)||rows.length!==expected.size){
  throw Error('Staging Telegram Undo is not ready. Verify the 0022 receipt and all four trigger definitions.');
 }
 for(const row of rows){
  if(row?.applied!==1||!expected.has(row.name)||row.tbl_name!==expectedNames[row.name]||
     typeof row.definition!=='string'||canonical(row.definition)!==expected.get(row.name)){
   throw Error('Staging Telegram Undo is not ready. Verify the 0022 receipt and all four trigger definitions.');
  }
  expected.delete(row.name);
 }
}
