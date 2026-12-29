// Isolation rules between projects that share this repository. An environment is limited by branch, not
// by workflow file, so any workflow on main could name any environment: this check is what stops that.
// Needs yq (preinstalled on GitHub's Ubuntu runners). `node ci/verify.mjs [root]`.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? '.', dir = join(root, '.github/workflows');
const allowed = JSON.parse(readFileSync(join(root, 'ci/environments.json'), 'utf8'));
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort();
const errors = [];
const SHARED = ['self-test.yml'];
const secretsIn = (value) => {
  const text = JSON.stringify(value ?? null);
  // Every use must be the plain `secrets.NAME` form, so none can hide behind an index or toJSON().
  const names = [...text.matchAll(/\bsecrets\.([A-Za-z_]\w*)/g)].map((m) => m[1]);
  return { names, odd: (text.match(/\bsecrets\b/g) ?? []).length !== names.length };
};

for (const file of files) {
  const bad = (message) => errors.push(`${file}: ${message}`);
  const flow = JSON.parse(execFileSync('yq', ['-o=json', '.', join(dir, file)], { encoding: 'utf8' }));
  const rules = allowed[file];
  if (!rules) { bad('not listed in ci/environments.json'); continue; }
  const triggers = typeof flow.on === 'string' ? [flow.on] : Array.isArray(flow.on) ? flow.on : Object.keys(flow.on ?? {});
  // Nothing outside the owner's own pushes and dispatches may start a run.
  const allowedTriggers = SHARED.includes(file) ? ['push', 'workflow_dispatch'] : ['workflow_dispatch', 'repository_dispatch', 'schedule'];
  for (const t of triggers) if (!allowedTriggers.includes(t)) bad(`trigger ${t} is not allowed`);
  if (!flow.permissions || typeof flow.permissions !== 'object') bad('needs an explicit top-level permissions map');

  const project = file.split('-')[0];
  if (!SHARED.includes(file)) {
    if (!String(flow.name).startsWith(`${project}-`)) bad(`workflow name must start with "${project}-"`);
    const group = flow.concurrency?.group ?? flow.concurrency;
    if (!String(group).startsWith(`${project}-`)) bad(`concurrency group must start with "${project}-"`);
  }

  const { jobs = {}, ...outside } = flow;
  const top = secretsIn(outside);
  if (top.names.length || top.odd) bad('secrets may only be used inside a job');
  for (const [id, job] of Object.entries(jobs)) {
    const env = typeof job.environment === 'object' ? job.environment?.name : job.environment;
    if (env && !(env in rules)) bad(`job ${id}: environment "${env}" is not allowed here`);
    if (env && !SHARED.includes(file) && !env.startsWith(`${project}-`)) bad(`job ${id}: environment "${env}" belongs to another project`);
    const { names, odd } = secretsIn(job);
    if (odd || job.secrets) bad(`job ${id}: use secrets only as secrets.NAME`);
    for (const name of new Set(names)) {
      if (name === 'GITHUB_TOKEN') continue;
      if (!env || !rules[env]?.includes(name)) bad(`job ${id}: secret ${name} is not allowed in environment "${env ?? 'none'}"`);
    }
    for (const step of [job, ...(job.steps ?? [])]) {
      if (step.uses && !step.uses.startsWith('./') && !/@[0-9a-f]{40}$/.test(step.uses)) bad(`job ${id}: ${step.uses} is not pinned to a commit`);
      if (/^actions\/cache(\/|@)/.test(step.uses ?? '')) bad(`job ${id}: no Actions cache, it would be readable by other workflows`);
      if (/^actions\/upload-artifact@/.test(step.uses ?? '')) {
        if (!(Number(step.with?.['retention-days']) <= 3)) bad(`job ${id}: artifacts are kept 3 days at most`);
        if (!/^\S+\.sealed$/.test(String(step.with?.path ?? ''))) bad(`job ${id}: only one encrypted .sealed file may be uploaded`);
      }
    }
  }
}
for (const file of Object.keys(allowed)) if (!files.includes(file)) errors.push(`ci/environments.json lists ${file}, which does not exist`);
for (const e of errors) console.error(e);
console.log(`${files.length} workflows, ${errors.length} problems`);
process.exit(errors.length ? 1 : 0);
