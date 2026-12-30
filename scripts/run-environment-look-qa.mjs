import { fileHash } from './lib/world-visual-report.mjs';
import { chromium } from 'playwright';
import sharp from 'sharp';
import yaml from 'js-yaml';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { prepareVisualPose } from './lib/world-visual-prepare-pose.mjs';
import { captureWorldCanvas } from './lib/world-visual-canvas.mjs';
import { createBrowserErrorMonitor } from './lib/perf-browser-errors.mjs';
import { waitForPerfRunLock } from './perf-run-lock.mjs';
import { lookMetrics, checkGates } from './lib/look-metrics.mjs';
import { compareRenderedImages } from './lib/rendered-image-metrics.mjs';
import { captureVisualSource } from './lib/world-visual-source.mjs';
import { captureMaterialLab } from './lib/material-lab-qa.mjs';
import { stampShot } from './lib/world-visual-stamp.mjs';
import { expandReleaseMatrix, nightGatesFor } from './lib/look-release-matrix.mjs';
import { validateFoliageCutoutEdgeAir } from '../src/editor/stylized/forest/foliageCutoutEdgeConfig.js';
import { readVegetationResponse, vegetationResponseArg, withVegetationResponse } from './lib/vegetation-response/url.mjs';
import { qaBrowserLaunchOptions } from './lib/perf-environment.mjs';
import { openQaBrowser } from './lib/qa-browser.mjs';
import { createPhaseTimer, orderLookShots, summarizePhases } from './lib/look-run-phases.mjs';
import { probeWaits } from './lib/look-wait-probe.mjs';
import { biomePoseKey, canopyPoseKey, openLookPoseCache } from './lib/look-pose-cache.mjs';

/** The race's loser may still reject (a reload destroys its context): keep that from being unhandled. */
const guarded = promise => { promise.catch(() => {}); return promise; };
const root = fileURLToPath(new URL('../', import.meta.url));
const { values: args } = parseArgs({ options: {
  url: { type: 'string', default: 'http://localhost:5174' },
  out: { type: 'string', default: `docs/qa/environment-look/${new Date().toISOString().slice(0, 10)}` },
  only: { type: 'string' }, 'no-gates': { type: 'boolean', default: false }, 'no-pose-cache': { type: 'boolean', default: false }, 'material-lab': { type: 'boolean' },
  'cutout-edge-air': { type: 'string' },
  'compare-cutout-edge-air': { type: 'boolean', default: false },
  'cutout-edge-sweep': { type: 'string' },
  supersample: { type: 'boolean', default: false },
  // The biome release matrix (fixture `matrix`): every biome x hour x its weather, on top of the shots.
  matrix: { type: 'boolean', default: false },
  // QA arm of the vegetation response plan (off|V01..V09|p0|all), on the page navigation only.
  vegetationResponse: { type: 'string' },
  // Start from an empty browser profile instead of the one the last run of this address left (qa-browser.mjs).
  cold: { type: 'boolean', default: false },
  // Also capture each shot without the fixed wait and after a short replay, to learn whether they are needed.
  'probe-waits': { type: 'boolean', default: false },
} });
const vegetationResponse = vegetationResponseArg(args.vegetationResponse);
const edgeAir = args['cutout-edge-air'] === undefined ? null : Number(args['cutout-edge-air']);
if (edgeAir !== null) {
  if (!args['cutout-edge-air'].trim()) throw new Error('Empty --cutout-edge-air.');
  validateFoliageCutoutEdgeAir(edgeAir);
}
let sweep;
if (args['cutout-edge-sweep']) {
  if (edgeAir !== null || args['compare-cutout-edge-air']) throw new Error('Choose the YAML sweep or the one-value comparison.');
  const { strengths } = yaml.load(await readFile(path.resolve(root, args['cutout-edge-sweep']), 'utf8')) ?? {};
  if (!Array.isArray(strengths) || strengths.length < 2 || strengths[0] !== 0 || new Set(strengths).size !== strengths.length) {
    throw new Error('The foliage intensity sweep needs 0 followed by distinct positive intensities.');
  }
  sweep = strengths.map(validateFoliageCutoutEdgeAir);
}
if (args['compare-cutout-edge-air'] && !(edgeAir > 0)) throw new Error('A paired capture needs a positive --cutout-edge-air value.');
const variants = sweep?.slice(1) ?? (args['compare-cutout-edge-air'] ? [edgeAir] : []);
const compareEdgeAir = variants.length > 0;
const fixture = JSON.parse(await readFile(new URL('./fixtures/environment-look-shots.json', import.meta.url), 'utf8'));
const matrixShots = expandReleaseMatrix(fixture.matrix, fixture.shots);
const allShots = [...fixture.shots, ...matrixShots];
const poses = new Map(fixture.poses.map(pose => [pose.id, pose]));
for (const pose of fixture.poses.filter(pose => pose.canopy)) {
  poses.set(`${pose.id}-air`, { ...pose, id: `${pose.id}-air`, mode: 'fly', heightAboveGround: 45, pitch: -0.45, fov: 60 });
}
const CAPTURE_CLOCK_SECONDS = 600;
const REPEAT_EDGE_POSES = new Set(['canopy-sky-off-12', 'core-deciduous-off-12', 'core-taiga-off-12']);
const nameOf = shot => `${shot.pose}-${shot.weather}-${shot.hour}`;
/** In the page: a burg's main street, `along` (0..1) of the way from the centre to its end, facing the centre. */
function resolveBurgPose({ burgId, along = 0.35 }) {
  const store = window.__editor.terrainView.worldStore;
  const field = store.generator.ensureSettlementField();
  const entry = field.entries.find(item => Number(item.settlement.id) === burgId);
  if (!entry) throw new Error(`Burg ${burgId} is absent from the loaded world.`);
  const street = field.ensurePlan(entry).plan.streets.find(item => item.kind === 'main' && !item.avenue);
  if (!street?.points.length) throw new Error(`Burg ${burgId} has no main street.`);
  const [ex, ez] = [...street.points].sort((a, b) => Math.hypot(...b) - Math.hypot(...a))[0];
  const cx = entry.settlement.cellX * store.tileSize, cz = -entry.settlement.cellZ * store.tileSize;
  return { x: cx + ex * along, z: cz - ez * along, yaw: Math.atan2(ex, -ez) };
}
const requested = args.only?.split(',');
const selected = new Set(requested ?? (args['material-lab'] ? [] : (args.matrix ? allShots : fixture.shots).map(nameOf)));
for (const name of selected) if (!allShots.some(shot => nameOf(shot) === name)) throw new Error(`Unknown shot: ${name}`);
// A selected relational gate always gets its reference, even in a partial run.
for (const shot of allShots) if (selected.has(nameOf(shot))) {
  for (const reference of [shot.gates?.against, shot.gates?.distinctFrom]) if (reference) selected.add(reference);
}
// Relational gates are judged after every capture, so the order is free to save settling.
const shots = orderLookShots(allShots.filter(shot => selected.has(nameOf(shot))), shot => poses.get(shot.pose)?.world);
const resolvedBiomes = new Map();
// Searched poses saved between runs (see look-pose-cache.mjs); --no-pose-cache searches afresh.
const poseCache = await openLookPoseCache(fileURLToPath(new URL('./fixtures/environment-look-resolved-poses.json', import.meta.url)),
  { enabled: !args['no-pose-cache'] });
const out = path.resolve(root, args.out);
await mkdir(out, { recursive: true });
const beforeDir = path.join(out, 'before');
if (compareEdgeAir) await mkdir(beforeDir, { recursive: true });
const variantDir = value => path.join(out, `edge-${value}`);
if (sweep) await Promise.all(variants.map(value => mkdir(variantDir(value), { recursive: true })));
await mkdir(path.join(root, 'tmp'), { recursive: true });
const report = { startedAt: new Date().toISOString(), viewport: { width: 1600, height: 900 },
  deviceScaleFactor: args.supersample ? 2 : 1, noGates: args['no-gates'], cutoutEdgeAir: edgeAir, compareEdgeAir,
  ...(sweep ? { sweep, sweepFile: args['cutout-edge-sweep'] } : {}), shots: [] };
const save = () => writeFile(path.join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
const images = new Map(), resolvedCanopies = new Map();
async function readLook(png) {
  const { data, info } = await sharp(png).removeAlpha().resize(480, 270, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
}
async function setEdgeAir(page, value) {
  await page.evaluate(async cutoutEdgeAir => {
    const qa = window.__worldVisualQa;
    if (qa.setVegetationLabParameters({ cutoutEdgeAir }).cutoutEdgeAir !== cutoutEdgeAir) {
      throw new Error('Foliage edge setting failed to resolve.');
    }
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, value);
}
let browser, monitor, source;
/** Monitors of pages replaced after a crash, so their errors stay in the report. */
const pastMonitors = [];
/** A world switch that never settles must fail its shot, not stall the run (2026-12-18). */
const LOAD_WORLD_TIMEOUT_MS = 300000;
const CRASHED_PAGE = /Target crashed|Target closed|Page crashed|has been closed/i;
const WORKER_LOST = /World chunk worker failed|ERR_NETWORK_CHANGED/;

function withTimeout(promise, ms, what) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} timed out after ${ms} ms`)), ms);
  })]).finally(() => clearTimeout(timer));
}
const release = await waitForPerfRunLock(path.join(root, 'tmp', `perf-browser-${process.platform}.lock`));
try {
  source = await captureVisualSource(args.url, root);
  report.source = source;
  report.requestedShots = requested ?? shots.map(nameOf);
  const navigation = new URL(args.url);
  navigation.searchParams.set('qaVisual', '1');
  const pageUrl = withVegetationResponse(navigation.href, vegetationResponse);
  browser = await openQaBrowser(chromium, { url: pageUrl, root, warm: !args.cold,
    page: { viewport: report.viewport, deviceScaleFactor: report.deviceScaleFactor },
    launch: { headless: false, ...qaBrowserLaunchOptions(), args: [
      '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default', '--force_high_performance_gpu',
      '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
    ] } });
  report.browserProfile = browser.profile;
  // A fresh page on the procedural world: at start, and again after the page crashes, so one
  // crash (a laptop ran out of GPU memory loading Stonehold after 23 poses) fails one shot,
  // not every shot after it.
  const openWorldPage = async () => {
    const opened = await browser.newPage();
    if (monitor) pastMonitors.push(monitor);
    monitor = createBrowserErrorMonitor(opened);
    // A network change on the machine (ERR_NETWORK_CHANGED, seen on the laptop) aborts module
    // requests even to localhost and leaves the page without its QA API: load it again. Poll on
    // a timer, not animation frames, so a slow or covered window cannot stall the wait.
    for (let attempt = 1; ; attempt++) {
      await opened.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 600000 });
      // A cold load compiles for minutes on the laptop: wait the full 600 s, and cut it short
      // only once the page has seen a network-change abort.
      const aborted = new Promise(resolve => {
        const watch = message => { if (/ERR_NETWORK_CHANGED/.test(message.text())) { opened.off('console', watch); resolve(); } };
        opened.on('console', watch);
      });
      try {
        await Promise.race([
          guarded(opened.waitForFunction(() => !!window.__worldVisualQa, null, { timeout: 600000, polling: 1000 })),
          guarded(aborted.then(() => opened.waitForFunction(() => !!window.__worldVisualQa, null, { timeout: 30000, polling: 1000 }))),
        ]);
        report.captureQuery = new URL(opened.url()).search;
        return opened;
      } catch (error) {
        if (attempt >= 3) throw error;
        console.log(`  page load attempt ${attempt} failed (${error.message.split('\n')[0]}), reloading`);
      }
    }
  };
  const bootStarted = Date.now();
  let page = await openWorldPage();
  report.bootMs = Date.now() - bootStarted;
  report.boot = await page.evaluate(() => {
    const startup = window.__assetStartupTelemetry?.getReport();
    if (!startup) return null;
    const { diagnostics, navigationToAssetsReadyMs, navigationToFirstFrameMs, assetCount } = startup;
    return { navigationToAssetsReadyMs, navigationToFirstFrameMs, assetCount, spans: diagnostics?.spans };
  });
  report.pageRestarts = 0;
  report.poseCache = poseCache.stats;
  report.vegetationResponse = await readVegetationResponse(page);
  console.log('vegetationResponse', report.vegetationResponse?.requested ?? 'config', report.vegetationResponse?.activePath);
  report.adapter = await page.evaluate(async () => {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance', featureLevel: 'compatibility' });
    return { vendor: adapter?.info.vendor, architecture: adapter?.info.architecture, description: adapter?.info.description,
      fallback: !!(adapter?.info.isFallbackAdapter ?? adapter?.isFallbackAdapter), backend: window.__editor.terrainView.rendererBackendStatus.mode };
  });
  if (report.adapter.backend !== 'webgpu' || report.adapter.fallback
    || /swiftshader|lavapipe|llvmpipe|warp|basic render/i.test(JSON.stringify(report.adapter))) throw new Error('Hardware WebGPU required.');
  if (args['material-lab']) report.materialLab = await captureMaterialLab(page, out);
  let world = 'procedural';
  // The corner text names the shot and its step, so a window that seems stuck says where.
  // Older snapshot servers have no setter: their pages simply show no status.
  const status = (phase, extra = {}) => page.evaluate(status => window.__worldVisualQa.setRunStatus?.(status), { ...currentStatus, phase, ...extra }).catch(() => {});
  let currentStatus = null;
  for (const [index, shot] of shots.entries()) {
    const name = nameOf(shot);
    currentStatus = { id: name, index: index + 1, total: shots.length };
    // A shot whose page lost a world worker to a network change (the worker script's load was
    // aborted: net::ERR_NETWORK_CHANGED on the laptop) is taken once more on a fresh page; the
    // retry is counted in `networkRetries` and the first failure kept as `retriedAfter`.
    for (let attempt = 1; ; attempt++) {
    const result = { name, requestedPose: poses.get(shot.pose), gates: [] };
    if (attempt === 1) report.shots.push(result);
    else report.shots[report.shots.findIndex(entry => entry.name === name)] = result;
    console.log(`Capture ${name}${attempt > 1 ? ` (attempt ${attempt})` : ''}`);
    const phaseStarted = Date.now();
    const phases = createPhaseTimer();
    phases.enter('pose search');
    try {
      let pose = { ...result.requestedPose };
      if (pose.world !== world) {
        phases.enter('world load');
        await status(`loading world ${pose.world}`);
        console.log(`  loading world ${pose.world}`);
        result.worldLoad = await withTimeout(page.evaluate(world => window.__worldVisualQa.loadWorld(world), pose.world), LOAD_WORLD_TIMEOUT_MS, `loadWorld(${pose.world})`);
        console.log(`  world ${pose.world} loaded in ${Math.round((Date.now() - phaseStarted) / 1000)} s ${JSON.stringify(result.worldLoad ?? {})}`);
        world = pose.world;
        phases.enter('pose search');
      }
      // A town pose names its burg: world-scale changes move towns, and fixed coordinates
      // then land in the sea. Stand on its main street, `along` of the way out, facing in.
      if (pose.burgId !== undefined) pose = { ...pose, ...await page.evaluate(resolveBurgPose, pose) };
      // A matrix biome without hand-picked coordinates: the canonical inland pose of its tile.
      if (pose.find === 'biome') {
        if (!resolvedBiomes.has(pose.id)) {
          const cacheKey = biomePoseKey(pose.world, pose.tileId), saved = poseCache.get(cacheKey);
          const holds = !!saved && await page.evaluate(({ tileId, saved }) => window.__worldVisualQa.biomeSurfacePoseHolds?.(tileId, saved) ?? false,
            { tileId: pose.tileId, saved });
          let found = holds ? saved : null;
          if (found) poseCache.stats.hits++;
          else {
            if (saved) poseCache.stats.stale++; else poseCache.stats.misses++;
            await status(`searching biome ${pose.tileId}`);
            found = await page.evaluate(tileId => window.__worldVisualQa.findBiomeSurfacePose(tileId), pose.tileId);
            if (!found) throw new Error(`no ${pose.tileId} biome found in ${pose.world}`);
            poseCache.set(cacheKey, found);
            await poseCache.save();
          }
          result.poseCache = holds ? 'hit' : saved ? 'stale' : 'miss';
          resolvedBiomes.set(pose.id, { x: found.x, z: found.z, yaw: found.groundYaw });
        }
        pose = { ...pose, ...resolvedBiomes.get(pose.id) };
      }
      await page.evaluate(shot => window.__worldVisualQa.setLighting(shot), shot);
      if (pose.canopy) {
        const key = pose.id.replace(/-air$/, '');
        if (!resolvedCanopies.has(key)) {
          const cacheKey = canopyPoseKey(pose.world, pose), saved = poseCache.get(cacheKey);
          const habitat = saved ? await page.evaluate(({ x, z }) => window.__worldVisualQa.habitatAt(x, z), saved) : null;
          const holds = !!habitat && habitat.tileId === pose.tileId && habitat.patchCoverage >= (pose.coverage ?? 0.75);
          let found = holds ? saved : null;
          if (found) poseCache.stats.hits++;
          else {
            if (saved) poseCache.stats.stale++; else poseCache.stats.misses++;
            await status('searching closed canopy');
            await prepareVisualPose(page, { ...pose, mode: 'player', heightAboveGround: 1.7 });
            found = await page.evaluate(pose => window.__worldVisualQa.findCanopyPose(pose), pose);
            if (!found) throw new Error('no closed canopy within 480 m');
            poseCache.set(cacheKey, found);
            await poseCache.save();
          }
          result.poseCache = holds ? 'hit' : saved ? 'stale' : 'miss';
          resolvedCanopies.set(key, found);
        }
        pose = { ...pose, ...resolvedCanopies.get(key) };
      }
      result.pose = pose;
      await status('waiting for scenery');
      // A world just loaded (Ilondar) samples its far-terrain ring from cold: 120 s timed out (2026-12-03).
      result.preparation = await prepareVisualPose(page, pose, { timeoutMs: 300000, onPhase: name => phases.enter(name) });
      if (edgeAir !== null || compareEdgeAir) {
        await setEdgeAir(page, compareEdgeAir ? 0 : edgeAir);
      }
      phases.enter('light settle');
      await status('settling light');
      await page.evaluate(shot => window.__worldVisualQa.setLighting(shot), shot);
      // The sky eases between looks: unsettled, a night shot read 22 after noon and 44 after dusk.
      const lighting = await page.evaluate(() => window.__worldVisualQa.settleLighting());
      // Each shot starts from a fresh page's ground weather, after the light has settled, and then
      // gets the same weather time: none when clear, the 8 s warmup otherwise (older pages lack the reset).
      result.weatherReset = await page.evaluate(() => window.__worldVisualQa.resetWeatherState?.() ?? null);
      phases.enter('weather warmup');
      if (shot.weather !== 'off') result.weatherWarmup = await page.evaluate(() => window.__worldVisualQa.warmWeather(8));
      await page.evaluate(() => { window.__worldVisualQa.setCaptureUi(true); window.__worldVisualQa.setAvatarVisible(false); });
      phases.enter('visual replay');
      // Clouds, wind, sway and water on one frozen clock: an A/B across servers then differs
      // only by its change, not by a drifting cloud shadow (±5 % floor luma, 2026-12-04).
      // Replay the last seconds up to the capture time on a fixed step, so foam, swash, spindrift
      // and drifting mist reach it the same way every run (older pages only freeze).
      await page.evaluate(seconds => window.__worldVisualQa.replayVisualTime
        ? window.__worldVisualQa.replayVisualTime(seconds)
        : window.__worldVisualQa.setVegetationLabTime(seconds), CAPTURE_CLOCK_SECONDS);
      const withoutWait = path.join(out, `${name}-no-wait.png`);
      if (args['probe-waits']) { phases.enter('wait probe'); await captureWorldCanvas(page, withoutWait); }
      phases.enter('fixed wait');
      await page.waitForTimeout(1500);
      phases.enter('capture');
      result.lightingSettle = lighting;
      Object.assign(result, await page.evaluate(async ({ x, z }) => {
        const { stormSnowCoverUniform } = await import('/src/editor/weather/storm/stormGroundUniforms.js');
        const qa = window.__worldVisualQa, d = qa.diagnostics(), e = window.__editor, look = d.sky;
        return { stamp: qa.stampLines(), actualBiomeId: d.actualBiomeId, habitat: qa.habitatAt(x, z), cameraHeight: d.camera[1],
          storm: e.weatherController?.storm, snowCover: e.snowCover?.value, stormSnowCoverUniform: stormSnowCoverUniform.value,
          renderPath: d.renderPath, clock: d.clock, wind: d.wind,
          sky: { fogColor: look?.fogColor, groundLightColor: look?.groundLightColor,
            mist: look?.mist, nightness: look?.nightness, preset: e.skyLooks?.preset,
            blend: e.skyLooks?.blendKey, directionalIntensity: e.stylizedSurface.skyView.directional.intensity },
          readiness: d.readiness, assetIntegrity: d.assetIntegrity };
      }, pose));
      if (!Number.isFinite(result.clock?.hour) || Math.abs(result.clock.hour - shot.hour) > 0.01) {
        throw new Error(`Expected capture hour ${shot.hour}, got ${result.clock?.hour}`);
      }
      if (pose.tileId !== undefined && result.actualBiomeId !== pose.tileId) result.failure = `Expected biome ${pose.tileId}, got ${result.actualBiomeId}`;
      if (!result.assetIntegrity?.ready) result.failure = `Tree assets incomplete: ${JSON.stringify(result.assetIntegrity)}`;
      if (pose.canopy && !(result.habitat?.patchCoverage >= 0.75)) result.failure = 'Resolved pose lost closed canopy';
      const png = path.join(out, `${name}.png`);
      let before;
      let actual;
      if (compareEdgeAir) {
        const beforePng = path.join(beforeDir, `${name}.png`);
        await captureWorldCanvas(page, beforePng);
        before = await readLook(beforePng);
        result.beforeMetrics = lookMetrics(before.data, before.width, before.height);
        if (REPEAT_EDGE_POSES.has(name)) {
          result.baselineRepeats = [];
          for (const repeat of [2, 3]) {
            const repeatPng = path.join(beforeDir, `${name}-repeat-${repeat}.png`);
            await captureWorldCanvas(page, repeatPng);
            result.baselineRepeats.push(compareRenderedImages(before, await readLook(repeatPng), { minimumCoveredPixels: 1 }));
          }
        }
        result.variants = [];
        for (const value of variants) {
          await setEdgeAir(page, value);
          const image = sweep ? path.join(variantDir(value), `${name}.png`) : png;
          await captureWorldCanvas(page, image);
          actual = await readLook(image);
          result.variants.push({
            intensity: value, image: path.relative(out, image).split(path.sep).join('/'),
            metrics: lookMetrics(actual.data, actual.width, actual.height),
            comparison: compareRenderedImages(before, actual, { minimumCoveredPixels: 1 }),
          });
        }
      } else {
        await captureWorldCanvas(page, png);
        if (args['probe-waits']) {
          phases.enter('wait probe');
          result.waitProbe = await probeWaits({ reference: png, withoutWait,
            capture: suffix => { const file = path.join(out, `${name}-${suffix}.png`); return captureWorldCanvas(page, file).then(() => file); },
            replay: replaySeconds => page.evaluate(({ seconds, replaySeconds }) => window.__worldVisualQa.replayVisualTime(seconds, { replaySeconds }),
              { seconds: CAPTURE_CLOCK_SECONDS, replaySeconds }),
            wait: () => page.waitForTimeout(1500),
            compare: async (a, b) => compareRenderedImages(await readLook(a), await readLook(b), { minimumCoveredPixels: 1 }) });
          phases.enter('capture');
        }
        actual = await readLook(png);
      }
      await page.evaluate(() => window.__worldVisualQa.setVegetationLabTime(null));
      // Show the corner text again between shots; it is hidden only while one is taken.
      await page.evaluate(() => window.__worldVisualQa.setCaptureUi(false));
      images.set(name, actual);
      result.metrics = lookMetrics(actual.data, actual.width, actual.height);
      if (vegetationResponse) result.vegetationResponse = await readVegetationResponse(page);
      if (before) result.comparison = result.variants.at(-1).comparison;
      // Paired PNGs keep their original pixels for native-resolution comparison.
      if (!compareEdgeAir) {
        result.pngHash = await fileHash(png);
        await stampShot(png, result.stamp, path.join(out, `${name}.jpg`));
      }
      result.phases = phases.finish();
      result.elapsedMs = Date.now() - phaseStarted;
      if (attempt > 1) result.retriedAfter = report.retriedFailures?.[name];
    } catch (error) {
      result.failure = error.stack;
      result.phases = phases.finish();
      result.elapsedMs = Date.now() - phaseStarted;
      const networkLost = attempt === 1 && !page.isClosed() && WORKER_LOST.test(error.message);
      if (networkLost || page.isClosed() || CRASHED_PAGE.test(error.message) || /timed out/.test(error.message)) {
        if (networkLost) {
          report.networkRetries = (report.networkRetries ?? 0) + 1;
          (report.retriedFailures ??= {})[name] = error.message.split('\n')[0];
        } else {
          result.pageRestarted = true;
          report.pageRestarts++;
        }
        await page.close().catch(() => {});
        page = await openWorldPage();
        world = 'procedural';
        if (networkLost) continue;
      }
    }
    break;
    }
    await save();
  }
  for (const result of report.shots) {
    const shot = shots.find(shot => nameOf(shot) === result.name);
    const gates = { ...fixture.gates, ...nightGatesFor(fixture.nightGates, shot), ...shot.gates };
    const referenceShot = report.shots.find(other => other.name === gates.against);
    result.gates = shot.gate === false ? [] : checkGates(result.metrics, gates, referenceShot?.metrics);
    if (result.beforeMetrics) {
      result.beforeGates = shot.gate === false ? [] : checkGates(result.beforeMetrics, gates, referenceShot?.beforeMetrics);
    }
    for (const variant of result.variants ?? []) {
      const reference = referenceShot?.variants?.find(other => other.intensity === variant.intensity);
      variant.gates = shot.gate === false ? [] : checkGates(variant.metrics, gates, reference?.metrics);
    }
    if (gates.distinctFrom) {
      const reference = images.get(gates.distinctFrom), actual = images.get(result.name);
      const value = reference && actual ? compareRenderedImages(reference, actual).meanColorError : null;
      result.gates.push({ gate: 'meanColorErrorMin', against: gates.distinctFrom, value, limit: gates.meanColorErrorMin,
        passed: Number.isFinite(value) && value >= gates.meanColorErrorMin });
    }
    result.passed = !result.failure && result.gates.every(gate => gate.passed)
      && (result.variants ?? []).every(variant => variant.gates.every(gate => gate.passed));
    console.log(`${result.passed ? 'PASS' : 'FAIL'} ${result.name} ${result.failure ?? result.gates.filter(gate => !gate.passed).map(gate => `${gate.gate}=${gate.value} (limit ${gate.limit})`).join(', ')}`);
  }
  const tiles = [], columns = sweep?.length ?? 4;
  const span = compareEdgeAir ? Math.floor(columns / (variants.length + 1)) : columns;
  for (let i = 0; i < report.shots.length; i++) {
    const { name } = report.shots[i];
    if (!images.has(name)) continue;
    const panels = compareEdgeAir
      ? [{ file: path.join(beforeDir, `${name}.png`), label: `${name} · edge air 0` },
        ...report.shots[i].variants.map(variant => ({ file: path.join(out, variant.image), label: `Edge air ${variant.intensity}` }))]
      : [{ file: path.join(out, `${name}.png`), label: name }];
    for (const [index, panel] of panels.entries()) {
      const left = 400 * ((i % span) * panels.length + index), top = Math.floor(i / span) * 245;
      const tile = await sharp(panel.file).resize(400, 225).toBuffer();
      const label = Buffer.from(`<svg width="400" height="20"><text x="5" y="15" fill="white" font-size="13">${panel.label}</text></svg>`);
      tiles.push({ input: label, left, top }, { input: tile, left, top: top + 20 });
    }
  }
  if (tiles.length) await sharp({ create: { width: columns * 400, height: Math.ceil(report.shots.length / span) * 245, channels: 3, background: '#15191d' } })
    .composite(tiles).jpeg({ quality: 85 }).toFile(path.join(out, 'contact-sheet.jpg'));
  // The next warm run finds what this one derived; the page may close with writes still queued.
  report.derivedCache = await withTimeout(page.evaluate(async () => {
    await window.__derivedCache?.flushWrites();
    return window.__worldVisualQa.cacheStats?.() ?? null;
  }), 15000, 'derived cache flush').catch(error => ({ error: error.message }));
  report.sourceAfterCapture = await captureVisualSource(args.url, root);
} catch (error) { report.failure = error.stack; }
finally {
  const snapshots = [...pastMonitors, monitor].filter(Boolean).map(entry => entry.snapshot());
  report.errors = snapshots.length < 2 ? snapshots[0] ?? { count: 0, errors: [] }
    : { count: snapshots.reduce((sum, entry) => sum + (entry.count ?? 0), 0), errors: snapshots.flatMap(entry => entry.errors ?? []),
      truncated: snapshots.some(entry => entry.truncated),
      networkChanged: snapshots.reduce((sum, entry) => sum + (entry.networkChanged ?? 0), 0),
      byMessage: snapshots.reduce((all, entry) => {
        for (const [key, n] of Object.entries(entry.byMessage ?? {})) all[key] = (all[key] ?? 0) + n;
        return all;
      }, {}) };
  try { await browser?.close(); } finally { release(); }
  report.finishedAt = new Date().toISOString();
  report.timeByPhase = summarizePhases(report.shots);
  report.passed = !report.failure && report.errors.count === 0
    && report.shots.length === shots.length && report.shots.every(shot => shot.passed);
  await save();
  const seconds = ms => Math.round(ms / 100) / 10;
  console.log(`Profile ${report.browserProfile?.state ?? 'unknown'}; boot ${seconds(report.bootMs ?? 0)} s; cache ${JSON.stringify(report.derivedCache ?? null)}`);
  console.log(`Shots ${seconds(report.timeByPhase.totalMs)} s (${seconds(report.timeByPhase.failedMs)} s in failed ones): ${
    Object.entries(report.timeByPhase.phases).map(([name, ms]) => `${name} ${seconds(ms)}`).join(', ')}`);
  console.log(JSON.stringify({ passed: report.passed, shots: report.shots.length, errors: report.errors.count, failure: report.failure, report: path.join(out, 'report.json') }));
  if (!report.passed && !args['no-gates']) process.exitCode = 1;
}
