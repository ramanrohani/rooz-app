import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {database} from './helpers/d1.mjs';

// The SQLite fixture does not enforce D1's per-statement parameter limit.
function measureBindings(db) {
  const counts = [];
  return {
    counts,
    DB: {
      ...db,
      prepare(query) {
        const statement = db.prepare(query);
        return {
          ...statement,
          bind(...values) {
            assert.ok(values.length <= 100, 'D1 statement within parameter budget');
            counts.push(values.length);
            return statement.bind(...values);
          },
        };
      },
    },
  };
}

test('goals dashboard and refresh use constant SQL bindings for personal and shared plans', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'rooz-goal-budget-'));
  const {sql, db} = database();
  t.after(() => {
    sql.close();
    rmSync(dir, {recursive: true, force: true});
  });
  const outfile = join(dir, 'api.mjs');
  await build({
    stdin: {
      contents: "export {goalsRequest} from './lib/multiuser-goals'; export {digest,sessionCookie} from './lib/multiuser-auth';",
      resolveDir: process.cwd(),
    },
    bundle: true, platform: 'node', format: 'esm', outfile,
  });
  const {goalsRequest, digest, sessionCookie} = await import(pathToFileURL(outfile));
  sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES('pair','couple')").run();
  for (const id of ['a', 'b']) {
    sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)')
      .run(id, id + '@test.example', id, 'unused');
    sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(id);
    sql.prepare("INSERT INTO mu_members VALUES(?,?,'solo'),(?,'pair','couple')").run(id, id, id);
  }
  const token = 'a'.repeat(64);
  sql.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').run(await digest(token), 'a', Date.now() + 60000);
  const {DB, counts} = measureBindings(db);
  async function dashboard(refresh) {
    const req = new Request('https://test.example/api/goals', {
      headers: {Cookie: sessionCookie + '=' + token, Origin: 'https://test.example'},
      ...(refresh ? {method: 'POST', body: JSON.stringify({action: 'refresh_schedule'})} : {}),
    });
    counts.length = 0;
    const response = await goalsRequest(req, {DB, AUTH_MODE: 'multiuser', APP_ENV: 'staging'});
    assert.equal(response.status, 200);
    return {data: await response.json(), bindings: [...counts]};
  }
  const addGoal = sql.prepare(`INSERT INTO mu_goals
    (id,owner_id,space_id,title,target,start_date,deadline,period,session_minutes,mode,created_at,updated_at)
    VALUES(?,?,?,'Synthetic',60,'2020-01-01','2020-01-31','monthly',30,'manual',0,0)`);
  const addSession = sql.prepare(`INSERT INTO mu_goal_sessions
    (id,goal_id,date,start,end,status,source,created_by,created_at)
    VALUES(?,?,'2020-01-10','11:00','11:30','scheduled','manual',?,0)`);
  const addProgress = sql.prepare(`INSERT INTO mu_goal_progress
    (id,goal_id,user_id,amount,occurred_at,created_at) VALUES(?,?,?,15,0,0)`);
  function addPlan(id, owner, space) {
    addGoal.run(id, owner, space);
    addSession.run('session-' + id, id, owner);
    addProgress.run('progress-' + id, id, owner);
  }
  assert.deepEqual((await dashboard(false)).data.goals, []);
  addPlan('first', 'a', 'a');
  const initialRead = await dashboard(false);
  const initialRefresh = await dashboard(true);
  for (let i = 1; i < 100; i++) addPlan('own-' + i, 'a', 'a');
  for (let i = 0; i < 99; i++) addPlan('shared-' + i, 'b', 'pair');
  addPlan('partner-private', 'b', 'b');

  const read = await dashboard(false);
  const refreshed = await dashboard(true);
  assert.deepEqual(read.bindings, initialRead.bindings);
  assert.deepEqual(refreshed.bindings, initialRefresh.bindings);
  for (const {data} of [read, refreshed]) {
    assert.equal(data.goals.length, 199);
    assert.equal(data.sessions.length, 199);
    assert.equal(data.progress.length, 199);
    assert.ok(data.goals.every(g => g.completed === 15 && g.id !== 'partner-private'));
    assert.ok(data.sessions.every(s => s.goal_id !== 'partner-private'));
    assert.ok(data.progress.every(p => p.goal_id !== 'partner-private'));
  }
  const missed = sql.prepare("SELECT COUNT(*) AS n FROM mu_goal_sessions WHERE status='missed'");
  assert.equal(missed.get().n, 100, 'only owned sessions are marked missed');
  assert.equal(sql.prepare("SELECT count(*) AS n FROM mu_goal_sessions WHERE created_by='b' AND status='scheduled'").get().n, 100);
  await dashboard(true);
  assert.equal(missed.get().n, 100);
  assert.equal(sql.prepare("SELECT MAX(revision) AS revision FROM mu_goal_sessions").get().revision, 2);
});
