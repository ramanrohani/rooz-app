import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const repository = 'ramanrohani/rooz-app';
const branch = 'feature/multiuser-staging';
const workflows = ['ci.yml', 'codeql.yml', 'sonarcloud.yml'];

export function assertReleaseContext(env, checkedOutSha, currentSha) {
  if (env.GITHUB_REPOSITORY !== repository || env.GITHUB_REF !== `refs/heads/${branch}` || env.GITHUB_EVENT_NAME !== 'workflow_dispatch') {
    throw new Error('Only manual deployment from the approved staging branch is allowed');
  }
  if (!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA ?? '') || checkedOutSha !== env.GITHUB_SHA || currentSha !== env.GITHUB_SHA) {
    throw new Error('Staging deployment SHA is missing, mismatched or stale');
  }
}

export function assertLatestRun(runs, sha, workflow) {
  if (!Array.isArray(runs)) throw new Error(`Missing run inventory: ${workflow}`);
  const matching = runs.filter(run => run.head_sha === sha && run.head_branch === branch && run.event === 'push' && run.head_repository?.full_name === repository);
  const latest = matching.sort((a, b) => b.id - a.id)[0];
  if (!latest || latest.status !== 'completed' || latest.conclusion !== 'success') {
    throw new Error(`Missing or unsuccessful latest trusted push check: ${workflow}`);
  }
}

export function assertStagingHealth(body) {
  if (body?.status !== 'ok' || body?.environment !== 'staging') throw new Error('Staging health contract failed');
}

function api(path, args = []) {
  return JSON.parse(execFileSync('gh', ['api', '--method', 'GET', path, ...args], { encoding: 'utf8' }));
}

function verifyRelease() {
  const env = process.env;
  const checkedOutSha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const currentSha = api(`repos/${repository}/git/ref/heads/${branch}`).object?.sha;
  assertReleaseContext(env, checkedOutSha, currentSha);
  for (const workflow of workflows) {
    const result = api(`repos/${repository}/actions/workflows/${workflow}/runs`, ['-f', `head_sha=${env.GITHUB_SHA}`, '-f', `branch=${branch}`, '-f', 'event=push', '-f', 'per_page=100']);
    if (result.total_count > 100) throw new Error(`Too many matching runs to verify safely: ${workflow}`);
    assertLatestRun(result.workflow_runs, env.GITHUB_SHA, workflow);
  }
  console.log('Current staging SHA and mandatory trusted push checks verified');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] === 'health' && process.argv[3]) {
      assertStagingHealth(JSON.parse(readFileSync(process.argv[3], 'utf8')));
      console.log('Staging health contract verified');
    } else if (process.argv.length === 2) verifyRelease();
    else throw new Error('Invalid release verification arguments');
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Release verification failed');
    process.exitCode = 1;
  }
}
