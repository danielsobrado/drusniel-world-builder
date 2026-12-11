// QA-only: tree scene stills and motion recordings for a revision A/B through the existing __worldVisualQa controls.
// node scripts/run-world-visual-tree-scenes-qa.mjs --url <frozen-server> --out <dir> --poses <manifest.json>
// The first run writes the pose manifest; later runs reuse it so both revisions share identical poses.
// --resume continues a stopped run in the same --out: stills, weather passes and motion clips it already
// finished (same frozen source, poses and selection; see <out>/checkpoint.json) are kept, the rest captured.
import { chromium } from 'playwright';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { captureVisualSource, visualSourceStayedFixed } from './lib/world-visual-source.mjs';
import { captureVisualHarness } from './lib/world-visual-harness.mjs';
import { captureWorldCanvas } from './lib/world-visual-canvas.mjs';
import { prepareVisualPose } from './lib/world-visual-prepare-pose.mjs';
import { fileHash } from './lib/world-visual-report.mjs';
import { waitForPerfRunLock } from './perf-run-lock.mjs';
import { createBrowserErrorMonitor } from './lib/perf-browser-errors.mjs';
import { openRunCheckpoint } from './lib/run-checkpoint.mjs';

const option = (name, fallback) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback;
const repo = fileURLToPath(new URL('../', import.meta.url));
const url = option('--url', 'http://localhost:5173'), out = path.resolve(option('--out', 'tmp/tree-scenes'));
const posesFile = path.resolve(option('--poses', path.join(out, 'poses.json')));
const origin = { x: Number(option('--x', 2005)), z: Number(option('--z', 2941)) };
// --motion a,b: record only those motion clips (no stills), e.g. to repeat one clip into a separate --out.
const motionOnly = option('--motion', '') ? option('--motion', '').split(',') : null;
const poseIds = option('--pose', '').split(',').filter(Boolean);
const lightIds = option('--light', '').split(',').filter(Boolean);
const species = option('--species', null);
const targetId = option('--target-id', null);
const resume = process.argv.includes('--resume');
const stillsOnly = process.argv.includes('--stills-only') || Boolean(poseIds.length || lightIds.length || species || targetId);
if (motionOnly && stillsOnly) throw new Error('Motion and still-only selection cannot be combined.');
if (!Number.isFinite(origin.x) || !Number.isFinite(origin.z)) throw new Error('Invalid origin coordinates.');
const VIEWPORT = { width: 1600, height: 900 };
// The sky preset drives the lights; a paused clock's hour alone never rewrites them (dayNightCycle.update).
const DRY_LIGHTS = { day: { preset: 'highfield', hour: 12 }, 'low-sun': { preset: 'emberfall', hour: 19 },
  overcast: { preset: 'highfield', hour: 12, weather: 'overcast' }, night: { preset: 'moonrise', hour: 21 } };
const WEATHER_PASSES = [['rain', { preset: 'highfield', hour: 12, weather: 'rain' }], ['snow', { preset: 'highfield', hour: 12, weather: 'snow' }]];
const WEATHER_WARM_SECONDS = 30;
const selectedLights = lightIds.length ? lightIds : stillsOnly ? ['day'] : Object.keys(DRY_LIGHTS);
if (selectedLights.some(id => !Object.hasOwn(DRY_LIGHTS, id)) || new Set(selectedLights).size !== selectedLights.length) throw new Error('Invalid light selection.');
// settle waits for the draw queue to drain after the cut, so no fixed minimum is needed.
const FAST_SETTLE = { minimumMs: 0, timeoutMs: 180000 };
const POSE_TOLERANCE = 0.05;
const BROWSER_ARGS = ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=default'];
await mkdir(out, { recursive: true });

const qa = (page, fn, arg) => page.evaluate(fn, arg);
const snapshot = page => qa(page, () => {
  const d = window.__worldVisualQa.diagnostics();
  const counters = Object.fromEntries(Object.entries(d.counters ?? {}).filter(([k]) => /tree|impostor/i.test(k)));
  const camera = window.__editor.viewModeController.camera;
  return { canonical: d.canonical, origin: d.origin, cameraY: camera.position.y, quaternion: camera.quaternion.toArray(), fov: camera.fov,
    yaw: d.yaw, pitch: d.pitch, actualBiomeId: d.actualBiomeId,
    assetIntegrity: d.assetIntegrity, ready: d.readiness.ready, sky: d.sky, wind: d.wind, weather: d.weather,
    backend: d.backend, clock: d.clock, treeCounters: counters, treePlacements: d.placements.tree.length };
});

async function openApp(browser, contextOptions = {}) {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, ...contextOptions });
  const page = await context.newPage(), errors = createBrowserErrorMonitor(page);
  await page.goto(new URL('/?qaVisual=1', url).href, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.__worldVisualQa, null, { timeout: 180000 });
  const adapter = await qa(page, async () => {
    const a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance', featureLevel: 'compatibility' });
    return { vendor: a?.info.vendor, architecture: a?.info.architecture, description: a?.info.description,
      fallback: !!(a?.info.isFallbackAdapter ?? a?.isFallbackAdapter), backend: window.__editor.terrainView.rendererBackendStatus.mode };
  });
  if (adapter.backend !== 'webgpu' || adapter.fallback || /swiftshader|lavapipe|llvmpipe|warp|basic render/i.test(JSON.stringify(adapter)))
    throw new Error(`Hardware WebGPU required: ${JSON.stringify(adapter)}`);
  await qa(page, () => window.__worldVisualQa.setAvatarVisible(false));
  return { context, page, errors, adapter };
}

async function cutAndSettle(page, pose) {
  const { readiness } = await prepareVisualPose(page, pose, FAST_SETTLE);
  return readiness;
}

const YAW_CONVENTIONS = [(dx, dz) => Math.atan2(-dx, -dz), (dx, dz) => Math.atan2(dx, dz), (dx, dz) => Math.atan2(-dx, dz), (dx, dz) => Math.atan2(dx, -dz)];
/** The yaw convention that faces a canonical point, verified against the engine's own projection of that tree. */
async function facingConvention(page, from, target) {
  for (const convention of YAW_CONVENTIONS) {
    await qa(page, p => window.__worldVisualQa.cut(p), { ...from, yaw: convention(target.x - from.x, target.z - from.z), pitch: 0, mode: 'player' });
    const tree = (await qa(page, () => window.__worldVisualQa.vegetation({ radius: 80, limit: 256 }))).trees.find(t => t.stableId === target.stableId);
    if (tree && tree.screen.x > .4 && tree.screen.x < .6) return convention;
  }
  throw new Error('No yaw convention centred the target tree.');
}

async function buildPoses(page) {
  await cutAndSettle(page, { ...origin, yaw: 0, pitch: 0, mode: 'player' });
  const start = await snapshot(page), vegetation = await qa(page, () => window.__worldVisualQa.vegetation({ radius: 60, limit: 64 }));
  const matching = vegetation.trees.filter(t => (!species || String(t.speciesId) === species) && (!targetId || t.stableId === targetId));
  const target = matching.find(t => t.distance > 6) ?? matching[0];
  if (!target) throw new Error(`No tree within 60 m of ${JSON.stringify(origin)}.`);
  const at = (distance, angle) => ({ x: target.x + Math.sin(angle) * distance, z: target.z + Math.cos(angle) * distance });
  const bearing = Math.atan2(origin.x - target.x, origin.z - target.z);
  const poses = [], convention = await facingConvention(page, at(Math.max(18, target.distance), bearing), target);
  const add = async (id, distance, pitch, extra = {}) => {
    const from = at(distance, bearing), yaw = convention(target.x - from.x, target.z - from.z);
    poses.push({ id, ...from, yaw: yaw + (extra.turn ?? 0), pitch, mode: extra.mode ?? 'player', ...(extra.mode === 'fly' ? { heightAboveGround: extra.height, fov: 60 } : {}), targetDistance: distance });
  };
  await add('forest-wide', Math.max(18, target.distance), -0.02);
  await add('forest-wide-reverse', Math.max(18, target.distance), -0.02, { turn: Math.PI });
  await add('bark-close', 2.2, -0.12);
  await add('tree-base', 3.2, -0.5);
  await add('crown-under', 4, 0.75);
  await add('crown-mid', 9, 0.3);
  await add('transition-overview', 70, -0.3, { mode: 'fly', height: 30 });
  await add('distance-impostors', 260, -0.18, { mode: 'fly', height: 60 });
  // Understory: the bush placement nearest the origin pose, seen front- and back-lit.
  const bush = await qa(page, o => (window.__editor.stylizedSurface.bushView?.placements ?? [])
    .filter(p => Number.isFinite(p.x) && Number.isFinite(p.z))
    .map(p => ({ x: p.x, z: p.z, stableId: p.stableId ?? null, asset: p.asset ?? p.variant ?? p.prototype ?? null, distance: Math.hypot(p.x - o.x, p.z - o.z) }))
    .sort((a, b) => a.distance - b.distance)[0] ?? null, origin);
  if (bush) {
    const from = { x: bush.x + 3.2, z: bush.z + 0.8 }, yaw = convention(bush.x - from.x, bush.z - from.z);
    poses.push({ id: 'understory', ...from, yaw, pitch: -0.32, mode: 'player', bush });
    poses.push({ id: 'understory-reverse', x: bush.x - 3.2, z: bush.z - 0.8, yaw: yaw + Math.PI, pitch: -0.32, mode: 'player', bush });
  }
  const world = await qa(page, () => { const e = window.__editor, store = e.terrainView.worldStore;
    return { source: 'default procedural world (/?qaVisual=1)', seed: store.generator?.seed ?? e.config.map?.seed ?? null, tileSize: store.tileSize, chunkSize: store.chunkSize }; });
  return { schemaVersion: 1, createdAt: new Date().toISOString(), world,
    origin, originBiomeId: start.actualBiomeId, target, poses, viewport: VIEWPORT, deviceScaleFactor: 1,
    lights: DRY_LIGHTS, weatherPasses: WEATHER_PASSES, weatherWarmSeconds: WEATHER_WARM_SECONDS, sky: 'highfield preset, day/night clock paused' };
}

async function still(page, file, report, meta) {
  if (!await qa(page, () => window.__worldVisualQa.setCaptureUi(true))) throw new Error('Clean capture mode was blocked.');
  try {
    const before = await snapshot(page);
    if (!before.ready || !before.assetIntegrity?.ready || !before.clock?.paused) throw new Error('Capture state is not ready or clock is not paused.');
    const pose = meta.requestedPose;
    if (pose && Math.hypot(before.canonical.x - pose.x, before.canonical.z - pose.z) > POSE_TOLERANCE) throw new Error('Camera position mismatch.');
    const captureStarted = performance.now();
    await captureWorldCanvas(page, path.join(out, 'stills', file));
    const captureMs = performance.now() - captureStarted;
    const state = await snapshot(page);
    if (!state.ready || !state.assetIntegrity?.ready) throw new Error('Readiness lost during capture.');
    if (Math.hypot(state.canonical.x - before.canonical.x, state.canonical.z - before.canonical.z, state.cameraY - before.cameraY) > POSE_TOLERANCE ||
      state.quaternion.some((value, index) => Math.abs(value - before.quaternion[index]) > 0.0001)) throw new Error('Camera moved during capture.');
    report.stills.push({ path: `stills/${file}`, sha256: await fileHash(path.join(out, 'stills', file)), ...meta, timing: { ...meta.timing, captureMs }, state });
  } finally {
    await qa(page, () => window.__worldVisualQa.setCaptureUi(false));
  }
}

async function setLight(page, light) {
  await qa(page, l => window.__worldVisualQa.setLighting(l), { preset: light.preset, hour: light.hour, weather: light.weather ?? 'off' });
  return qa(page, () => window.__worldVisualQa.settleLighting());
}

async function recordFlyOut(page, pose) {
  // Free flight disables the player motor: prepare destination collision on the ground first (prepareVisualPose).
  await cutAndSettle(page, { x: pose.x, z: pose.z, yaw: pose.yaw, pitch: 0, mode: 'player' });
  await cutAndSettle(page, { ...pose, heightAboveGround: 8 });
  await setLight(page, DRY_LIGHTS.day);
  return qa(page, async () => {
    const e = window.__editor, camera = e.viewModeController.freeFly.camera, samples = [];
    const back = { x: Math.sin(camera.rotation.y), z: Math.cos(camera.rotation.y) };
    const start = e.terrainView.floatingOrigin.toCanonical(camera.position.x, camera.position.z);
    let last = performance.now(), elapsed = 0, frames = 0;
    while (elapsed < 20) {
      const now = await new Promise(r => requestAnimationFrame(r)), dt = Math.min(.05, (now - last) / 1000); last = now; elapsed += dt; frames++;
      camera.position.x += back.x * 16 * dt; camera.position.z += back.z * 16 * dt; camera.position.y += 2.5 * dt; camera.updateMatrixWorld();
      if (frames % 30 === 0) {
        const d = window.__worldVisualQa.diagnostics();
        samples.push({ elapsed, canonical: d.canonical, origin: d.origin, counters: Object.fromEntries(Object.entries(d.counters).filter(([k]) => /tree|impostor/i.test(k))) });
      }
    }
    const end = e.terrainView.floatingOrigin.toCanonical(camera.position.x, camera.position.z);
    return { durationSeconds: elapsed, frames, travelledMetres: Math.hypot(end.x - start.x, end.z - start.z), start, end, samples };
  });
}

const release = await waitForPerfRunLock(path.join(repo, 'tmp', `perf-browser-${process.platform}.lock`));
const report = { schemaVersion: 1, ...await captureVisualSource(url, repo), harness: await captureVisualHarness(import.meta.url, repo),
  startedAt: new Date().toISOString(), viewport: VIEWPORT, stills: [], motion: {}, failures: [] };
let browser, checkpoint;
try {
  if (report.dirtyFiles.length) throw new Error(`Frozen snapshot server required; dirty: ${report.dirtyFiles.join(', ')}`);
  browser = await chromium.launch({ headless: false, args: BROWSER_ARGS });
  await mkdir(path.join(out, 'stills'), { recursive: true });
  const { page, errors, adapter, context } = await openApp(browser);
  report.adapter = adapter;
  report.browser = { version: browser.version(), userAgent: await page.evaluate(() => navigator.userAgent), devicePixelRatio: await page.evaluate(() => devicePixelRatio) };
  let manifest;
  if (existsSync(posesFile)) manifest = JSON.parse(await readFile(posesFile, 'utf8'));
  else { manifest = await buildPoses(page); await writeFile(posesFile, JSON.stringify(manifest, null, 2)); }
  report.poseManifest = { path: posesFile, sha256: await fileHash(posesFile) };
  if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.poses) || !manifest.poses.length) throw new Error('Invalid pose manifest.');
  const ids = manifest.poses.map(p => p.id);
  if (ids.some(id => typeof id !== 'string' || !/^[a-z0-9][a-z0-9_-]*$/i.test(id)) || new Set(ids).size !== ids.length) throw new Error('Invalid pose IDs.');
  if (poseIds.some(id => !ids.includes(id))) throw new Error('Unknown pose selection.');
  if (species && String(manifest.target?.speciesId) !== species || targetId && manifest.target?.stableId !== targetId) throw new Error('Saved manifest target mismatch.');
  const poses = manifest.poses.filter(p => !poseIds.length || poseIds.includes(p.id));
  report.selection = { stillsOnly, poseIds: poses.map(p => p.id), lightIds: selectedLights, species, targetId };
  checkpoint = openRunCheckpoint(path.join(out, 'checkpoint.json'), {
    sourceSha: report.sourceSha, snapshot: report.sourceSnapshot?.sha256 ?? null, poses: report.poseManifest.sha256,
    selection: report.selection, motionOnly,
  }, { resume });
  if (resume) console.log(checkpoint.stale ? 'Tree scenes: checkpoint is for another source or selection; starting over.' : `Tree scenes: resuming with ${checkpoint.resumed} finished units.`);
  // A unit is kept only while its files are still on disk.
  const finished = (id, files) => { const unit = checkpoint.get(id); return unit && files(unit).every(file => existsSync(path.join(out, file))) ? unit : null; };
  const finishedStill = file => finished(`still:${file}`, unit => [unit.path]);
  // Nearest poses first: cuts inside the resident window keep their chunks; far ones go last.
  const byDistance = [...poses].sort((a, b) => (a.targetDistance ?? 0) - (b.targetDistance ?? 0));
  for (const pose of motionOnly ? [] : byDistance) {
    const pending = selectedLights.filter(name => !finishedStill(`${pose.id}-${name}.png`));
    for (const name of selectedLights) if (!pending.includes(name)) report.stills.push(finishedStill(`${pose.id}-${name}.png`));
    if (!pending.length) continue;
    console.log(`Tree scenes: ${pose.id}`);
    try {
      const cutStarted = performance.now();
      const readiness = await cutAndSettle(page, pose);
      const poseMs = performance.now() - cutStarted;
      for (const name of pending) {
        const light = DRY_LIGHTS[name];
        const lightStarted = performance.now();
        const lighting = await setLight(page, light);
        // poseMs is cut + settle wall time; settle splits it into preparation, compile, upload and waiting.
        const timing = { poseMs, lightingMs: performance.now() - lightStarted, settle: readiness.timing, firstReadyMs: readiness.firstReadyMs };
        await still(page, `${pose.id}-${name}.png`, report, { pose: pose.id, light: name, readinessWaitMs: readiness.waitedMs, lightingStableFrames: lighting.stableFrames, requestedPose: pose, target: manifest.target, timing });
        checkpoint.put(`still:${pose.id}-${name}.png`, report.stills.at(-1));
      }
    } catch (error) { report.failures.push({ pose: pose.id, error: error.message }); }
  }
  for (const [name, light] of (motionOnly || stillsOnly) ? [] : WEATHER_PASSES) {
    // A weather pass is one unit: its stills depend on the warm-up before them.
    const done = finished(`weather:${name}`, unit => unit.stills.map(s => s.path));
    if (done) { report.motion[`${name}-warm`] = done.warm; report.stills.push(...done.stills); continue; }
    console.log(`Tree scenes: weather ${name}`);
    const first = report.stills.length;
    try {
      await setLight(page, light);
      report.motion[`${name}-warm`] = await qa(page, s => window.__worldVisualQa.warmWeather(s), WEATHER_WARM_SECONDS);
      for (const pose of manifest.poses.filter(p => ['forest-wide', 'bark-close', 'crown-mid', 'transition-overview', 'understory'].includes(p.id))) {
        await cutAndSettle(page, pose);
        await still(page, `${pose.id}-${name}.png`, report, { pose: pose.id, light: name, weatherOrder: WEATHER_PASSES.map(([n]) => n) });
      }
      checkpoint.put(`weather:${name}`, { warm: report.motion[`${name}-warm`], stills: report.stills.slice(first) });
    } catch (error) { report.failures.push({ pose: `weather-${name}`, error: error.message }); }
  }
  report.errors = errors.snapshot();
  await context.close();

  // Motion is recorded in its own context; recordings are never timing evidence.
  // All clips share one boot and one video (each boot is a cold load); a clip is a span of it.
  await mkdir(path.join(out, 'motion'), { recursive: true });
  let motion = null;
  const clips = [];
  const record = async (id, run) => {
    if (stillsOnly || (motionOnly && !motionOnly.includes(id))) return;
    const done = finished(`motion:${id}`, unit => [unit.video.path, ...(unit.frames ?? []).map(f => f.path)]);
    if (done) { report.motion[id] = done; return; }
    console.log(`Tree scenes: motion ${id}`);
    if (!motion) {
      const startedAt = performance.now();
      motion = { ...await openApp(browser, { recordVideo: { dir: path.join(out, 'motion'), size: VIEWPORT } }), startedAt };
    }
    const before = motion.errors.snapshot(), startSeconds = (performance.now() - motion.startedAt) / 1000;
    let ok = false;
    try { report.motion[id] = await run(motion.page); ok = true; }
    catch (error) { report.failures.push({ pose: `motion-${id}`, error: error.message }); }
    const after = motion.errors.snapshot();
    report.motion[id] = { ...report.motion[id], startSeconds, endSeconds: (performance.now() - motion.startedAt) / 1000,
      errors: { count: after.count - before.count, errors: after.errors.slice(before.errors.length), truncated: after.truncated } };
    clips.push({ id, ok });
  };
  const closeMotion = async () => {
    if (!motion) return;
    const video = motion.page.video(); await motion.context.close();
    const file = path.join(out, 'motion', 'motion.webm'); await rename(await video.path(), file);
    const sha256 = await fileHash(file);
    for (const { id, ok } of clips) {
      const clip = report.motion[id];
      clip.video = { path: 'motion/motion.webm', sha256, startSeconds: clip.startSeconds, endSeconds: clip.endSeconds };
      if (ok && !clip.errors.count) checkpoint.put(`motion:${id}`, clip);
    }
  };
  const byId = id => manifest.poses.find(p => p.id === id);
  // First, while the floating origin is still the boot's: later clips' cuts move it.
  // floatingOriginThreshold is 4096 m: start 56 m short of it and retreat along +x (yaw π/2) so the origin rebases mid-clip.
  await record('rebase-fly', page => recordFlyOut(page, { x: 4040, z: origin.z, yaw: Math.PI / 2, pitch: -0.15, mode: 'fly', fov: 60 }));
  await record('wind-crown', async page => {
    await cutAndSettle(page, byId('crown-mid')); await setLight(page, DRY_LIGHTS.day);
    await mkdir(path.join(out, 'motion', 'wind-crown-frames'), { recursive: true });
    const frames = [];
    for (let i = 1; i <= 16; i++) {
      const file = `motion/wind-crown-frames/${String(i).padStart(3, '0')}.png`;
      await captureWorldCanvas(page, path.join(out, file)); frames.push({ path: file, state: await snapshot(page) });
      await page.waitForTimeout(250);
    }
    return { frames };
  });
  await record('wind-bark', async page => {
    await cutAndSettle(page, byId('bark-close')); await setLight(page, DRY_LIGHTS['low-sun']);
    await mkdir(path.join(out, 'motion', 'wind-bark-frames'), { recursive: true });
    const frames = [];
    for (let i = 1; i <= 16; i++) {
      const file = `motion/wind-bark-frames/${String(i).padStart(3, '0')}.png`;
      await captureWorldCanvas(page, path.join(out, file)); frames.push({ path: file, state: await snapshot(page) });
      await page.waitForTimeout(250);
    }
    return { frames };
  });
  await record('walk', async page => {
    await setLight(page, DRY_LIGHTS.day);
    const startPose = { ...byId('forest-wide'), mode: 'player' }; delete startPose.targetDistance;
    const result = await qa(page, p => window.__worldVisualQa.runMotion({ startPose: p }), startPose);
    const frames = result.frames ?? [];
    const origins = [...new Set(frames.map(f => JSON.stringify(f.origin)))].length;
    return { frameCount: frames.length, distinctOriginStates: origins, first: frames[0], last: frames.at(-1), summary: { ...result, frames: undefined } };
  });
  await record('fly-out', page => recordFlyOut(page, byId('crown-mid').mode === 'fly' ? byId('crown-mid') : { ...byId('crown-mid'), mode: 'fly', fov: 60 }));
  await closeMotion();
  if (stillsOnly && report.stills.length !== poses.length * selectedLights.length) throw new Error('Incomplete still capture matrix.');
  const end = await captureVisualSource(url, repo);
  report.sourceStable = visualSourceStayedFixed(report, end);
} catch (error) { report.failure = error.stack; process.exitCode = 1; }
finally {
  await browser?.close(); release(); report.finishedAt = new Date().toISOString();
  // Where the suite's wall time went: pose cut + settle (once per pose), lighting and capture per still.
  const timed = report.stills.filter(still => still.timing);
  const sum = key => timed.reduce((total, still) => total + (still.timing[key] ?? 0), 0);
  const poseMs = [...new Map(timed.map(still => [still.pose, still.timing.poseMs ?? 0])).values()].reduce((a, b) => a + b, 0);
  report.timingSummary = { totalMs: Date.parse(report.finishedAt) - Date.parse(report.startedAt), poseMs, lightingMs: sum('lightingMs'), captureMs: sum('captureMs') };
  report.passed = !report.failure && report.failures.length === 0 && report.sourceStable === true && (report.errors?.count ?? 0) === 0;
  if (!report.passed) process.exitCode = 1;
  await writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  // Every reason `passed` can be false, so a failed run says why (item 44 printed only `failures: []`).
  const firstError = report.errors?.errors?.[0]?.message?.split('\n')[0];
  console.log(JSON.stringify({ passed: report.passed, stills: report.stills.length, failures: report.failures, failure: report.failure,
    sourceStable: report.sourceStable, browserErrors: report.errors?.count ?? 0, firstError }, null, 2));
}
