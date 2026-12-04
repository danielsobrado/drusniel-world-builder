import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resolvePerfPose, summarizeVegetationCensus } from '../scripts/lib/perf-vegetation-census.mjs';
import { classifyVegetationDraw, projectedDiscPixels } from '../src/editor/performance/qa/VegetationOverdrawCensus.js';

test('classifies vegetation draws by meadow name, view root and tier name', () => {
  assert.deepEqual(classifyVegetationDraw(['meadow-grass-cards-12', 'meadow-grass-cards']), { family: 'meadow', tier: 'cards' });
  assert.deepEqual(classifyVegetationDraw(['meadow-grass-3', 'meadow-grass-blades']), { family: 'meadow', tier: 'blades' });
  const trees = { family: 'trees', tier: null };
  assert.deepEqual(classifyVegetationDraw(['stylized-pine-near-3-0', 'stylized-trees'], trees), { family: 'trees', tier: 'near' });
  assert.deepEqual(classifyVegetationDraw(['stylized-pine-impostor-fallback', 'stylized-trees'], trees), { family: 'trees', tier: 'impostor' });
  assert.deepEqual(classifyVegetationDraw(['stylized-bush-proxy-2-1', 'stylized-bushes'], { family: 'bushes', tier: null }),
    { family: 'bushes', tier: 'proxy' });
  assert.deepEqual(classifyVegetationDraw(['x'], { family: 'groundDetail', tier: 'forestDebris' }), { family: 'groundDetail', tier: 'forestDebris' });
  assert.equal(classifyVegetationDraw(['terrain-slot-4']), null);
});

test('projected discs are clipped to the viewport', () => {
  assert.equal(projectedDiscPixels(50, 50, 10, 100, 100), Math.PI * 100);
  assert.equal(projectedDiscPixels(0, 50, 10, 100, 100), Math.PI * 50);
  assert.equal(projectedDiscPixels(-20, 50, 10, 100, 100), 0);
});

test('summary averages per frame and reports coverage as viewport layers', () => {
  const summary = summarizeVegetationCensus({
    frames: 2, viewport: { width: 100, height: 100 }, camera: null,
    passes: { main: { 'meadow/cards': { draws: 4, instances: 1000, alphaTestedDraws: 4, gpuCulledDraws: 0 } },
      shadow: { 'trees/near': { draws: 6, instances: 20, alphaTestedDraws: 6, gpuCulledDraws: 0 } }, other: {} },
    area: { 'meadow/cards': { alphaTestedPx: 25000, projectedInstances: 400, unknownLayoutDraws: 0, gpuCulledCandidates: false } },
  });
  assert.deepEqual(summary.families['meadow/cards'].main, { draws: 2, instances: 500 });
  assert.equal(summary.families['meadow/cards'].alphaTestedScreenLayers, 2.5);
  assert.equal(summary.families['trees/near'].shadow.draws, 3);
  assert.deepEqual(summary.totals, { mainDraws: 2, shadowDraws: 3, alphaTestedScreenLayers: 2.5 });
  assert.equal(summary.gpuPerFamily.supported, false);
});

test('worst-case poses resolve from the look fixture in degrees', () => {
  const fixture = JSON.parse(fs.readFileSync(new URL('../scripts/fixtures/environment-look-shots.json', import.meta.url), 'utf8'));
  for (const id of ['core-rainforest', 'core-wetland']) {
    const pose = resolvePerfPose(fixture, id);
    assert.ok(Number.isFinite(Number(pose.x)) && Math.abs(Number(pose.yaw)) <= 180, id);
  }
  assert.equal(resolvePerfPose(fixture, 'core-rainforest').yaw, '-44.977');
  assert.throws(() => resolvePerfPose(fixture, 'nowhere'), /Unknown --pose/);
});
