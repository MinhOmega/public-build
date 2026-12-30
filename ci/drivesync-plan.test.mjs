// Runs the plan step of drivesync-check.yml as written, with made-up inputs.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const flow = JSON.parse(execFileSync('yq', ['-o=json', '.', '.github/workflows/drivesync-check.yml'], { encoding: 'utf8' }));
const step = flow.jobs.plan.steps.find((s) => s.id === 'plan');
const SHA = 'a'.repeat(40);
function plan(inputs) {
  const dir = mkdtempSync(join(tmpdir(), 'plan-')), out = join(dir, 'out'), event = join(dir, 'event.json');
  writeFileSync(out, ''); writeFileSync(event, JSON.stringify({ inputs }));
  const r = spawnSync('bash', ['-e', '-c', step.run], { encoding: 'utf8', env: { PATH: process.env.PATH, GITHUB_OUTPUT: out, GITHUB_EVENT_PATH: event } });
  return { ...r, jobs: JSON.parse(readFileSync(out, 'utf8').match(/^jobs=(.*)$/m)?.[1] ?? '[]').map((j) => j.id) };
}
test('every offered choice plans exactly its groups', () => {
  for (const groups of flow.on.workflow_dispatch.inputs.groups.options) {
    const r = plan({ sha: SHA, groups, request: '0123456789abcdef' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const want = groups === 'all' ? ['types', 'unit', 'e2e', 'consumer'] : groups.split(',');
    assert.deepEqual([...new Set(r.jobs.map((id) => id.split('-')[0]))], want);
  }
  assert.equal(plan({ sha: SHA, groups: 'all', request: '' }).jobs.length, 17);
});
test('a bad value stops the run and is not printed', () => {
  for (const inputs of [{ sha: SHA, groups: 'types,private-name' }, { sha: SHA, groups: 'private-name' }, { sha: SHA, groups: '' }, { sha: 'private-name', groups: 'all' }, { sha: SHA, groups: 'all', request: 'private-name' }]) {
    const r = plan(inputs);
    assert.equal(r.status, 1);
    assert.deepEqual(r.jobs, []);
    assert.ok(!(r.stdout + r.stderr).includes('private-name'));
  }
  assert.ok(!('env' in step), 'env is printed before the script runs');
});
