import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { PERF_CHROMIUM_GPU_ARGS, qaBrowserLaunchOptions } from './lib/perf-environment.mjs';

const option = (name, fallback) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback;
const url = new URL('/impostor-compaction-qa.html', option('--url', 'http://127.0.0.1:5174'));
const out = path.resolve(option('--out', 'tmp/impostor-compaction-qa/report.json'));
const timing = process.argv.includes('--timing');
const errors = [];
const browser = await chromium.launch({ headless: false, ...qaBrowserLaunchOptions(), args: [
  ...PERF_CHROMIUM_GPU_ARGS, '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
] });
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const source = { commit: git('rev-parse', 'HEAD'), dirty: git('status', '--porcelain').length > 0, url: url.href };
let report;
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.setDefaultTimeout(600000);
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  await page.goto(url.href);
  await page.waitForFunction(() => !!window.__impostorCompactionQa);
  report = await page.evaluate(options => window.__impostorCompactionQa.run(options), { timing });
} catch (error) {
  report = { pass: false, failure: error.message };
} finally { await browser.close(); }
report.source = source;
report.consoleErrors = errors;
report.pass &&= errors.length === 0 && !source.dirty && git('rev-parse', 'HEAD') === source.commit
  && git('status', '--porcelain').length === 0;
await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, `${JSON.stringify(report, null, 2)}\n`);
console.log(`${report.pass ? 'PASS' : 'FAIL'}: ${out}`);
process.exitCode = report.pass ? 0 : 1;
