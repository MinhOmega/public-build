import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const FILE = '.github/workflows/drivesync-check.yml';
function verify(edit) {
  const root = mkdtempSync(join(tmpdir(), 'verify-'));
  for (const p of ['.github', 'ci']) cpSync(p, join(root, p), { recursive: true });
  const before = readFileSync(join(root, FILE), 'utf8'), after = edit(before);
  if (edit !== same) assert.notEqual(after, before, 'the edit must change the file');
  writeFileSync(join(root, FILE), after);
  const r = spawnSync(process.execPath, ['ci/verify.mjs', root], { encoding: 'utf8' });
  rmSync(root, { recursive: true, force: true });
  return r;
}
const same = (s) => s;
test('the repository as it is passes', () => { const r = verify(same); assert.equal(r.status, 0, r.stderr); });
for (const [name, edit, message] of [
  ['another environment', (s) => s.replace('environment: drivesync-source', 'environment: other-signing'), /environment "other-signing" is not allowed/],
  ['another secret', (s) => s.replace('secrets.SOURCE_DEPLOY_KEY', 'secrets.SIGNING_KEY'), /secret SIGNING_KEY is not allowed/],
  ['a secret without an environment', (s) => s.replace(/ +environment: .*\n/, ''), /SOURCE_DEPLOY_KEY is not allowed in environment "none"/],
  ['all secrets at once', (s) => s.replace('${{ secrets.SOURCE_DEPLOY_KEY }}', '${{ toJSON(secrets) }}'), /only as secrets\.NAME/],
  ['an unpinned action', (s) => s.replace(/(actions\/checkout)@[0-9a-f]{40}/, '$1@v7'), /not pinned/],
  ['pull_request_target', (s) => s.replace('  workflow_dispatch:', '  pull_request_target:\n  workflow_dispatch:'), /trigger pull_request_target is not allowed/],
  ['pull_request', (s) => s.replace('  workflow_dispatch:', '  pull_request:\n  workflow_dispatch:'), /trigger pull_request is not allowed/],
  ['a plain artifact', (s) => s.replace('path: details.sealed', 'path: details.tgz'), /encrypted/],
  ['a long-lived artifact', (s) => s.replace('retention-days: 3', 'retention-days: 30'), /3 days/],
  ['a shared concurrency group', (s) => s.replace('group: drivesync-', 'group: '), /concurrency group/],
]) test(`rejects ${name}`, () => { const r = verify(edit); assert.equal(r.status, 1); assert.match(r.stderr, message); });
