#!/usr/bin/env node
// Summarize a SonarQube analysis as Markdown.
//
//   SONAR_TOKEN=... node sonar-summary.mjs --report-task target/sonar/report-task.txt [--readme ../README.md]
//   SONAR_TOKEN=... node sonar-summary.mjs --report-task .scannerwork/report-task.txt --readme ../README.md --marker sonar-frontend
//   SONAR_TOKEN=... node sonar-summary.mjs --project my-key [--host http://localhost:9000]
//
// Waits for the Compute Engine task (if --report-task is given), then fetches the quality gate,
// measures and top open issues. Prints Markdown to stdout, or with --readme replaces the block
// between <!-- <marker>:start --> and <!-- <marker>:end --> (marker defaults to "sonar"; use one
// marker per project when a README holds several). Exit code 2 = quality gate failed.

import { readFileSync, writeFileSync } from 'node:fs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') ? true : all[i + 1] ?? true]);
    return acc;
  }, []),
);

const token = process.env.SONAR_TOKEN;
if (!token) fail('SONAR_TOKEN is not set (create a User Token in SonarQube: My Account -> Security).');

let host = args.host ?? process.env.SONAR_HOST_URL ?? 'http://localhost:9000';
let projectKey = args.project;
let ceTaskId;
let dashboardUrl;

if (args['report-task']) {
  const props = Object.fromEntries(
    readFileSync(args['report-task'], 'utf8')
      .split(/\r?\n/)
      .filter((l) => l.includes('='))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
  );
  projectKey ??= props.projectKey;
  host = args.host ?? props.serverUrl ?? host;
  ceTaskId = props.ceTaskId;
  dashboardUrl = props.dashboardUrl;
}
if (!projectKey) fail('Pass --project <key> or --report-task <path>.');
host = host.replace(/\/$/, '');
dashboardUrl ??= `${host}/dashboard?id=${encodeURIComponent(projectKey)}`;

const auth = { Authorization: `Bearer ${token}` };
async function api(path) {
  const res = await fetch(host + path, { headers: auth });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${path}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}
function fail(msg) {
  console.error(`sonar-summary: ${msg}`);
  process.exit(1);
}

// 1. Wait for background processing of the uploaded report
if (ceTaskId) {
  const deadline = Date.now() + 10 * 60_000;
  for (;;) {
    const { task } = await api(`/api/ce/task?id=${encodeURIComponent(ceTaskId)}`);
    if (task.status === 'SUCCESS') break;
    if (['FAILED', 'CANCELED'].includes(task.status)) fail(`Compute Engine task ${task.status}: ${task.errorMessage ?? ''}`);
    if (Date.now() > deadline) fail('Timed out waiting for the Compute Engine task.');
    await new Promise((r) => setTimeout(r, 2000));
  }
}

// 2. Measures (only request metric keys this server knows; legacy vs MQR keys vary by version)
const wanted = [
  'alert_status', 'bugs', 'vulnerabilities', 'security_hotspots', 'code_smells',
  'reliability_rating', 'security_rating', 'sqale_rating', 'security_review_rating',
  'coverage', 'line_coverage', 'branch_coverage', 'tests',
  'duplicated_lines_density', 'ncloc', 'sqale_index', 'cognitive_complexity',
];
const known = new Set();
for (let p = 1; ; p++) {
  const r = await api(`/api/metrics/search?ps=500&p=${p}`);
  r.metrics.forEach((m) => known.add(m.key));
  if (p * 500 >= r.total) break;
}
const keys = wanted.filter((k) => known.has(k));
const { component } = await api(
  `/api/measures/component?component=${encodeURIComponent(projectKey)}&metricKeys=${keys.join(',')}`,
);
const m = Object.fromEntries(component.measures.map((x) => [x.metric, x.value]));

// 3. Quality gate + top issues
const { projectStatus } = await api(`/api/qualitygates/project_status?projectKey=${encodeURIComponent(projectKey)}`);
const issues = await api(
  `/api/issues/search?componentKeys=${encodeURIComponent(projectKey)}&resolved=false&ps=10&s=SEVERITY&asc=false`,
);

// 4. Render
const rating = (v) => (v == null ? 'n/a' : 'ABCDE'[Math.round(Number(v)) - 1] ?? v);
const pct = (v) => (v == null ? 'n/a' : `${Number(v).toFixed(1)}%`);
const num = (v) => (v == null ? 'n/a' : Number(v).toLocaleString('en-US'));
const debt = (min) => {
  if (min == null) return 'n/a';
  const n = Number(min);
  return n < 60 ? `${n} min` : n < 480 ? `${(n / 60).toFixed(1)} h` : `${(n / 480).toFixed(1)} d`;
};
const gate = projectStatus.status === 'OK' ? 'Passed' : projectStatus.status === 'ERROR' ? 'Failed' : projectStatus.status;
const date = new Date().toISOString().slice(0, 10);

const lines = [
  `**Quality gate: ${gate}** (analyzed ${date}; [dashboard](${dashboardUrl}), which needs the local SonarQube server)`,
  '',
  '| Area | Result | Rating |',
  '|---|---|---|',
  `| Reliability | ${num(m.bugs)} bugs | ${rating(m.reliability_rating)} |`,
  `| Security | ${num(m.vulnerabilities)} vulnerabilities | ${rating(m.security_rating)} |`,
  `| Security review | ${num(m.security_hotspots)} hotspots | ${rating(m.security_review_rating)} |`,
  `| Maintainability | ${num(m.code_smells)} code smells, ${debt(m.sqale_index)} debt | ${rating(m.sqale_rating)} |`,
  `| Coverage | ${pct(m.coverage)} (lines ${pct(m.line_coverage)}, branches ${pct(m.branch_coverage)}) | |`,
  `| Duplications | ${pct(m.duplicated_lines_density)} | |`,
  `| Size | ${num(m.ncloc)} lines of code, cognitive complexity ${num(m.cognitive_complexity)} | |`,
];

const failed = (projectStatus.conditions ?? []).filter((c) => c.status === 'ERROR');
if (failed.length) {
  lines.push('', 'Failed gate conditions:', '');
  failed.forEach((c) => lines.push(`- \`${c.metricKey}\`: ${c.actualValue} (threshold ${c.comparator} ${c.errorThreshold})`));
}

if (issues.issues.length) {
  lines.push('', `Top open issues (${num(issues.total ?? issues.paging?.total)} total):`, '');
  lines.push('| Severity | Type | Location | Issue |', '|---|---|---|---|');
  for (const i of issues.issues) {
    const impact = i.impacts?.[0];
    const sev = impact?.severity ?? i.severity ?? '';
    const type = impact?.softwareQuality ?? i.type ?? '';
    const file = i.component.split(':').slice(1).join(':').replace(/\\/g, '/');
    const loc = `\`${file}${i.line ? ':' + i.line : ''}\``;
    lines.push(`| ${sev} | ${type} | ${loc} | ${i.message.replace(/\|/g, '\\|')} |`);
  }
} else {
  lines.push('', 'No open issues.');
}
const markdown = lines.join('\n');

if (args.readme) {
  const marker = typeof args.marker === 'string' ? args.marker : 'sonar';
  const start = `<!-- ${marker}:start -->`;
  const end = `<!-- ${marker}:end -->`;
  const readme = readFileSync(args.readme, 'utf8');
  const a = readme.indexOf(start);
  const b = readme.indexOf(end);
  if (a < 0 || b < a) fail(`${args.readme} has no ${start} ... ${end} block; add one first.`);
  const eol = readme.includes('\r\n') ? '\r\n' : '\n';
  const block = `${start}${eol}${markdown.replace(/\n/g, eol)}${eol}${end}`;
  writeFileSync(args.readme, readme.slice(0, a) + block + readme.slice(b + end.length));
  console.error(`Updated ${args.readme}`);
}
console.log(markdown);
process.exit(projectStatus.status === 'ERROR' ? 2 : 0);
