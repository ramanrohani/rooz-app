import test from 'node:test';
import assert from 'node:assert/strict';
import { assertReleaseContext, assertLatestRun, assertStagingHealth } from '../deployment/verify-staging-release.mjs';

const sha = 'a'.repeat(40);
const env = { GITHUB_REPOSITORY: 'ramanrohani/rooz-app', GITHUB_REF: 'refs/heads/feature/multiuser-staging', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_SHA: sha };
const run = { id: 1, head_sha: sha, head_branch: 'feature/multiuser-staging', event: 'push', head_repository: { full_name: 'ramanrohani/rooz-app' }, status: 'completed', conclusion: 'success' };

test('only current manually authorized staging SHA is eligible', () => {
  assert.doesNotThrow(() => assertReleaseContext(env, sha, sha));
  for (const change of [{ GITHUB_REF: 'refs/heads/main' }, { GITHUB_EVENT_NAME: 'workflow_run' }, { GITHUB_REPOSITORY: 'fork/rooz-app' }, { GITHUB_SHA: 'main' }]) {
    assert.throws(() => assertReleaseContext({ ...env, ...change }, sha, sha));
  }
  assert.throws(() => assertReleaseContext(env, 'b'.repeat(40), sha));
  assert.throws(() => assertReleaseContext(env, sha, 'b'.repeat(40)));
});

test('only a successful latest trusted push check for the exact SHA is accepted', () => {
  assert.doesNotThrow(() => assertLatestRun([run], sha, 'ci.yml'));
  for (const change of [{ event: 'pull_request' }, { head_sha: 'b'.repeat(40) }, { head_branch: 'main' }, { head_repository: { full_name: 'fork/rooz-app' } }, { conclusion: 'failure' }, { conclusion: 'skipped' }, { status: 'in_progress' }]) {
    assert.throws(() => assertLatestRun([{ ...run, ...change }], sha, 'ci.yml'));
  }
  assert.throws(() => assertLatestRun([], sha, 'ci.yml'));
  assert.throws(() => assertLatestRun([run, { ...run, id: 2, conclusion: 'failure' }], sha, 'ci.yml'));
  assert.doesNotThrow(() => assertLatestRun([{ ...run, id: 2 }, { ...run, conclusion: 'failure' }], sha, 'ci.yml'));
});

test('health validation matches the real Worker contract and fails closed', () => {
  assert.doesNotThrow(() => assertStagingHealth({ status: 'ok', environment: 'staging' }));
  for (const body of [null, {}, { ok: true }, { status: 'ok', environment: 'production' }, { status: 'error', environment: 'staging' }]) {
    assert.throws(() => assertStagingHealth(body));
  }
});
