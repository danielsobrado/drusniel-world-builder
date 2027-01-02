/**
 * Runs plan.mjs against one frozen commit, keeps every result, and writes summary.md after each run.
 *   node night-run/night.mjs <full sha> [--trial | --list | --summary]
 * Start it again with the same commit to go on where it stopped. An empty file STOP in the results folder ends it.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { correctScripts } from './corrections.mjs';
import { createGpuWatch } from './gpuWatch.mjs';
import { nightPlan, trialPlan } from './plan-repeat.mjs';
import { createServer, endProcess, freePort, url } from './server.mjs';
import { compare, judge } from './verdict.mjs';

const STOP_AT = process.env.NIGHT_RUN_STOP ?? '2027-01-02T04:15:00Z';
const RECORD_SECONDS = 20, RUN_MINUTES = 10, MISSES_SHOWN = 10, FAULTS_SHOWN = 20, FAULT_LETTERS = 200, REST_SECONDS = 2, TRIES = 2;
const [sha, mode] = process.argv.slice(2);
if (!/^[0-9a-f]{40}$/.test(sha ?? '')) throw new Error('Give the full commit id first.');
/** Through a file: on Windows a script that ends at once can lose what it wrote to a pipe. */
function flickerScenes() {
  const script = 'scripts/run-flicker-qa.mjs', listed = 'tmp/flicker-scenes.txt';
  if (!fs.existsSync(script)) return 0;
  fs.mkdirSync('tmp', { recursive: true });
  const file = fs.openSync(listed, 'w');
  spawnSync(process.execPath, [script, '--list'], { stdio: ['ignore', file, 'ignore'], windowsHide: true });
  fs.closeSync(file);
  return Math.max(1, fs.readFileSync(listed, 'utf8').split(/\r?\n/).filter(Boolean).length);
}
const trial = mode === '--trial', out = `tmp/pc-run/${sha.slice(0, 8)}${trial ? '-trial' : '-repeat'}`;
const place = { url, out, flicker: flickerScenes() };
const jobs = (trial ? trialPlan : nightPlan)(place);
const ordersOf = (job) => (job.args ? 'S' : job.order);
const total = jobs.reduce((sum, job) => sum + ordersOf(job).length, 0);

if (mode === '--list') {
  for (const job of jobs) console.log([job.id, job.judge, ordersOf(job), job.args?.join(' ') ?? `${job.route} | A ?${job.a} | B ?${job.b}`].join(' | '));
  console.log(`${jobs.length} comparisons, ${total} runs`);
  process.exit();
}

fs.mkdirSync(out, { recursive: true });
const end = new Date(STOP_AT);
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const stateFile = `${out}/state.json`, state = readJson(stateFile) ?? {};
const sleep = (seconds) => new Promise((resolve) => { setTimeout(resolve, seconds * 1000); });
const clock = (date = new Date()) => date.toLocaleString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });

const stop = (child) => { if (child && child.exitCode === null && !child.signalCode) endProcess(child.pid); };
function start(args, log) {
  const file = fs.openSync(log, 'a');
  const child = spawn(process.execPath, args, { stdio: ['ignore', file, file], windowsHide: true, detached: process.platform !== 'win32' });
  fs.closeSync(file);
  return child;
}
let current = null;
const server = createServer(sha, (args) => start(args, `${out}/server.log`));
function run(args, minutes, log) {
  return new Promise((resolve) => {
    current = start(args, log);
    const limit = setTimeout(() => stop(current), minutes * 60_000);
    current.on('error', () => resolve(-1));
    current.on('exit', (code) => { clearTimeout(limit); resolve(code ?? -1); });
  });
}
const COUNTERS = /^(gpu(Detail|Street|Wall)|meadow(Gpu|Rank)|forestGpu|terrainArray|streetVisibleB|swashC|coastalSwashC|lab[CQ]|distantBird)/;
const sumOf = (counters, pattern) => Object.entries(counters).reduce((sum, [key, value]) => (pattern.test(key) ? sum + value : sum), 0);
/** What one report says, as plain numbers, and why it may not count. */
function measure(report) {
  const { summary: { dt, hitchCount }, counters = {}, renderSubmissionCpu: submit, gpuRender: gpu, capture, scenario, derivedCache, transferAudit } = report;
  const cache = derivedCache?.metrics?.totals, problems = capture?.browserErrors;
  const measures = {
    p50: dt.p50Ms, p95: dt.p95Ms, p99: dt.p99Ms, longest: dt.maxMs, hitches: hitchCount, submit50: submit?.p50Ms, submit95: submit?.p95Ms,
    processor95: report.cpuUpdate?.p95Ms, gpu50: gpu?.total?.p50Ms, gpu95: gpu?.total?.p95Ms, compute50: gpu?.compute?.total?.p50Ms,
    settle: scenario?.settle?.waitedSeconds, return50: report.revisit?.summary?.dt?.p50Ms, return95: report.revisit?.summary?.dt?.p95Ms,
    latePipelines: sumOf(counters, /^renderPipelinesSyncGameplay$/),
    cacheDropped: cache?.writeBackpressureDrops, cacheSaved: cache?.drainedWrites, cacheHits: cache?.persistentHits, cacheGenerateMs: cache?.generateMs,
    ...Object.fromEntries(Object.entries(counters).filter(([key]) => COUNTERS.test(key))),
  };
  return {
    measures: Object.fromEntries(Object.entries(measures).filter(([, value]) => Number.isFinite(value))),
    audit: transferAudit && { ...transferAudit, callers: undefined },
    misses: Object.entries(counters).filter(([key]) => key.startsWith('renderPipelineMiss:')),
    errors: problems?.count ? `${problems.count} times ${Object.keys(problems.byMessage)[0]}`.slice(0, 300) : '',
    messages: Object.keys(problems?.byMessage ?? {}),
    bad: capture?.focus?.passed === false ? 'another window had the focus' : scenario?.settle?.settled === false ? 'the world did not finish loading' : '',
  };
}

const runsOf = (job) => [...ordersOf(job)].map((arm, index) => ({ arm, index, ...state[`${job.id}/${index}`] })).filter((entry) => entry.code !== undefined);
const folderOf = ({ id }) => ({
  read: (file) => readJson(`${out}/${id}/${file}`),
  pictures: () => (fs.existsSync(`${out}/${id}`) ? fs.readdirSync(`${out}/${id}`).filter((file) => /\.(png|jpe?g)$/.test(file)) : []),
});
function summarise(note) {
  const verdicts = jobs.map((job) => [job, ...judge(job, runsOf(job), folderOf(job))]);
  const done = jobs.reduce((sum, job) => sum + runsOf(job).length, 0), cell = (text) => `${text}`.replaceAll('|', '/').replaceAll('\n', ' ');
  const count = (word) => verdicts.filter(([, verdict]) => verdict === word).length;
  const shared = jobs.flatMap((job) => runsOf(job).filter((entry) => entry.shared).map((entry) => `${job.id} ${entry.index}`));
  const lines = [
    `# ${trial ? 'Trial' : 'Night run'}, game at ${sha.slice(0, 8)}`, '',
    `${note} Written ${clock()} in Dubai, ${done} of ${total} runs.`, '',
    `**${count('PASS')} pass, ${count('FAIL')} fail, ${count('CHECK')} to look at, ${count('SAYS NOTHING')} say nothing, ${count('NOT RUN')} not run.**`, '',
    ...(shared.length ? [`**Something else used the graphics card during ${shared.length} runs, so distrust them:** ${shared.slice(0, FAULTS_SHOWN).join(', ')}.`, ''] : []),
    'PASS: keep it on. FAIL: turn it off until mended. CHECK: no harm proven, no gain either, or one number to look at.',
    'SAYS NOTHING: the runs vary too much, failed, or the switch was not at work. "off" is without the switch, "on" the game as it is;',
    '"noise" is how far runs of the same kind lie apart, and a smaller difference proves nothing.',
    'Item 107 alone compares the castles as they are (off) with the library\'s (on), which are not in the game yet.', '',
    '| Item | Comparison | Verdict | Why |', '|---|---|---|---|',
    ...verdicts.filter(([job]) => job.judge !== 'none').map(([job, verdict, why]) => `| ${job.item ?? ''} | ${job.id} | ${verdict} | ${cell(why)} |`), '',
  ];
  const misses = new Map();
  for (const job of jobs) for (const entry of runsOf(job)) for (const [key, value] of entry.misses ?? []) if (entry.arm === 'B') misses.set(key, Math.max(misses.get(key) ?? 0, value));
  if (misses.size) lines.push('## Shaders compiled while playing (item 42), most in one run', '', ...[...misses].sort((x, y) => y[1] - x[1]).slice(0, MISSES_SHOWN).map(([key, value]) => `- ${key}: ${value}`), '');
  const numbers = ['# Every number', ''];
  numbers.push('| Comparison | Measure | Off | On | Difference | Noise |', '|---|---|---|---|---|---|');
  const short = (value) => (Number.isFinite(value) ? +value.toFixed(2) : '-');
  for (const job of jobs.filter((each) => !each.args)) {
    const good = runsOf(job).filter((entry) => !entry.bad && entry.measures);
    for (const key of new Set(good.flatMap((entry) => Object.keys(entry.measures)))) {
      const { a, b, change, noise } = compare(good, key);
      numbers.push(`| ${job.id} | ${key} | ${[a, b, change, noise].map(short).join(' | ')} |`);
    }
  }
  const faults = jobs.flatMap((job) => runsOf(job).filter((entry) => entry.code || entry.bad || entry.errors)
    .map((entry) => `- ${job.id} run ${entry.index} (${entry.arm}): exit ${entry.code}. ${cell([entry.bad, entry.errors].filter(Boolean).join('. ')).slice(0, FAULT_LETTERS)}`));
  if (faults.length) lines.push(`## Runs with a fault: ${faults.length}`, '', ...faults.slice(0, FAULTS_SHOWN));
  fs.writeFileSync(`${out}/numbers.md`, `${numbers.join('\n')}\n`);
  fs.writeFileSync(`${out}/summary.md`, `${lines.join('\n')}\n`);
}
if (mode === '--summary') { summarise('Written again.'); process.exit(); }

const card = createGpuWatch({ say: (line) => console.log(line) });
async function oneRun(job, index, again) {
  const arm = ordersOf(job)[index], file = `${out}/${job.id}-${index}${arm}${again ? '-again' : ''}`;
  let shared = await card.untilFree();
  if (job.args) return { code: await run(job.args, trial ? job.minutes : Math.min(job.minutes, (end - Date.now()) / 60_000), `${file}.log`), shared: await card.busy() || shared };
  const query = arm === 'A' ? job.a : job.b, args = ['scripts/run-perf-qa.mjs', '--headed', '--settle', '--duration', `${RECORD_SECONDS}`,
    '--url', `${job.changed?.includes(arm) ? 'http://127.0.0.1:5273/' : url}?${query}`, '--out', `${file}.json`, '--qa', ...job.route.split(' '), ...(job.extra ?? [])];
  if (job.gpu) args.push('--gpuTimings', '1', '--gpuTimingBurst', `${job.gpu}`);
  if (job.keep) args.push('--user-data-dir', `${out}/profile-${job.id}-${job.keep === 'pair' ? index >> 1 : arm}`);
  const code = await run(args, RUN_MINUTES, `${file}.log`), report = readJson(`${file}.json`);
  shared = await card.busy() || shared;
  const result = { code, shared, ...(report?.summary ? measure(report) : { bad: 'no report, see its log' }) };
  // Left out while there is time to do it again; later it counts, and the summary says so.
  return shared && card.patient && !result.bad ? { ...result, bad: 'something else used the graphics card' } : result;
}

async function main() {
  let count = 0;
  for (const line of correctScripts()) console.log(line);
  if (!await freePort()) return 'Stopped: another game server uses the port.';
  for (const job of jobs) {
    for (let index = 0; index < ordersOf(job).length; index++) {
      count++;
      const key = `${job.id}/${index}`;
      for (let attempt = 0; attempt < TRIES && (!state[key] || state[key].bad); attempt++) {
        if (new Date() > end) return 'Stopped at the set time.';
        if (fs.existsSync(`${out}/STOP`)) return 'Stopped by the STOP file.';
        await server.keep();
        console.log(`${count}/${total}  ${job.id} ${ordersOf(job)[index]}${attempt ? ' (again)' : ''}`);
        state[key] = await oneRun(job, index, attempt > 0);
        if (state[key].bad) console.log(`    does not count: ${state[key].bad}`);
        fs.writeFileSync(stateFile, JSON.stringify(state));
        summarise('Still running.');
        await sleep(REST_SECONDS);
      }
    }
  }
  return 'Finished.';
}
let note = 'Stopped by a fault.';
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stop(current); server.stop(); process.exit(1); });
try { note = await main(); } catch (error) { note = `Stopped: ${error.message}.`; process.exitCode = 1; } finally { server.stop(); }
summarise(note);
console.log(`${note} The one file to send:`);
console.log(path.resolve(out, 'summary.md'));
