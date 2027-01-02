/**
 * Which materials cost the most processor time to draw on a route, and what merging them could save.
 *
 *   npm run qa:draw-census                       serves the game, runs the route of config/qa/draw-census.yaml, prints the ranking
 *   npm run qa:draw-census -- --burg 18          another town
 *   npm run qa:draw-census -- --null-gpu         without a graphics card: draws are counted, times are indicative only
 *   npm run qa:draw-census -- --read <folder>    prints the ranking of runs made before
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { createServer } from 'vite';
import { drawCensusMarkdown } from './lib/draw-census-markdown.mjs';
import { summarizeDrawCensus } from './lib/draw-census.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const settings = yaml.load(fs.readFileSync(path.join(root, 'config/qa/draw-census.yaml'), 'utf8'));
const argument = (name) => {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? null : process.argv[index + 1] ?? null;
};
const nullGpu = process.argv.includes('--null-gpu');

function capture(arm, url, out) {
  const route = Object.entries({ ...settings.route, burg: argument('burg') ?? settings.route.burg })
    .flatMap(([name, value]) => [`--${name}`, String(value)]);
  const args = ['scripts/run-perf-qa.mjs', '--url', url, ...route, '--settle', '--out', out,
    nullGpu ? '--null-gpu' : '--headed', ...(arm === 'counted' ? ['--drawCensus', '1'] : [])];
  return new Promise((resolve, reject) => {
    spawn(process.execPath, args, { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] })
      .once('error', reject)
      .once('exit', code => (code === 0 ? resolve() : reject(new Error(`The ${arm} run ended with code ${code}.`))));
  });
}

async function captureAll(folder) {
  fs.mkdirSync(folder, { recursive: true });
  const server = await createServer({ root, server: { port: settings.port, strictPort: true, hmr: false, watch: null } });
  try {
    await server.listen();
    const url = `http://localhost:${settings.port}`;
    for (const [index, arm] of settings.order.entries()) {
      console.log(`Run ${index + 1} of ${settings.order.length}: ${arm}`);
      await capture(arm, url, path.join(folder, `${index + 1}-${arm}.json`));
    }
  } finally { await server.close(); }
}

const readFolder = argument('read');
const folder = path.resolve(readFolder ?? path.join(root, 'tmp/draw-census', new Date().toISOString().replace(/[:.]/g, '-')));
if (!readFolder) await captureAll(folder);
const reports = fs.readdirSync(folder).filter(name => /^\d+-\w+\.json$/.test(name)).sort()
  .map(name => JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8')));
const counted = reports.filter(report => report.drawCensus);
if (!counted.length) throw new Error(`No counted run in ${folder}.`);
const markdown = drawCensusMarkdown({ settings: settings.report,
  clean: reports.filter(report => !report.drawCensus), counted,
  summaries: counted.map(report => summarizeDrawCensus(report.drawCensus, settings.report)) });
fs.writeFileSync(path.join(folder, 'summary.md'), markdown);
console.log(`${markdown}\nWritten to ${path.join(folder, 'summary.md')}`);
