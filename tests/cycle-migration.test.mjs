import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
const dir=mkdtempSync(tmpdir()+'/rooz-migration-');
const db=new DatabaseSync(dir+'/isolated.sqlite');
try {
 for(const name of ['0001_multiuser.sql','0002_signup_wizard.sql','0003_telegram_drafts.sql','0004_period_cycles.sql','0005_private_cycle_journal.sql'])db.exec(readFileSync('staging-migrations/'+name,'utf8'));
 db.exec("INSERT INTO mu_users(id,email,name,password,verified) VALUES('synthetic','migration@example.test','Synthetic','not-a-password',1)");
 db.exec("INSERT INTO mu_period_cycles(id,user_id,start_date,end_date,flow,symptoms,mood,note,created_at) VALUES('old','synthetic','2026-10-01','','medium','[]','','synthetic note',1)");
 const before=db.prepare('SELECT * FROM mu_period_cycles').all();
 db.exec(`VACUUM INTO '${dir}/before.sqlite'`);
 const migration=readFileSync('staging-migrations/0006_cycle_start_only.sql','utf8');
 db.exec('BEGIN');db.exec(migration);db.exec('COMMIT');
 assert.deepEqual(db.prepare('SELECT * FROM mu_period_cycles').all().map(({start_only,...r})=>r),before.map(r=>({...r})));
 assert.equal(db.prepare('SELECT start_only FROM mu_period_cycles').get().start_only,0);
 assert.throws(()=>db.exec("INSERT INTO mu_period_cycles(id,user_id,start_date,end_date,created_at) VALUES('legacy','synthetic','2026-11-01','',2)"),/UNIQUE/);
 db.exec("INSERT INTO mu_period_cycles(id,user_id,start_date,end_date,start_only,created_at) VALUES('new','synthetic','2026-11-01','',1,2),('newer','synthetic','2026-11-23','',1,3)");
 assert.throws(()=>db.exec("INSERT INTO mu_period_cycles(id,user_id,start_date,end_date,start_only,created_at) VALUES('duplicate','synthetic','2026-11-23','',1,3)"),/UNIQUE/);
 assert.throws(()=>db.exec(migration),/duplicate column/);
 assert.equal(db.prepare('SELECT count(*) AS n FROM mu_period_cycles').get().n,3);
 assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
 const restored=new DatabaseSync(dir+'/before.sqlite');
 assert.deepEqual(restored.prepare('SELECT * FROM mu_period_cycles').all(),before);
 assert.equal(restored.prepare('PRAGMA table_info(mu_period_cycles)').all().some(c=>c.name==='start_only'),false);
 restored.close();
 console.log('PASS: isolated SQLite migration 0001-0006; legacy data preserved; both index constraints; raw reapply rejected without data loss; backup recovery verified. Not a remote D1 test.');
} finally {db.close();rmSync(dir,{recursive:true,force:true})}
