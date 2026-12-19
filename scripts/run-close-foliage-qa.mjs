import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { load } from 'js-yaml';
import { CLOSE_GROUPS, parseCloseFoliage } from '../src/editor/stylized/forest/closeFoliageSettings.js';
import { findAcceptanceMachine } from './lib/vegetation-response/machines.mjs';
import { checkSnapshot } from './lib/close-foliage/scoring.mjs';

const strings = ['base','url','machine','suite','out','case','prefix','omit'];
const { values: options } = parseArgs({ options: {
  ...Object.fromEntries(strings.map(key => [key, { type: 'string' }])),
  'validate-only': { type: 'boolean' },
} });
const yaml = async file => load(await readFile(file, 'utf8'));
const cfg = await yaml('config/qa/close-foliage.yaml');
const manifest = await yaml('config/qa/vegetation-response.yaml');
const settings = parseCloseFoliage((await yaml('editor.config.yaml')).stylizedSurface.closeFoliage);
const job = manifest.jobs.find(j => j.suite === 'perf');
const cases = [...Object.keys(cfg.cases), ...Object.keys(cfg.motion), ...job.routes.map(r => r.pose)];
const fixtures = JSON.parse(await readFile('scripts/fixtures/environment-look-shots.json','utf8')).poses;
const poses = [...Object.values(cfg.cases).map(s => s.pose), ...Object.values(cfg.motion).flatMap(s => s.poses)];
if (!settings || cfg.schema !== 1 || new Set(cases).size !== cases.length || poses.some(p => !fixtures.some(f => f.id === p))) {
  throw new Error('Invalid close foliage job or missing pose');
}
if (options['validate-only']) {
  console.log(JSON.stringify({ cases, poses, groups: CLOSE_GROUPS, native: false }));
} else {
  if (!['integrated','isolate'].includes(options.suite) || !options.base || !options.url || !options.out) {
    throw new Error('Specify --suite integrated|isolate --base URL --url URL --machine ID --out NEW_DIRECTORY');
  }
  const isolated = options.suite === 'isolate';
  const selectors = Number(options.prefix !== undefined) + Number(options.omit !== undefined);
  if ((isolated ? selectors !== 1 || !cases.includes(options.case) : selectors || options.case)
    || (options.prefix !== undefined && !/^[0-6]$/.test(options.prefix))
    || (options.omit !== undefined && !CLOSE_GROUPS.includes(options.omit))) throw new Error('Invalid isolation case or selector');
  await run();
}

async function snapshot(origin) {
  const url = new URL('/__worldVisualSource', origin);
  if (!['127.0.0.1','localhost'].includes(url.hostname)) throw new Error('Local snapshot required');
  const response = await fetch(url);
  if (!response.ok) throw new Error('Missing source metadata');
  return response.json();
}

async function run() {
  const machine = findAcceptanceMachine(manifest, options.machine);
  const a = await snapshot(options.base), b = await snapshot(options.url);
  checkSnapshot(a,b);
  if (a.sourceSha === b.sourceSha && options.suite === 'integrated') throw new Error('Identical release revisions');
  const candidate = new URL(options.url);
  if (options.prefix !== undefined) candidate.searchParams.set('closeFoliage',options.prefix);
  if (options.omit) candidate.searchParams.set('closeFoliageOmit',options.omit);
  const sides = { A: options.base, B: candidate.href };
  await mkdir(path.dirname(options.out), { recursive: true });
  await mkdir(options.out);
  const report = { options, base: a.sourceSha, candidate: b.sourceSha, snapshots: [a.sha256,b.sha256], machine,
    errors: [], adapters: {}, shots: [], seams: {}, commands: [], timing: [], motion: [], status: 'INCOMPLETE' };
  const save = () => writeFile(path.join(options.out, 'summary.json'), JSON.stringify(report,null,2));
  await save();
  try {
    const { collectClips, collectTimings } = await import('./lib/close-foliage/campaign.mjs');
    const context = { cfg, manifest, job, options, machine, sides, report, save };
    if (!options.case || Object.hasOwn(cfg.cases,options.case)) {
      const { capturePair } = await import('./lib/close-foliage/visual.mjs');
      const { width, height } = manifest.capture.viewport;
      await capturePair({ ...context, options: { ...options, viewport: { width,height } } });
      if (!report.shots.length) report.errors.push('No visual evidence');
      if (!options.case) {
        const effects = report.adapters.B?.controls?.effects;
        for (const group of CLOSE_GROUPS) if (!effects?.[group]) report.errors.push('Inactive ' + group);
        for (const tier of Object.keys(settings.tiers)) {
          if (!report.shots.some(s => s.side === 'B' && s.stats?.published[tier] > 0)) report.errors.push('No published ' + tier);
        }
        if (report.shots.some(s => s.side === 'B' && s.stats?.errors)) report.errors.push('Detail fallback errors');
      }
      await save();
    }
    await collectClips(context);
    await collectTimings(context);
    if (a.sha256 !== (await snapshot(options.base)).sha256 || b.sha256 !== (await snapshot(options.url)).sha256) {
      report.errors.push('Snapshot changed');
    }
    report.status = report.errors.length ? 'FAILED' : options.case ? 'LOCATOR_ONLY' : 'REVIEW_REQUIRED';
  } catch (error) {
    report.errors.push(error.message);
    report.status = 'BLOCKED';
    throw error;
  } finally { await save(); }
  if (report.errors.length) process.exitCode = 1;
}
