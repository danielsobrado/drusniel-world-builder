#!/usr/bin/env node
/**
 * The timed runs of plan.mjs against one frozen commit, one at a time, with summary.md written after each.
 *   npm run qa:long-runs -- [commit] [--list | --only <id>]
 * The same commit again goes on where it stopped. An empty file STOP in the results folder ends it after the present run.
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { cardBusy, endProcess, sleep, waitForCard, watchProcessor } from './machine.mjs';
import { RUNS } from './plan.mjs';
import { compare, fairRuns, judge } from './verdict.mjs';

const PORT = 5271, URL = `http://127.0.0.1:${PORT}/`, RECORD_SECONDS = 20, RUN_MINUTES = 15, TRIES = 2, READY_TRIES = 90, READY_MS = 2000;
const args = process.argv.slice(2), only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const wanted = args.find((arg, index) => !arg.startsWith('--') && args[index - 1] !== '--only') ?? 'HEAD';
const jobs = RUNS.filter(({ id }) => !only || id === only);
if (!jobs.length) throw new Error(`No run is called ${only}.`);
const total = jobs.reduce((sum, { order }) => sum + order.length, 0);
if (args.includes('--list')) {
  for (const job of jobs) console.log([job.id, job.judge, job.order, job.route, `A ?${job.a}`, `B ?${job.b}`].join(' | '));
  console.log(`${jobs.length} comparisons, ${total} runs`);
  process.exit();
}

const sha = execFileSync('git', ['rev-parse', '--verify', `${wanted}^{commit}`], { encoding: 'utf8' }).trim();
const out = `tmp/long-runs/${sha.slice(0, 8)}`, stateFile = `${out}/state.json`;
fs.mkdirSync(out, { recursive: true });
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const state = readJson(stateFile) ?? {};

let current = null, server = null;
function start(program, log) {
  const file = fs.openSync(log, 'a'), child = spawn(process.execPath, program, { stdio: ['ignore', file, file], windowsHide: true });
  fs.closeSync(file);
  child.on('error', () => {});
  return child;
}
/** The commit being served, 'other' if something else answers, or null. */
async function served() {
  try { return (await (await fetch(`${URL}__worldVisualSource`, { signal: AbortSignal.timeout(5000) })).json()).sourceSha ?? 'other'; }
  catch (error) { return error.cause?.code === 'ECONNREFUSED' ? null : 'other'; }
}
async function keepServer() {
  if (server?.exitCode === null && await served() === sha) return;
  endProcess(server);
  if (await served()) throw new Error(`something else answers on port ${PORT}; close it first`);
  server = start(['scripts/serve-world-visual-snapshot.mjs', sha, `${PORT}`], `${out}/server.log`);
  for (let tries = 0; tries < READY_TRIES && server.exitCode === null; tries++) {
    await sleep(READY_MS);
    if (await served() === sha) return;
  }
  throw new Error(`the game did not start; see ${out}/server.log`);
}

const KEPT = /^(townStreetReadyP95Ms|streamedDrawAtomicOverrunMs|renderPipelinesSyncGameplay|swashCompute\w*|coastalSwash\w*|streetVisibleBlockers)$/;
/** What one report says, as plain numbers, and why it may not count. */
function measure({ summary: { dt, hitchCount }, counters = {}, renderSubmissionCpu: submit, cpuUpdate, gpuRender: gpu, capture, scenario, adapter, transferAudit }) {
  const measures = {
    p50: dt.p50Ms, p95: dt.p95Ms, p99: dt.p99Ms, longest: dt.maxMs, hitches: hitchCount, submit95: submit?.p95Ms, processor95: cpuUpdate?.p95Ms,
    gpu50: gpu?.total?.p50Ms, gpu95: gpu?.total?.p95Ms, settle: scenario?.settle?.waitedSeconds,
    ...Object.fromEntries(Object.entries(counters).filter(([key]) => KEPT.test(key))),
  };
  return {
    measures: Object.fromEntries(Object.entries(measures).filter(([, value]) => Number.isFinite(value))),
    audit: transferAudit && { ...transferAudit, callers: undefined },
    messages: Object.keys(capture?.browserErrors?.byMessage ?? {}),
    adapter: `${adapter?.vendor} ${adapter?.architecture}`,
    bad: adapter?.vendor !== 'nvidia' || adapter.fallback ? `it ran on ${adapter?.vendor} ${adapter?.architecture}`
      : capture?.focus?.passed === false ? 'another window had the focus'
        : scenario?.settle?.settled === false ? 'the world did not finish loading' : '',
  };
}
async function oneRun(job, index, again) {
  const arm = job.order[index], file = `${out}/${job.id}-${index}${arm}${again ? '-again' : ''}`;
  await waitForCard(console.log);
  const program = ['scripts/run-perf-qa.mjs', '--headed', '--settle', '--duration', `${RECORD_SECONDS}`, '--url', `${URL}?${arm === 'A' ? job.a : job.b}`,
    '--out', `${file}.json`, ...(job.gpu ? ['--gpuTimings', '1', '--gpuTimingBurst', `${job.gpu}`] : []), '--qa', ...job.route.split(' ')];
  fs.rmSync(`${file}.json`, { force: true });
  const speedOf = watchProcessor();
  current = start(program, `${file}.log`);
  const limit = setTimeout(() => endProcess(current), RUN_MINUTES * 60_000);
  const code = await new Promise((resolve) => { current.on('exit', (value) => resolve(value ?? -1)); });
  clearTimeout(limit);
  const speed = Math.round(speedOf()), report = readJson(`${file}.json`);
  const result = { code, speed, ...(report?.summary ? measure(report) : { bad: `no report, see ${file}.log` }) };
  return !result.bad && await cardBusy() ? { ...result, bad: 'something else used the graphics card' } : result;
}

const runsOf = (job) => [...job.order].map((arm, index) => ({ arm, index, ...state[`${job.id}/${index}`] })).filter((run) => run.code !== undefined);
function summarise(note) {
  const cell = (text) => `${text}`.replaceAll('|', '/').replaceAll('\n', ' '), short = (value) => (Number.isFinite(value) ? +value.toFixed(2) : '-');
  const every = jobs.flatMap(runsOf), lines = [
    `# Long runs, game at ${sha.slice(0, 8)}`, '', `${note} ${every.length} of ${total} runs. Graphics: ${[...new Set(every.map((run) => run.adapter).filter(Boolean))].join(', ')}.`, '',
    '"Noise" is how far runs of one kind lie apart; a smaller difference proves nothing. Runs with the processor 15 % off its usual speed are left out.', '',
    '| Item | Comparison | Verdict | Why |', '|---|---|---|---|',
    ...jobs.filter(({ judge: kind }) => kind !== 'none').map((job) => { const [verdict, why] = judge(job, runsOf(job)); return `| ${job.item} | ${job.id} | ${verdict} | ${cell(why)} |`; }), '',
    '## Every run', '', '| Run | Processor speed, % | Counts | Fault |', '|---|---|---|---|',
    ...jobs.flatMap((job) => { const all = runsOf(job), fair = new Set(fairRuns(all)); return all.map((run) => `| ${job.id} ${run.index}${run.arm} | ${short(run.speed)} | ${fair.has(run) ? 'yes' : 'no'} | ${cell(run.bad || run.messages?.[0]?.slice(0, 200) || '')} |`); }), '',
    '## Every number', '', '| Comparison | Measure | Without | With | Difference | Noise |', '|---|---|---|---|---|---|',
    ...jobs.flatMap((job) => { const fair = fairRuns(runsOf(job)); return [...new Set(fair.flatMap((run) => Object.keys(run.measures)))].map((key) => { const { a, b, change, noise } = compare(fair, key); return `| ${job.id} | ${key} | ${[a, b, change, noise].map(short).join(' | ')} |`; }); }),
  ];
  fs.writeFileSync(`${out}/summary.md`, `${lines.join('\n')}\n`);
}

async function main() {
  let count = 0;
  for (const job of jobs) {
    for (let index = 0; index < job.order.length; index++) {
      count++;
      const key = `${job.id}/${index}`;
      for (let attempt = 0; attempt < TRIES && (!state[key] || state[key].bad); attempt++) {
        if (fs.existsSync(`${out}/STOP`)) return 'Stopped by the STOP file.';
        await keepServer();
        console.log(`${new Date().toTimeString().slice(0, 5)}  ${count}/${total}  ${job.id} ${job.order[index]}${attempt ? ' (again)' : ''}`);
        state[key] = await oneRun(job, index, attempt > 0);
        if (state[key].bad) console.log(`    does not count: ${state[key].bad}`);
        fs.writeFileSync(stateFile, JSON.stringify(state));
        summarise('Still running.');
      }
    }
  }
  return 'Finished.';
}
const stopAll = () => { endProcess(current); endProcess(server); };
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stopAll(); process.exit(1); });
let note;
try { note = await main(); } catch (error) { note = `Stopped: ${error.message}.`; process.exitCode = 1; } finally { stopAll(); }
summarise(note);
console.log(`${note} Results: ${path.resolve(out, 'summary.md')}`);
