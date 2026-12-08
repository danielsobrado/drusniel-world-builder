import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import yaml from 'js-yaml';
import { waitForPerfRunLock } from './perf-run-lock.mjs';
import { createBrowserErrorMonitor } from './lib/perf-browser-errors.mjs';
import { resolveStreamingQaConfig, compareStreamingRuns, streamingMemoryTrends } from './lib/world-partition-qa-config.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => {
  const index = process.argv.indexOf('--' + name);
  if (index < 0) return fallback;
  const value = process.argv[index + 1];
  if (!value || value.startsWith('--')) throw new Error('Missing --' + name + ' value.');
  return value;
};
const raw = yaml.load(await readFile(path.resolve(arg('config', path.join(root, 'scripts/fixtures/world-partition-qa.yaml'))), 'utf8'));
const fixtures = JSON.parse(await readFile(path.join(root, 'scripts/fixtures/environment-look-shots.json'), 'utf8'));
const config = resolveStreamingQaConfig(raw, fixtures, {
  runs: Number(arg('runs', raw.runs)), cycles: Number(arg('cycles', raw.cycles)),
  ...(process.argv.includes('--video') ? { flight: { ...raw.flight, recordVideo: true } } : {}),
  rendererPressureMiB: arg('pressure-mib', null) === null ? raw.rendererPressureMiB : Number(arg('pressure-mib')),
});
const output = path.resolve(arg('out', path.join(root, 'tmp/world-partition-qa.json')));
const base = new URL(arg('url', 'http://localhost:5173'));
const mode = arg('partition', 'both');
if (!['both', 'on', 'off'].includes(mode)) throw new Error('Invalid --partition; use both, on or off.');
await mkdir(path.dirname(output), { recursive: true });
await mkdir(path.join(root, 'tmp'), { recursive: true });
const release = await waitForPerfRunLock(path.join(root, 'tmp', `perf-browser-${process.platform}.lock`));
let revision = null;
try { revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(); }
catch (error) { console.warn('Local revision unavailable:', error.message); }
const report = { revision, schemaVersion: 2, visualOnly: config.flight?.recordVideo === true, complete: false, at: new Date().toISOString(), config, runs: [], comparisons: [] };
const save = async () => {
  report.comparisons = report.visualOnly ? [] : compareStreamingRuns(report.runs);
  await writeFile(output, JSON.stringify(report, null, 2));
};
const phaseOptions = { sampleMs: config.sampleMs, timeoutMs: config.phaseTimeoutMs, motion: config.motion };

async function runVariant(run, partition) {
  const result = { run, partition, phases: [], checkFailures: [] };
  report.runs.push(result);
  let browser, monitor, page, video;
  try {
    const url = new URL(base);
    for (const [key, value] of Object.entries({ qaVisual: '1', gpuTimings: '1', regionalResourceBudget: '1',
      qaWorldPartition: partition ? '1' : '0' })) url.searchParams.set(key, value);
    result.url = url.href;
    browser = await chromium.launch({ headless: process.argv.includes('--headless'),
      args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'] });
    page = await browser.newPage({ viewport: config.viewport, deviceScaleFactor: 1,
      ...(report.visualOnly ? { recordVideo: { dir: path.join(path.dirname(output), 'wp-video') } } : {}) });
    video = page.video();
    monitor = createBrowserErrorMonitor(page);
    const boot = Date.now();
    await page.goto(url.href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__worldVisualQa && window.__editor?.worldPartition
      && document.querySelector('.loading-overlay')?.hidden, null, { timeout: config.bootTimeoutMs });
    result.bootMs = Date.now() - boot;
    result.environment = await page.evaluate(async pressureMiB => {
      const e = window.__editor, renderer = e.terrainView.renderer;
      const adapter = renderer.backend?.adapter;
      const info = renderer.backend?.device?.adapterInfo ?? adapter?.info;
      const resources = e.stylizedSurface.regionalResources;
      if (!resources) throw new Error('Regional resource budget did not activate.');
      if (pressureMiB !== null) resources.settings = { ...resources.settings, maxRendererMiB: pressureMiB };
      await window.__worldVisualQa.setLighting({ hour: 12, weather: 'off' });
      return { partition: e.worldPartition.config.enabled, backend: e.terrainView.rendererBackendStatus.mode,
        adapter: info ? { vendor: info.vendor, architecture: info.architecture, device: info.device,
          fallback: info.isFallbackAdapter ?? adapter?.isFallbackAdapter ?? null } : null,
        rendererPressureMiB: resources.settings.maxRendererMiB, recoveryRatio: resources.settings.recoveryRatio,
        userAgent: navigator.userAgent, seed: e.config.world.seed };
    }, config.rendererPressureMiB);
    Object.assign(result.environment, { browserVersion: browser.version(), headless: process.argv.includes('--headless'), platform: process.platform });
    if (result.environment.partition !== partition) throw new Error('Partition A/B override did not apply.');
    if (result.environment.backend !== 'webgpu' || result.environment.adapter?.fallback !== false
        || !(result.environment.adapter.vendor || result.environment.adapter.architecture)) {
      throw new Error('Verified non-fallback WebGPU adapter required.');
    }
    const phase = async (id, kind, options) => {
      console.log(`run ${run} partition=${partition} ${id}`);
      const value = await page.evaluate(async ({ kind, options }) => {
        const { runPartitionQaPhase } = await import('/src/editor/performance/qa/WorldPartitionBrowserProbe.js');
        return runPartitionQaPhase(kind, options);
      }, { kind, options: { ...phaseOptions, ...options } });
      result.phases.push({ id, kind, result: value });
      await save();
      if (value.failure) throw new Error(`${id}: ${value.failure}`);
      if (['motion', 'settle', 'flight'].includes(kind) && !value.frame.frames) result.checkFailures.push(`${id}: no frame samples`);
      if (kind === 'cut' && (!value.after.state.published || !value.after.state.collisionReady)) {
        result.checkFailures.push(`${id}: destination terrain or collision not ready`);
      }
      if (kind === 'entry' && value.after.state.inputBlocked) result.checkFailures.push(`${id}: player input remains blocked`);
      if (kind === 'flight') {
        if (value.outcome.chunks.length < config.flight.minimumChunks
            || value.outcome.renderedSteps !== 2 * config.flight.stepsPerLeg + 1) result.checkFailures.push(id + ': incomplete flight coverage');
        if (value.outcome.eventCounts['terrain-publication-loss']) result.checkFailures.push(id + ': terrain publication lost within the same focus cell');
      }
      if (kind === 'motion' && value.outcome.distance < config.minimumMotionMetres) {
        result.checkFailures.push(`${id}: player did not travel minimum distance`);
      }
    };
    for (const world of config.worlds) {
      if (world.name !== 'procedural') {
        await page.evaluate(name => window.__worldVisualQa.loadWorld(name), world.name);
      }
      for (let cycle = 1; cycle <= config.cycles; cycle++) {
        for (const pose of world.poses) {
          const id = `${world.name}/${cycle}/${pose.id}`;
          await phase(id + '/cut', 'cut', { pose });
          await phase(id + '/entry', 'entry');
          // Measure first play immediately after the real entry gate releases.
          await phase(id + '/motion', 'motion');
          await phase(id + '/settle', 'settle');
        }
        if (config.flight) {
          const pose = { ...world.poses[0], mode: 'fly', heightAboveGround: config.flight.heightAboveGround, pitch: config.flight.pitch };
          const id = `${world.name}/${cycle}/flight`;
          await page.evaluate(async pose => {
            const e = window.__editor;
            const result = await e.cameraCutCoordinator.cut(pose);
            if (result.cancelled) throw new Error('Flight setup cancelled.');
          }, pose);
          await phase(id, 'flight', { pose, flight: config.flight });
        }
        const anchor = `${world.name}/${cycle}/return-anchor`;
        await phase(anchor + '/cut', 'cut', { pose: world.poses[0] });
        await phase(anchor + '/entry', 'entry');
        await phase(anchor + '/settle', 'settle');
      }
    }
    result.motionCoverage = {
      motions: result.phases.filter(phase => phase.kind === 'motion').length,
      chunkCrossingMotions: result.phases.filter(phase => phase.kind === 'motion'
        && phase.result.outcome?.chunks?.length > 1).length,
      distanceMetres: result.phases.filter(phase => phase.kind === 'motion')
        .reduce((sum, phase) => sum + (phase.result.outcome?.distance ?? 0), 0),
    };
    if (!result.motionCoverage.chunkCrossingMotions) {
      result.checkFailures.push('No actual chunk crossing observed during player motion.');
    }
    result.pressureObserved = result.phases.some(({ result: phase }) =>
      phase.samples.some(sample => sample.rendererBytes !== null &&
        sample.rendererBytes > result.environment.rendererPressureMiB * 1024 * 1024));
    result.partitionPressureObserved = partition ? result.phases.some(({ result: phase }) =>
      phase.samples.some(sample => sample.partition?.budget?.rendererPressure?.active === true)) : null;
    if (config.rendererPressureMiB !== null && (!result.pressureObserved || (partition && !result.partitionPressureObserved))) {
      result.checkFailures.push('Requested renderer pressure was not reached.');
    }
  } catch (error) {
    result.failure = String(error?.stack ?? error);
    console.error(result.failure);
  } finally {
    result.memoryTrends = streamingMemoryTrends(result);
    result.browserErrors = monitor?.snapshot() ?? null;
    if (result.browserErrors?.count) result.checkFailures.push('Browser errors recorded.');
    await page?.close();
    if (video) result.video = await video.path();
    await browser?.close();
    await save();
  }
}

try {
  for (let run = 1; run <= config.runs; run++) {
    const variants = mode === 'both' ? (run % 2 ? [false, true] : [true, false]) : [mode === 'on'];
    for (const partition of variants) await runVariant(run, partition);
  }
  report.complete = true;
  await save();
} finally {
  release();
}
console.log(`World Partition QA report: ${output}`);
if (report.runs.some(run => run.failure || run.checkFailures.length)) process.exitCode = 1;
