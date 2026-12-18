import { writeVegetationReport } from './lib/vegetation-lab-report-write.mjs';
import { chromium } from 'playwright';
import yaml from 'js-yaml';
import { parseArgs } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { captureVisualSource, visualSourceStayedFixed } from './lib/world-visual-source.mjs';
import { captureVisualHarness } from './lib/world-visual-harness.mjs';
import { fileHash } from './lib/world-visual-report.mjs';
import { acquirePerfRunLock } from './perf-run-lock.mjs';
import { createBrowserErrorMonitor } from './lib/perf-browser-errors.mjs';
import { validateSweep, validateVariant, resolveLabPose, resolveLabSite } from './lib/vegetation-lab-config.mjs';
import { VegetationLabSession } from './lib/vegetation-lab-session.mjs';
import { prepareCandidateCache, finishCandidateCache } from './lib/vegetation-lab-candidate-cache.mjs';
import { prepareTerrainCache, finishTerrainCache } from './lib/vegetation-lab-terrain-cache.mjs';
import { preparePlacementCache, finishPlacementCache } from './lib/vegetation-lab-placement-cache.mjs';
import { prepareSurfaceCache, finishSurfaceCache } from './lib/vegetation-lab-surface-cache.mjs';
import { compareLabImages } from './lib/vegetation-lab-diff.mjs';
import { readVegetationResponse, vegetationResponseArg, withVegetationResponse } from './lib/vegetation-response/url.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const BROWSER_ARGS = ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-background-timer-throttling'];
const { values } = parseArgs({ options: {
  url: { type: 'string', default: 'http://localhost:5173' },
  poses: { type: 'string' }, pose: { type: 'string' }, site: { type: 'string' },
  catalog: { type: 'string', default: path.join(ROOT, 'docs/qa/world-surface-context/pr-00/cameras.yaml') },
  sweep: { type: 'string', default: path.join(ROOT, 'config/qa/vegetation-sweep.yaml') },
  'candidate-cache': { type: 'string' },
  'terrain-cache': { type: 'string' },
  'placement-cache': { type: 'string' },
  'surface-cache': { type: 'string' },
  out: { type: 'string' }, interactive: { type: 'boolean', default: false },
  // One sweep file across a day: overrides the sweep's lighting hour (validated with it).
  hour: { type: 'string' },
  // QA arm of the vegetation response plan, on the page navigation only.
  vegetationResponse: { type: 'string' },
} });

async function writeReport(out, report) {
  await writeVegetationReport(path.join(out, 'report.json'), report);
  const cards = report.captures.map(shot => '<figure><figcaption>' + shot.id + ' | ' +
    Math.round(shot.timings.totalMs) + ' ms</figcaption><a href="' + shot.id + '.png"><img loading="lazy" src="' +
    shot.id + '.png"></a><pre>' + JSON.stringify({parameters:shot.requested,graphMode:shot.graphMode}) + '</pre>' + (shot.difference ? '<a href="' + shot.id + '-diff.png">Difference image</a> | RGB delta: ' + shot.difference.meanAbsoluteRgb.toFixed(2) : '') + '</figure>').join('');
  await writeFile(path.join(out, 'index.html'), '<!doctype html><meta charset="utf-8"><title>Vegetation visual lab</title><style>body{background:#15191e;color:#eee;font:16px system-ui;margin:24px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px}figure{margin:0}img{width:100%;height:auto}pre{white-space:pre-wrap}</style><h1>Vegetation visual lab</h1><p>Exploratory warm captures; temporal state is not yet deterministic. No formal acceptance.</p><main>' + cards + '</main>');
}

async function main() {
  if (!values.out || (values.site ? Boolean(values.poses || values.pose) : !values.poses || !values.pose)) throw new Error('Required: --out <new-directory> and either --site B05/C01 or --poses <manifest.json> --pose <id>');
  const sweep = yaml.load(await readFile(values.sweep, 'utf8'));
  if (values.hour !== undefined && sweep?.lighting) sweep.lighting.hour = Number(values.hour);
  const config = validateSweep(sweep);
  const site = values.site ? resolveLabSite(yaml.load(await readFile(values.catalog, 'utf8')), values.site) : null;
  const manifest = site ? { target: null } : JSON.parse(await readFile(values.poses, 'utf8'));
  const pose = site?.pose ?? resolveLabPose(manifest, values.pose);
  const out = path.resolve(values.out);
  await mkdir(path.dirname(out), { recursive: true });
  await mkdir(out);
  await mkdir(path.join(ROOT, 'tmp'), { recursive: true });
  const report = { schemaVersion: 1, exploratory: true, status: 'running', pose, target: manifest.target, config,
    site, poseManifestHash: await fileHash(site ? values.catalog : values.poses), sweepHash: await fileHash(values.sweep), captures: [], startedAt: new Date().toISOString() };
  const release = acquirePerfRunLock(path.join(ROOT, 'tmp', 'perf-browser-' + process.platform + '.lock'), { label: 'Vegetation lab' });
  let browser, session, errors, terrainCache, placementCache;
  try {
    report.source = await captureVisualSource(values.url, ROOT);
    report.harness = await captureVisualHarness(import.meta.url, ROOT);
    browser = await chromium.launch({ headless: false, args: BROWSER_ARGS });
    const context = await browser.newContext({ viewport: config.viewport, deviceScaleFactor: 1 });
    report.surfaceCache = await prepareSurfaceCache(context, report.source, values['surface-cache'], config.surfaceCache);
    const page = await context.newPage();
    errors = createBrowserErrorMonitor(page);
    await page.goto(withVegetationResponse(new URL('/?qaVisual=1', values.url).href, vegetationResponseArg(values.vegetationResponse)), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.__worldVisualQa?.setVegetationLabParameters === 'function', null, { timeout: 180000 });
    report.vegetationResponse = await readVegetationResponse(page);
    console.log('vegetationResponse', report.vegetationResponse?.requested ?? 'config', report.vegetationResponse?.activePath);
    report.adapter = await page.evaluate(async () => {
      const renderer = window.__editor.terrainView.renderer;
      const info = renderer.backend?.adapter?.info;
      return { backend: window.__editor.terrainView.rendererBackendStatus.mode, vendor: info?.vendor, architecture: info?.architecture,
        description: info?.description, fallback: info?.isFallbackAdapter, queue: Boolean(renderer.backend?.device?.queue) };
    });
    if (report.adapter.backend !== 'webgpu' || !report.adapter.queue || report.adapter.fallback ||
      /swiftshader|lavapipe|llvmpipe|warp|basic render/i.test(JSON.stringify(report.adapter))) throw new Error('Hardware WebGPU required.');
    if (site?.world === 'astalor') await page.evaluate(() => window.__worldVisualQa.loadWorld('astalor'));
    if (site?.seed !== null && site?.seed !== undefined) {
      const seed = await page.evaluate(() => {
        const e = window.__editor;
        return e.terrainView.worldStore.generator?.seed ?? e.config.map?.seed ?? null;
      });
      if (String(seed) !== String(site.seed)) throw new Error('Procedural site world seed mismatch.');
    }
    await page.evaluate(() => window.__worldVisualQa.setAvatarVisible(false));
    report.candidateCache = await prepareCandidateCache(page, report.source, values['candidate-cache'], config.candidateCache);
    terrainCache = await prepareTerrainCache(page, report.source, values['terrain-cache'], config.terrainBakeCache);
    report.terrainBakeCache = terrainCache.report;
    placementCache = await preparePlacementCache(page, report.source, values['placement-cache'], config.placementCache);
    report.placementCache = placementCache.report;
    session = new VegetationLabSession(page, config);
    report.preparation = await session.prepare(pose, manifest.target);
    if (site?.expectedBiome != null && site.expectedBiome !== report.preparation.state.biome) throw new Error('Site biome mismatch.');
    const ids = new Set();
    const capture = async variant => {
      const shot = await session.capture(variant, path.join(out, variant.id + '.png'));
      if (variant.id !== 'baseline') {
        shot.difference = await compareLabImages(path.join(out, 'baseline.png'), path.join(out, variant.id + '.png'), path.join(out, variant.id + '-diff.png'));
      }
      report.captures.push(shot);
      await writeReport(out, report);
      console.log(variant.id + ': ' + Math.round(shot.timings.totalMs) + ' ms');
    };
    await capture({ id: 'baseline', parameters: null });
    for (let i = 1; i < config.baselineRepeats; i++) {
      await capture({ id: `baseline-repeat-${i}`, parameters: null });
    }
    report.repeatability = report.captures.slice(1).map(shot => ({ id: shot.id, ...shot.difference }));
    for (const variant of config.variants) {
      await capture(variant);
      ids.add(variant.id);
    }
    if (values.interactive) {
      const input = createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
      try {
        console.log('Enter one JSON variant per line; type quit to restore the baseline and close.');
        for await (const line of input) {
          if (line.trim() === 'quit') break;
          if (!line.trim()) continue;
          if (ids.size >= config.maxVariants) { console.log('Variant budget reached.'); break; }
          let variant;
          try { variant = validateVariant(JSON.parse(line), ids); }
          catch (error) { console.error(error.message); continue; }
          await capture(variant);
          ids.add(variant.id);
        }
      } finally { input.close(); }
    }
    await capture({ id: 'restored', parameters: null });
    report.baselineRestoration = report.captures.at(-1).difference;
    report.sourceStable = visualSourceStayedFixed(report.source, await captureVisualSource(values.url, ROOT));
    report.errors = errors.snapshot();
    if (!report.sourceStable || report.errors.count) throw new Error('Source changed or browser errors were recorded.');
    report.candidateCache = await finishCandidateCache(page, values['candidate-cache'], config.candidateCache, report.candidateCache);
    report.terrainBakeCache = await finishTerrainCache(page, values['terrain-cache'], config.terrainBakeCache, terrainCache);
    report.placementCache = await finishPlacementCache(page, values['placement-cache'], config.placementCache, placementCache);
    report.surfaceCache = await finishSurfaceCache(page, values['surface-cache'], config.surfaceCache, report.surfaceCache);
    report.status = 'captured';
  } catch (error) {
    report.status = 'failed';
    report.failure = error.stack;
    process.exitCode = 1;
  } finally {
    try { await session?.close(); }
    catch (error) { report.cleanupFailure = error.message; report.status = 'failed'; process.exitCode = 1; }
    try { await browser?.close(); }
    catch (error) { report.browserCloseFailure = error.message; report.status = 'failed'; process.exitCode = 1; }
    release();
    report.finishedAt = new Date().toISOString();
    await writeReport(out, report);
  }
}

main().catch(error => { console.error(error.stack); process.exitCode = 1; });
