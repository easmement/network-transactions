#!/usr/bin/env node
// Harness Open Source (harness/harness) helper: set up a repo + secrets + pipeline, push code, run and follow.
//
//   node harness.mjs setup --space my-space --repo my-repo --pipeline build \
//        --config .harness/pipeline.yaml --secret sonar_token=SONAR_TOKEN --secret nvd_api_key=NVD_API_KEY
//   node harness.mjs push  --space my-space --repo my-repo [--branch main]
//   node harness.mjs run   --space my-space --repo my-repo --pipeline build [--branch main]
//
// Auth: HARNESS_TOKEN (personal access token). Secret values are read from the named environment variables
// (on Windows also from the user-level variables). Nothing secret is printed or written to disk.
// Host: HARNESS_URL (default http://localhost:3000). Node 18+ and git on PATH.

import { execFileSync, spawnSync } from 'node:child_process';

const [cmd, ...rest] = process.argv.slice(2);
const opts = { secret: [] };
for (let i = 0; i < rest.length; i++) {
  if (!rest[i].startsWith('--')) continue;
  const key = rest[i].slice(2);
  const val = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : 'true';
  if (key === 'secret') opts.secret.push(val);
  else opts[key] = val;
}

const HOST = (opts.host ?? process.env.HARNESS_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const API = `${HOST}/api/v1`;
const branch = opts.branch ?? currentBranch();

function fail(msg) {
  console.error(`harness: ${msg}`);
  process.exit(1);
}

/** Environment variable, falling back to the Windows user-level variable (new values don't reach running shells). */
function env(name) {
  if (process.env[name]) return process.env[name];
  if (process.platform !== 'win32') return '';
  const r = spawnSync('powershell', ['-NoProfile', '-Command', `[Environment]::GetEnvironmentVariable('${name}','User')`], {
    encoding: 'utf8',
  });
  return (r.stdout ?? '').trim();
}

function currentBranch() {
  try {
    return execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'main';
  }
}

const token = env('HARNESS_TOKEN');
if (!['setup', 'push', 'run'].includes(cmd)) fail('usage: harness.mjs setup|push|run --space S --repo R [--pipeline P] ...');
if (!token) fail('HARNESS_TOKEN is not set (Harness: your user menu -> New token).');
if (!opts.space || !opts.repo) fail('--space and --repo are required.');

const repoRef = encodeURIComponent(`${opts.space}/${opts.repo}`);

async function api(method, path, body, { allow = [] } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok && !allow.includes(res.status)) {
    throw new Error(`${method} ${path} -> ${res.status} ${(await res.text()).slice(0, 300)}`);
  }
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}

async function ensureSpace() {
  const got = await api('GET', `/spaces/${encodeURIComponent(opts.space)}`, undefined, { allow: [404] });
  if (got.status === 200) return console.log(`space    ${opts.space} (exists)`);
  await api('POST', '/spaces', { identifier: opts.space, description: opts.description ?? '', is_public: false });
  console.log(`space    ${opts.space} (created)`);
}

async function ensureRepo() {
  const got = await api('GET', `/repos/${repoRef}`, undefined, { allow: [404] });
  if (got.status === 200) return console.log(`repo     ${opts.space}/${opts.repo} (exists)`);
  await api('POST', '/repos', {
    identifier: opts.repo,
    parent_ref: opts.space,
    default_branch: branch,
    is_public: false,
    description: opts.description ?? '',
  });
  console.log(`repo     ${opts.space}/${opts.repo} (created, empty)`);
}

/** git push to Harness, with the token in an environment-provided http header (not in argv, URL or git config). */
async function push() {
  const user = (await api('GET', '/user')).data;
  const basic = Buffer.from(`${user.uid ?? user.identifier}:${token}`).toString('base64');
  const url = `${HOST}/git/${opts.space}/${opts.repo}.git`;
  const r = spawnSync('git', ['push', url, `HEAD:refs/heads/${branch}`], {
    stdio: 'inherit',
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'http.extraHeader',
      GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`,
    },
  });
  if (r.status !== 0) fail('git push to Harness failed');
  console.log(`pushed   HEAD -> ${opts.space}/${opts.repo}:${branch}`);
}

async function ensureSecrets() {
  for (const spec of opts.secret) {
    const [id, varName] = spec.split('=');
    const value = env(varName);
    if (!value) {
      console.warn(`secret   ${id}: ${varName} is not set - skipped (pipeline steps using it will fail)`);
      continue;
    }
    const ref = encodeURIComponent(`${opts.space}/${id}`);
    const got = await api('GET', `/secrets/${ref}`, undefined, { allow: [404] });
    if (got.status === 200) {
      await api('PATCH', `/secrets/${ref}`, { data: value });
      console.log(`secret   ${id} (updated from ${varName})`);
    } else {
      await api('POST', '/secrets', { identifier: id, space_ref: opts.space, data: value });
      console.log(`secret   ${id} (created from ${varName})`);
    }
  }
}

async function ensurePipeline() {
  const id = opts.pipeline;
  const got = await api('GET', `/repos/${repoRef}/pipelines/${id}`, undefined, { allow: [404] });
  if (got.status === 200) return console.log(`pipeline ${id} (exists, ${got.data.config_path})`);
  await api('POST', `/repos/${repoRef}/pipelines`, {
    identifier: id,
    config_path: opts.config ?? '.harness/pipeline.yaml',
    default_branch: branch,
  });
  console.log(`pipeline ${id} (created, ${opts.config ?? '.harness/pipeline.yaml'})`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = (s) => ['success', 'failure', 'error', 'killed', 'skipped', 'blocked', 'declined'].includes(s);

async function run() {
  const id = opts.pipeline;
  const exec = (await api('POST', `/repos/${repoRef}/pipelines/${id}/executions?branch=${encodeURIComponent(branch)}`))
    .data;
  console.log(`run      #${exec.number} of ${id} on ${branch}: ${HOST}/${opts.space}/${opts.repo}/pipelines/${id}/execution/${exec.number}`);

  const seen = new Map();
  let current = exec;
  const deadline = Date.now() + Number(opts.timeout ?? 60) * 60_000;
  while (!done(current.status)) {
    if (Date.now() > deadline) fail('timed out waiting for the execution');
    await sleep(5000);
    current = (await api('GET', `/repos/${repoRef}/pipelines/${id}/executions/${exec.number}`)).data;
    for (const stage of current.stages ?? []) {
      for (const step of stage.steps ?? []) {
        const key = `${stage.number}/${step.number}`;
        if (seen.get(key) !== step.status) {
          seen.set(key, step.status);
          console.log(`  ${step.status.padEnd(8)} ${stage.name} / ${step.name}`);
        }
      }
    }
  }

  for (const stage of current.stages ?? []) {
    for (const step of stage.steps ?? []) {
      if (['failure', 'error'].includes(step.status)) {
        console.log(`\n--- log: ${stage.name} / ${step.name} (exit ${step.exit_code}) ---`);
        const lines = (await api('GET', `/repos/${repoRef}/pipelines/${id}/executions/${exec.number}/logs/${stage.number}/${step.number}`)).data ?? [];
        lines.slice(-60).forEach((l) => process.stdout.write(l.out ?? ''));
      }
    }
  }
  console.log(`\nresult   ${current.status}`);
  process.exit(current.status === 'success' ? 0 : 2);
}

try {
  if (cmd === 'setup') {
    if (!opts.pipeline) fail('--pipeline is required for setup.');
    await ensureSpace();
    await ensureRepo();
    await push();
    await ensureSecrets();
    await ensurePipeline();
  } else if (cmd === 'push') {
    await push();
  } else {
    if (!opts.pipeline) fail('--pipeline is required for run.');
    await run();
  }
} catch (e) {
  fail(e.message);
}
