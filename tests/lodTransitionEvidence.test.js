import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyFadeRow, FADE_ROW } from '../src/render/lodFadeRows.js';
import { encodeFade } from '../src/editor/stylized/lod/timedFade.js';
import { LodDirectSubmissionDiagnostics, instanceRowBytes, sharedGeometryBytes } from '../src/render/LodDirectSubmissionDiagnostics.js';
import { TerrainSubmissionTiming } from '../src/render/TerrainSubmissionTiming.js';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';
import { buildLodTransitionEvidence, linearFit } from '../src/editor/performance/qa/LodTransitionEvidence.js';
import { blockMeans, summarizeCoverage } from '../scripts/lib/transition-coverage.mjs';
import { coverageStep } from '../scripts/lib/lod-revisit-coverage.mjs';

test('fade rows read the direction timedFade encodes', () => {
  assert.equal(classifyFadeRow(encodeFade({ from: 0, at: 1000, target: 1 }, 1100)), FADE_ROW.incoming);
  assert.equal(classifyFadeRow(encodeFade({ from: 1, at: 1000, target: 0 }, 1100)), FADE_ROW.outgoing);
  assert.equal(classifyFadeRow(-encodeFade({ from: 1, at: 1000, target: 0 }, 1100)), FADE_ROW.outgoing);
  assert.equal(classifyFadeRow(-1), FADE_ROW.full);
  assert.equal(classifyFadeRow(0), FADE_ROW.zero);
  assert.equal(classifyFadeRow(0.4), FADE_ROW.partial);
});

function instancedDraw(rows) {
  const dither = { array: new Float32Array(rows.flatMap(row => [row, 0, 0])), itemSize: 3, count: rows.length };
  const attributes = {
    position: { array: new Float32Array(36) },
    instanceDither: { ...dither, isInstancedBufferAttribute: true },
    instanceMatrix: { array: new Float32Array(16 * rows.length), itemSize: 16, isInstancedBufferAttribute: true },
  };
  const geometry = { index: { count: 12, array: new Uint16Array(12) }, attributes,
    getAttribute: key => attributes[key] ?? null };
  return { geometry, object: { isInstancedMesh: true, count: rows.length } };
}

test('transition extras count outgoing and zero rows, transition-only draws and pinned bytes once a frame', () => {
  PerfCounters.reset();
  let frame = 1;
  const diagnostics = new LodDirectSubmissionDiagnostics(() => frame);
  const out = encodeFade({ from: 1, at: 0, target: 0 }, 50);
  const incoming = encodeFade({ from: 0, at: 0, target: 1 }, 50);
  const mixed = instancedDraw([1, out, incoming, 0]);
  const leaving = instancedDraw([out, 0]);
  const rowBytes = instanceRowBytes(mixed.geometry);
  assert.equal(rowBytes, (3 + 16) * 4);
  assert.equal(sharedGeometryBytes(leaving.geometry), 36 * 4 + 12 * 2);
  diagnostics.observe(mixed);
  diagnostics.observe(leaving);
  diagnostics.observe(leaving); // a second pass in the same frame
  assert.equal(PerfCounters.get('lodTransitionOutgoingInstances'), 3);
  assert.equal(PerfCounters.get('lodTransitionOutgoingTriangles'), 12);
  assert.equal(PerfCounters.get('lodDirectZeroFadeTriangles'), 12);
  assert.equal(PerfCounters.get('lodTransitionExtraDraws'), 2);
  assert.equal(PerfCounters.get('lodTransitionExtraTriangles'), 4 * 2 + 4 * 2 * 2);
  const pinned = 2 * rowBytes + 2 * rowBytes + sharedGeometryBytes(leaving.geometry);
  assert.equal(PerfCounters.get('lodTransitionPinnedBytes'), pinned);
  frame = 2;
  diagnostics.observe(leaving);
  assert.equal(PerfCounters.get('lodTransitionPinnedBytes'), pinned + 2 * rowBytes + sharedGeometryBytes(leaving.geometry));
  PerfCounters.reset();
});

test('terrain submissions are cold on a slot\'s first geometry and warm after', () => {
  const counters = { values: {}, inc(k, v = 1) { this.values[k] = (this.values[k] ?? 0) + v; },
    set(k, v) { this.values[k] = v; }, get(k) { return this.values[k] ?? 0; } };
  let now = 0;
  const timing = new TerrainSubmissionTiming(() => now, counters);
  const slot = { name: 'terrain-slot-3', geometry: {} };
  const draw = ms => timing.measure(slot, () => { now += ms; return 'drawn'; });
  assert.equal(draw(30), 'drawn');
  draw(2);
  slot.geometry = {};
  draw(12);
  timing.measure({ name: 'stylized-pine-near-1' }, () => { now += 50; });
  assert.deepEqual(counters.values, { terrainColdSubmissions: 2, terrainColdSubmissionCpuMs: 42,
    terrainColdSubmissionMaxCpuMs: 30, terrainWarmSubmissions: 1, terrainWarmSubmissionCpuMs: 2 });
});

test('transition evidence estimates incremental GPU time and summarises pinned bytes and cold terrain', () => {
  const frames = [], gpu = [];
  for (let i = 0; i < 20; i++) {
    const extra = i % 2 ? 2e6 : 0;
    frames.push({ index: i, timestamp: i * 10, dt: 10, countersDelta: { lodTransitionExtraTriangles: extra,
      lodTransitionPinnedBytes: extra ? 4096 : 0, lodTransitionExtraDraws: extra ? 3 : 0,
      ...(i === 4 ? { terrainColdSubmissions: 2, terrainColdSubmissionCpuMs: 80 } : {}),
      terrainWarmSubmissions: 10, terrainWarmSubmissionCpuMs: 1 } });
    gpu.push({ timestamp: i * 10, totalMs: 4 + extra / 1e6 * 0.5 });
  }
  const evidence = buildLodTransitionEvidence(frames, gpu);
  assert.equal(evidence.incrementalGpu.medianDeltaGpuMs, 1);
  assert.equal(evidence.incrementalGpu.msPerMillionExtraTriangles, 0.5);
  assert.equal(evidence.submissions.framesWithExtras, 10);
  assert.equal(evidence.submissions.pinnedBytes.max, 4096);
  assert.equal(evidence.coldTerrain.meanColdCpuMs, 40);
  assert.equal(evidence.coldTerrain.worstFrame.frameIndex, 4);
  assert.equal(evidence.coldTerrain.meanWarmCpuMs, 0.1);
  const sparse = buildLodTransitionEvidence(frames.slice(0, 4), gpu.slice(0, 4));
  assert.equal(sparse.incrementalGpu.medianDeltaGpuMs, null);
  assert.equal(linearFit([[1, 1], [1, 2]]), null);
});

function image(width, height, paint) {
  const data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(paint(x, y), (y * width + x) * 3);
  return { blocks: blockMeans({ data, width, height, channels: 3 }, 8) };
}

test('revisit coverage finds held-pose holes and ignores blocks unstable between references', () => {
  const tree = (x, y) => x >= 16 && x < 32 && y >= 16 && y < 32;
  const scene = flicker => (x, y) => y < 8 ? [flicker, flicker, 255] : tree(x, y) ? [30, 90, 30] : [120, 100, 70];
  const references = [image(64, 64, scene(100)), image(64, 64, scene(200))];
  const hole = image(64, 64, (x, y) => tree(x, y) ? [120, 100, 70] : scene(50)(x, y));
  const whole = image(64, 64, scene(10));
  const summary = summarizeCoverage(references, [{ ms: 0, ...hole }, { ms: 250, ...whole }, { ms: 500, ...whole }]);
  assert.equal(summary.blocks, 64);
  assert.equal(summary.stableBlocks, 56);
  assert.equal(summary.firstFrameMissing, 4 / 56);
  assert.equal(summary.coveredFromMs, 250);
  assert.equal(summary.passed, false);
  assert.equal(summary.recovered, true);
  const late = summarizeCoverage(references, [{ ms: 0, ...whole }, { ms: 250, ...hole }]);
  assert.equal(late.recovered, false);
  assert.equal(late.firstCoveredMs, 0);
});

test('coverage shots take references late in the first visit and frames after the return', () => {
  const state = { references: 0 };
  assert.equal(coverageStep({ phase: 'first-visit', elapsedSeconds: 1 }, 5, state), null);
  assert.equal(coverageStep({ phase: 'first-visit', elapsedSeconds: 4 }, 5, state), 'reference');
  assert.equal(coverageStep({ phase: 'return', elapsedSeconds: 0 }, 5, state), null);
  state.references = 2;
  assert.equal(coverageStep({ phase: 'cold-region', elapsedSeconds: 1 }, 5, state), null);
  assert.equal(coverageStep({ phase: 'revisit-hold', elapsedSeconds: 1 }, 5, state), 'frame');
});
