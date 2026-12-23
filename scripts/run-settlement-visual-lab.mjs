import { captureFingerprint, sha256 } from './lib/settlement-lab-review.mjs';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { prepareVisualPose } from './lib/world-visual-prepare-pose.mjs';
import { captureWorldCanvas } from './lib/world-visual-canvas.mjs';
import { createBrowserErrorMonitor } from './lib/perf-browser-errors.mjs';
import { qaBrowserLaunchOptions } from './lib/perf-environment.mjs';
import { waitForPerfRunLock } from './perf-run-lock.mjs';
import { lookMetrics } from './lib/look-metrics.mjs';
import { compareRenderedImages } from './lib/rendered-image-metrics.mjs';
import { captureVisualSource } from './lib/world-visual-source.mjs';
import {
  GOLDEN_STREET_SHORTCUT_SCENES,
  SETTLEMENT_LAB_CONDITIONS,
  SETTLEMENT_LAB_DIAGNOSTIC_MODES,
  SETTLEMENT_LAB_SCENE_IDS,
} from '../src/editor/performance/qa/SettlementVisualLabPoses.js';
import {
  evaluateSettlementLabGates,
  validateStrictComparison,
} from '../src/editor/performance/qa/SettlementLabGates.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values: args } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:5174' },
    out: { type: 'string', default: `docs/qa/settlement-visual-lab/${new Date().toISOString().slice(0, 10)}` },
    burg: { type: 'string', default: '18' },
    viewport: { type: 'string', default: '2560x1440' },
    'camera-mode': { type: 'string', default: 'plan' },
    'locked-cameras': { type: 'string' },
    scenes: { type: 'string' },
    golden: { type: 'boolean', default: false },
    conditions: { type: 'string' },
    'all-conditions': { type: 'boolean', default: false },
    diagnostics: { type: 'string' },
    'full-diagnostics': { type: 'boolean', default: false },
    'diagnostic-scene': { type: 'string', default: 'main-street' },
    compare: { type: 'string' },
    'strict-compare': { type: 'boolean', default: false },
    'strict-clean': { type: 'boolean', default: false },
    'release-acceptance': { type: 'boolean', default: false },
    traversal: { type: 'boolean', default: false },
    'traversal-seconds': { type: 'string', default: '6' },
    frames: { type: 'string', default: '24' },
  },
});

const burgId = Number(args.burg);
if (!Number.isInteger(burgId) || burgId < 1) throw new Error(`Invalid --burg id: ${args.burg}`);
const [vpW, vpH] = args.viewport.split('x').map(Number);
if (!Number.isInteger(vpW) || !Number.isInteger(vpH) || vpW < 640 || vpH < 360) {
  throw new Error(`Invalid --viewport (expected WxH): ${args.viewport}`);
}
const cameraMode = args['camera-mode'];
if (!['plan', 'locked'].includes(cameraMode)) throw new Error(`Invalid --camera-mode: ${cameraMode}`);
const telemetryFrames = Math.max(4, Math.min(120, Number(args.frames) || 24));
const traversalSeconds = Math.max(2, Math.min(30, Number(args['traversal-seconds']) || 6));

const selectedScenes = args.scenes
  ? args.scenes.split(',').map((s) => s.trim()).filter(Boolean)
  : (args.golden ? [...GOLDEN_STREET_SHORTCUT_SCENES] : [...SETTLEMENT_LAB_SCENE_IDS]);
for (const id of selectedScenes) {
  if (!SETTLEMENT_LAB_SCENE_IDS.includes(id)) throw new Error(`Unknown settlement lab scene: ${id}`);
}

const selectedConditions = args.conditions
  ? args.conditions.split(',').map((s) => s.trim()).filter(Boolean)
  : (args['all-conditions'] ? Object.keys(SETTLEMENT_LAB_CONDITIONS) : ['midday']);
for (const id of selectedConditions) {
  if (!(id in SETTLEMENT_LAB_CONDITIONS)) throw new Error(`Unknown settlement lab condition: ${id}`);
}

const diagnosticModes = args.diagnostics
  ? args.diagnostics.split(',').map((s) => s.trim()).filter(Boolean)
  : (args['full-diagnostics'] ? SETTLEMENT_LAB_DIAGNOSTIC_MODES.filter((m) => m !== 'D00') : []);

for (const values of [selectedScenes, selectedConditions, diagnosticModes]) {
  if (new Set(values).size !== values.length) throw new Error('Duplicate scene, condition or diagnostic.');
}
const fullDiagnostics = SETTLEMENT_LAB_DIAGNOSTIC_MODES.filter((m) => m !== 'D00');
if (diagnosticModes.some((m) => !fullDiagnostics.includes(m))) throw new Error('Unknown diagnostic mode.');
const baselineDir = args.compare ? path.dirname(path.resolve(root, args.compare)) : null;
const baselineReport = args.compare
  ? JSON.parse(await readFile(path.resolve(root, args.compare), 'utf8'))
  : null;
const strictCompare = Boolean(args['strict-compare'] || (args.compare && (cameraMode === 'locked' || args['release-acceptance'])));
const lockedCameraPoses = args['locked-cameras']
  ? JSON.parse(await readFile(path.resolve(root, args['locked-cameras']), 'utf8'))
  : (cameraMode === 'locked' ? baselineReport?.resolvedPoses ?? null : null);
if (cameraMode === 'locked' && !lockedCameraPoses) {
  throw new Error('--camera-mode locked requires --locked-cameras <file> or --compare <baseline-report.json>.');
}

if (args['release-acceptance'] && (vpW !== 2560 || vpH !== 1440 || !args.traversal || !args['all-conditions'] || !args['full-diagnostics'] || telemetryFrames !== 120 || traversalSeconds !== 30 || diagnosticModes.length !== fullDiagnostics.length || !selectedScenes.includes(args['diagnostic-scene']) || selectedScenes.length !== SETTLEMENT_LAB_SCENE_IDS.length || selectedConditions.length !== Object.keys(SETTLEMENT_LAB_CONDITIONS).length)) {
  throw new Error('Release acceptance requires 1440p, all scenes/conditions, full diagnostics, 120 telemetry frames and 30 seconds of traversal.');
}
if (!selectedScenes.length || !selectedConditions.length) throw new Error('Select at least one scene and condition.');
const expectedShotCount = selectedScenes.length * selectedConditions.length
  + (selectedScenes.includes(args['diagnostic-scene']) ? diagnosticModes.length : 0);

const out = path.resolve(root, args.out);
await mkdir(out, { recursive: true });
await mkdir(path.join(root, 'tmp'), { recursive: true });

const report = {
  kind: 'settlement-visual-lab',
  version: 2,
  startedAt: new Date().toISOString(),
  burgId,
  cameraMode,
  strictCompare,
  releaseAcceptance: args['release-acceptance'],
  viewport: { width: vpW, height: vpH },
  scenes: selectedScenes,
  conditions: selectedConditions,
  diagnosticModes,
  diagnosticScene: args['diagnostic-scene'],
  expectedShotCount,
  compareAgainst: args.compare ?? null,
  qualityAcceptanceNote: 'pixelDelta is change-detection telemetry only; visual quality acceptance requires screenshot inspection + telemetry/invariant gates.',
  shots: [],
};

const save = () => writeFile(path.join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
const images = new Map();
let browser, monitor;
const release = await waitForPerfRunLock(path.join(root, 'tmp', `perf-browser-${process.platform}.lock`));

async function loadRawImage(pngPath) {
  const { data, info } = await sharp(pngPath).removeAlpha().resize(480, 270, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
}

async function captureShot(page, { name, pose, condition, mode = 'D00' }) {
  const entry = { name, scene: pose.id, condition: condition.id, mode, pose, captured: false };
  report.shots.push(entry);
  console.log(`Capture ${name}`);
  try {
    const modeSwitchStart = Date.now();
    await page.evaluate((m) => window.__worldVisualQa.setDiagnosticMode(m), mode);
    await page.evaluate(() => {
      window.__worldVisualQa.setCaptureUi(true);
      window.__worldVisualQa.setAvatarVisible(false);
    });
    await page.waitForTimeout(mode === 'D00' ? 900 : 450);
    entry.modeSwitchMs = Date.now() - modeSwitchStart;
    entry.telemetry = await page.evaluate((frames) => window.__worldVisualQa.measureFrameTelemetry({ frames }), telemetryFrames);
    const png = path.join(out, `${name}.png`);
    await captureWorldCanvas(page, png);
    entry.imageSha256 = sha256(await readFile(png));
    await sharp(png).resize(960, 540).jpeg({ quality: 84 }).toFile(path.join(out, `${name}.jpg`));
    const raw = await loadRawImage(png);
    images.set(name, raw);
    entry.metrics = lookMetrics(raw.data, raw.width, raw.height);
    entry.captured = true;
    entry.passed = true;

    if (baselineDir && baselineReport) {
      const baseShot = baselineReport.shots?.find((s) => s.name === name);
      if (!baseShot) {
        entry.comparison = { missingBaselineShot: true };
        if (strictCompare) {
          entry.comparisonFailed = true;
          entry.passed = false;
          entry.failure = `Strict compare failed: baseline report missing shot ${name}`;
        }
      } else {
        const contractMismatches = validateStrictComparison(entry, baseShot, {
          baselineReport,
          burgId,
          viewport: report.viewport,
        });
        try {
          const baseRaw = await loadRawImage(path.join(baselineDir, `${name}.png`));
          const diff = compareRenderedImages(baseRaw, raw);
          entry.comparison = {
            pixelDelta: { meanChannelDelta: diff.meanColorError },
            deltaAvgFrameMs: Number.isFinite(entry.telemetry?.avgFrameMs) && Number.isFinite(baseShot.telemetry?.avgFrameMs)
              ? Number((entry.telemetry.avgFrameMs - baseShot.telemetry.avgFrameMs).toFixed(2))
              : null,
            deltaCallsPerFrame: Number.isFinite(entry.telemetry?.render?.calls) && Number.isFinite(baseShot.telemetry?.render?.calls)
              ? entry.telemetry.render.calls - baseShot.telemetry.render.calls
              : null,
            contractMismatches,
          };
          if (strictCompare && contractMismatches.length > 0) {
            entry.comparisonFailed = true;
            entry.passed = false;
            entry.failure = `Strict compare contract mismatch: ${contractMismatches.join('; ')}`;
          }
        } catch {
          entry.comparison = { missingBaselineImage: true, contractMismatches };
          if (strictCompare) {
            entry.comparisonFailed = true;
            entry.passed = false;
            entry.failure = `Strict compare failed: missing baseline image ${name}.png`;
          }
        }
      }
    }
  } catch (error) {
    entry.captureFailure = error.stack ?? String(error);
    entry.failure = entry.captureFailure;
    entry.passed = false;
  }
  await save();
}

try {
  const source = await captureVisualSource(args.url, root);
  report.source = source;
  report.commitSha = source.sourceSha ?? null;
  report.dirtyWorkingTree = (source.dirtyFiles?.length ?? 0) > 0;
  if ((args['strict-clean'] || args['release-acceptance']) && report.dirtyWorkingTree) {
    throw new Error(`Strict clean mode rejected dirty working tree: ${source.dirtyFiles.join(', ')}`);
  }

  const startupStart = Date.now();
  browser = await chromium.launch({
    headless: false,
    ...qaBrowserLaunchOptions(),
    args: [
      '--enable-unsafe-webgpu',
      '--ignore-gpu-blocklist',
      '--use-angle=default',
      '--disable-features=CalculateNativeWinOcclusion',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ],
  });
  const page = await browser.newPage({ viewport: report.viewport, deviceScaleFactor: 1 });
  monitor = createBrowserErrorMonitor(page);
  await page.goto(`${args.url}/?qaVisual=1&gpuTimings=1`, { waitUntil: 'domcontentloaded', timeout: 600000 });
  await page.waitForFunction(() => !!window.__worldVisualQa, null, { timeout: 600000 });
  report.startupMs = Date.now() - startupStart;
  report.adapter = await page.evaluate(async () => {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance', featureLevel: 'compatibility' });
    return {
      vendor: adapter?.info.vendor,
      architecture: adapter?.info.architecture,
      description: adapter?.info.description,
      fallback: !!(adapter?.info.isFallbackAdapter ?? adapter?.isFallbackAdapter),
      backend: window.__editor.terrainView.rendererBackendStatus.mode,
    };
  });
  if (
    report.adapter.backend !== 'webgpu'
    || report.adapter.fallback
    || /swiftshader|lavapipe|llvmpipe|warp|basic render/i.test(JSON.stringify(report.adapter))
  ) {
    throw new Error('Hardware WebGPU required for settlement visual lab.');
  }

  const worldLoadStart = Date.now();
  await page.evaluate(() => window.__worldVisualQa.loadWorld('ilondar'));
  report.worldLoadMs = Date.now() - worldLoadStart;
  report.foundationStatus = await page.evaluate((id) => window.__worldVisualQa.settlementLabFoundationStatus(id), burgId);
  const resolvedPoses = cameraMode === 'locked'
    ? lockedCameraPoses
    : await page.evaluate((id) => window.__worldVisualQa.settlementLabPoses(id), burgId);
  report.resolvedPoses = resolvedPoses;
  await save();

  for (const sceneId of selectedScenes) {
    const pose = resolvedPoses[sceneId];
    if (!pose) throw new Error(`Missing pose for scene ${sceneId} in ${cameraMode} mode.`);
    for (const condId of selectedConditions) {
      const condition = SETTLEMENT_LAB_CONDITIONS[condId];
      await page.evaluate(() => window.__worldVisualQa.setDiagnosticMode('D00'));
      await page.evaluate((shot) => window.__worldVisualQa.setLighting(shot), condition);
      await prepareVisualPose(page, pose, { minimumMs: 6000, timeoutMs: 300000 });
      await page.evaluate((shot) => window.__worldVisualQa.setLighting(shot), condition);
      if (condition.weather !== 'off') await page.evaluate(() => window.__worldVisualQa.warmWeather(8));
      await captureShot(page, { name: `${sceneId}-${condId}-D00`, pose, condition, mode: 'D00' });

      if (diagnosticModes.length && sceneId === args['diagnostic-scene'] && condId === selectedConditions[0]) {
        for (const mode of diagnosticModes) {
          await captureShot(page, { name: `${sceneId}-${condId}-${mode}`, pose, condition, mode });
        }
        await page.evaluate(() => window.__worldVisualQa.setDiagnosticMode('D00'));
      }
    }
  }

  if (args.traversal) {
    const startPose = resolvedPoses['main-street'] ?? resolvedPoses[selectedScenes[0]];
    await page.evaluate(() => window.__worldVisualQa.setDiagnosticMode('D00'));
    await page.evaluate((shot) => window.__worldVisualQa.setLighting(shot), SETTLEMENT_LAB_CONDITIONS.midday);
    await prepareVisualPose(page, startPose, { minimumMs: 4000, timeoutMs: 300000 });
    report.traversal = await page.evaluate(
      (seconds) => window.__worldVisualQa.measureTraversal({ durationSeconds: seconds }),
      traversalSeconds,
    );
  }

  const tiles = [];
  const captured = report.shots.filter((shot) => images.has(shot.name));
  for (let i = 0; i < captured.length; i += 1) {
    const { name } = captured[i];
    const tile = await sharp(path.join(out, `${name}.png`)).resize(400, 225).toBuffer();
    const left = (i % 4) * 400;
    const top = Math.floor(i / 4) * 245;
    const label = Buffer.from(`<svg width="400" height="20"><text x="5" y="15" fill="white" font-size="13">${name}</text></svg>`);
    tiles.push({ input: label, left, top }, { input: tile, left, top: top + 20 });
  }
  if (tiles.length) {
    await sharp({
      create: { width: 1600, height: Math.ceil(captured.length / 4) * 245, channels: 3, background: '#15191d' },
    }).composite(tiles).jpeg({ quality: 85 }).toFile(path.join(out, 'contact-sheet.jpg'));
  }
  report.sourceAfterCapture = await captureVisualSource(args.url, root);
} catch (error) {
  report.failure = error.stack ?? String(error);
} finally {
  report.errors = monitor?.snapshot() ?? { count: 0, errors: [] };
  try { await browser?.close(); } finally { release(); }
  report.finishedAt = new Date().toISOString();
  report.captureFingerprint = captureFingerprint(report);
  report.gates = evaluateSettlementLabGates(report);
  report.coverage = {
    expectedShotCount,
    capturedShotCount: report.shots.filter((s) => s.captured).length,
    diagnosticsComplete: diagnosticModes.every((m) => report.shots.some((s) => s.captured && s.mode === m)),
  };
  report.passed = report.gates.acceptancePassed;
  await save();
  if (!report.gates.acceptancePassed) {
    process.exitCode = 1;
  }
}
