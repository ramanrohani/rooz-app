import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {telegramUndoReadinessQuery,assertTelegramUndoReadiness} from '../deployment/staging-telegram-undo.mjs';

const migration='0022_telegram_quick_undo_optional.sql';
const source=readFileSync(new URL('../staging-migrations/'+migration,import.meta.url),'utf8');
function fixture(t){
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 db.exec(`
  CREATE TABLE d1_migrations(name TEXT);
  CREATE TABLE mu_telegram(user_id TEXT,chat_id TEXT);
  CREATE TABLE mu_telegram_drafts(user_id TEXT,editing INTEGER);
  CREATE TABLE mu_gcal_connections(user_id TEXT);
  CREATE TABLE ops_user_state(user_id TEXT,suspended INTEGER);
 `);
 return {db,read:()=>db.prepare(telegramUndoReadinessQuery).all(),applied:()=>db.prepare('INSERT INTO d1_migrations VALUES (?)').run(migration)};
}

test('requires both the exact receipt and all four checked-in definitions on disposable SQLite',t=>{
 const {db,read,applied}=fixture(t);
 assert.throws(()=>assertTelegramUndoReadiness(read()),/not ready/);
 db.exec(source);
 assert.throws(()=>assertTelegramUndoReadiness(read()),/not ready/);
 applied();
 assert.doesNotThrow(()=>assertTelegramUndoReadiness(read()));
 assert.doesNotThrow(()=>assertTelegramUndoReadiness(read().reverse()));
 applied();
 assert.throws(()=>assertTelegramUndoReadiness(read()),/not ready/);
});

test('an absent trigger or malformed metadata is rejected',t=>{
 const {db,read,applied}=fixture(t);
 db.exec(source);
 applied();
 const rows=read();
 for(const invalid of [null,{},rows.slice(1),[rows[0],rows[0],...rows.slice(2)],[
  {...rows[0],applied:'1'},...rows.slice(1),
 ],[{...rows[0],definition:null},...rows.slice(1)],[{...rows[0],tbl_name:'other'},...rows.slice(1)]]){
  assert.throws(()=>assertTelegramUndoReadiness(invalid),/not ready/);
 }
 db.exec('DROP TRIGGER mu_quick_undo_unlink;');
 assert.throws(()=>assertTelegramUndoReadiness(read()),/not ready/);
});

test('a matching name with a different trigger definition is rejected',t=>{
 const {db,read,applied}=fixture(t);
 db.exec(source);
 applied();
 db.exec(`
  DROP TRIGGER mu_quick_undo_unlink;
  CREATE TRIGGER mu_quick_undo_unlink AFTER DELETE ON mu_telegram BEGIN
   SELECT 1;
  END;
 `);
 assert.throws(()=>assertTelegramUndoReadiness(read()),/not ready/);
});
