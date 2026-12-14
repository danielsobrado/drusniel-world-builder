import test from 'node:test';
import assert from 'node:assert/strict';
import { float, vec2, vec3 } from 'three/tsl';
import {
  meadowBladeArc, meadowBladeDetail, meadowBladeRelief, meadowBladeSeeds, meadowRibbonRotation,
} from '../src/editor/stylized/meadow/meadowBladeForm.js';
import { meadowSunLight } from '../src/editor/stylized/meadow/meadowFoliageMaterial.js';
import { resolveMeadowGrassConfig } from '../src/editor/stylized/meadow/meadowGrassConfig.js';
import { createStableInstances } from '../src/editor/stylized/meadow/meadowGrassGeometry.js';
import { evaluateBladeSilhouette } from '../src/editor/stylized/meadow/meadowGrassShapes.js';
import { MEADOW_SEED_STEP } from '../src/editor/stylized/meadow/meadowStandNodes.js';
import { evaluateShaderNode as evaluate } from './helpers/evaluateShaderNode.js';

test('wind and rest share a bounded arc through calm, cancellation and strong gusts', () => {
  for (const lean of [0, 1e-8, -0.5, 0.9, 1.18, 3]) {
    const bend = vec2(lean * 0.6, lean * 0.8);
    let previous = [0, 0, 0];
    let length = 0;
    for (let i = 0; i <= 20; ++i) {
      const t = i / 20;
      const p = evaluate(meadowBladeArc(bend, float(t), float(t)));
      const a = Math.min(1.18, Math.abs(lean)) * t;
      const chord = a ? t * Math.sin(a) / a : t;
      assert.ok(Math.abs(p[1] - chord * Math.cos(a)) < 0.0001);
      assert.ok(Math.abs(p[0] - Math.sign(lean) * 0.6 * chord * Math.sin(a)) < 0.0001);
      assert.ok(p[1] >= 0 && Math.hypot(...p) <= t + 1e-6);
      length += Math.hypot(...p.map((x, j) => x - previous[j]));
      previous = p;
    }
    assert.ok(Math.abs(length - 1) < 0.001);
  }
});

test('twist preserves the root and ribbon width while close detail fades', () => {
  const turn = t => evaluate(meadowRibbonRotation(vec2(0, 1), float(t), float(-0.9)));
  assert.deepEqual(turn(0), [0, 1]);
  assert.ok(turn(1)[0] < turn(0.5)[0]);
  assert.ok(Math.abs(Math.hypot(...turn(1)) - 1) < 1e-6);
  const relief = (side, height, distance) => evaluate(meadowBladeRelief(
    float(side), float(height), meadowBladeDetail(float(distance)), float(1),
  ));
  assert.equal(relief(-1, 0, 1), 1);
  assert.equal(relief(0, 1, 1), 1);
  assert.ok(relief(0, 0.5, 1) > relief(0.5, 0.5, 1));
  assert.equal(relief(-1, 0.5, 14), 1);
});

test('adjacent stems vary even under identical wind and retain their identity across LODs', () => {
  const seeds = count => {
    const { rotation } = createStableInstances({ count, tileSize: 8 });
    return Array.from({ length: count }, (_, i) => {
      const blade = { rotation: vec2(rotation[i * 2], rotation[i * 2 + 1]), phase: float(1), variation: float(0.5) };
      const { taper, curve } = meadowBladeSeeds(blade);
      return [evaluate(taper), evaluate(curve)];
    });
  };
  const full = seeds(128);
  assert.deepEqual(seeds(32), full.slice(0, 32));
  for (const channel of [0, 1]) {
    assert.equal(new Set(full.map(pair => Math.floor(pair[channel] * 8))).size, 8);
  }
});

test('rye heads spread across the tile instead of following the placement lattice', () => {
  const { position } = createStableInstances({ count: 4096, tileSize: 8 });
  const bins = Array(8).fill(0);
  for (let i = 0; i < 4096; ++i) {
    if ((i * MEADOW_SEED_STEP) % 1 > 0.94) ++bins[Math.floor(position[4 * i] + 4)];
  }
  assert.ok(bins.every(count => count > 12 && count < 48), String(bins));
});

test('slender shoulders and sedge tips taper within the existing fill envelope', () => {
  for (const seed of [0, 0.5, 1]) {
    const width = r => evaluateBladeSilhouette(0, r, seed);
    assert.ok(width(0.24) > width(0) && width(0.24) > width(0.65));
    for (const shape of [0, 1]) {
      assert.equal(evaluateBladeSilhouette(shape, 1, seed), 0);
      let area = 0;
      for (let i = 0; i < 100; ++i) area += evaluateBladeSilhouette(shape, i / 100, seed) / 100;
      assert.ok(area < 0.675);
    }
  }
});

test('shadowed grass loses direct transmission and gust sheen together', () => {
  const sun = (visibility, facing, power) => evaluate(meadowSunLight(
    vec3(visibility), float(facing), vec3(0.3, 0.6, 0.2), float(0.5), float(power), vec3(0.1),
  ));
  assert.deepEqual(sun(0, 1, 1), [0, 0, 0]);
  const bright = sun(1, 1, 1);
  assert.deepEqual(sun(0.5, 1, 1), bright.map(v => v / 2));
  assert.ok(bright[1] > bright[0]);
  assert.ok(sun(1, 0.5, 1)[1] > sun(1, 0.5, 6)[1]);
});

test('meadow blade controls allow zero and reject invalid ranges', () => {
  for (const key of ['bladeTwist', 'heightSpread', 'bladeRelief']) {
    const resolve = value => resolveMeadowGrassConfig({ appearance: { [key]: value } }).appearance[key];
    assert.equal(resolve(0), 0);
    assert.ok(resolve(undefined) > 0);
    for (const invalid of [-1, 1.1, NaN, true]) assert.throws(() => resolve(invalid), new RegExp(key));
  }
});
