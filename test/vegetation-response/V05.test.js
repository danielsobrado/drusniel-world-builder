import assert from 'node:assert/strict';
import test from 'node:test';
import { float, vec3 } from 'three/tsl';

import { DEFAULT_VEGETATION_RESPONSE_SETTINGS } from '../../src/editor/stylized/forest/vegetationResponseSettings.js';
import { configureVegetationResponse, vegetationResponseSelectorFromLocation, vegetationResponseState } from '../../src/editor/stylized/forest/vegetationResponse.js';
import {
  mossCoverageCpu, mossCoverageGain, vegetationSoilPigment, vegetationSoilPigmentCpu, vegetationSoilSettings,
} from '../../src/editor/stylized/forest/vegetationSoilPigment.js';
import { createTerrainSurfaceEvaluator } from '../../src/editor/stylized/worldSurfaceContext/TerrainSurfaceEvaluator.js';
import { evaluateShaderNode as evaluate } from '../helpers/evaluateShaderNode.js';

const arm = mode => configureVegetationResponse(undefined, { selector: vegetationResponseSelectorFromLocation({ search: `?qaVisual=1&vegetationResponse=${mode}` }, true), log: { info() {} } });
const ground = DEFAULT_VEGETATION_RESPONSE_SETTINGS.ground;
const body = [0.06, 0.14, 0.05], litterColor = [0.16, 0.11, 0.06], base = [0.30, 0.26, 0.20];

const CASES = [
  { name: 'empty field', coverage: 0, canopy: 0, litter: 0, path: 0 },
  { name: 'pine floor', coverage: 0.4, canopy: 0.9, litter: 0.8, path: 0 },
  { name: 'grass border', coverage: 1, canopy: 0.1, litter: 0.2, path: 0 },
  { name: 'trampled path', coverage: 0.8, canopy: 0.7, litter: 0.6, path: 1 },
  { name: 'half path', coverage: 0.8, canopy: 0.7, litter: 0.6, path: 0.5 },
  { name: 'wet bank', coverage: .7, canopy: .3, litter: .1, path: 0, water: .6, rock: .1 },
  { name: 'storm', coverage: .9, canopy: .8, litter: .95, path: .1, snow: .6, rock: .2 },
];

test('an empty field and a trodden path return the original pigment', () => {
  assert.deepEqual(vegetationSoilPigmentCpu(base, { ...CASES[0], body, litterColor }, ground), base);
  assert.deepEqual(vegetationSoilPigmentCpu(base, { ...CASES[3], body, litterColor }, ground), base);
});

test('the shader twin matches the CPU reference within 2/255 on every case', () => {
  arm('V05');
  for (const c of CASES) {
    const node = vegetationSoilPigment(vec3(...base), {
      coverage: float(c.coverage), canopy: float(c.canopy), litter: float(c.litter), free: float(1 - c.path),
      rock: float(c.rock ?? 0), snow: float(c.snow ?? 0), water: float(c.water ?? 0),
      body: vec3(...body), litterColor: vec3(...litterColor),
    }, 'terrain');
    const gpu = evaluate(node);
    const cpu = vegetationSoilPigmentCpu(base, { ...c, body, litterColor }, ground);
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(gpu[i] - cpu[i]) <= 2 / 255, `${c.name} channel ${i}: ${gpu[i]} vs ${cpu[i]}`);
  }
  assert.deepEqual(vegetationResponseState().consumers.V05, ['terrain']);
  arm('off');
});

test('off: the shader keeps its litter step, the evaluator gets no soil settings, moss is unchanged', () => {
  arm('off');
  assert.equal(vegetationSoilPigment(vec3(...base), { coverage: float(1), canopy: float(1), litter: float(1), free: float(1), body: vec3(...body), litterColor: vec3(...litterColor) }, 'terrain'), null);
  assert.equal(vegetationSoilSettings(), null);
  const coverage = float(0.4);
  assert.equal(mossCoverageGain(coverage, { canopy: float(1), wetness: float(1) }, 'rockMoss'), coverage);
  assert.deepEqual(vegetationResponseState().consumers, {});
});

test('evaluator: V05 changes only vegetated soil and leaves a bare, uncovered point as it was', () => {
  const evaluatorOff = createTerrainSurfaceEvaluator({});
  const evaluatorOn = createTerrainSurfaceEvaluator({}, { soilGround: ground });
  const sample = (evaluator, inputs) => evaluator.evaluate({ tileId: 4, tileR: 0.3, tileG: 0.26, tileB: 0.2, ...inputs }, { r: 0, g: 0, b: 0, roughness: 0 });
  const bare = { grassCoverage: 0, canopy: 0, litter: 0 };
  const off = sample(evaluatorOff, bare), on = sample(evaluatorOn, bare);
  for (const key of ['r', 'g', 'b']) assert.ok(Math.abs(off[key] - on[key]) < 1e-12, `bare ${key}`);
  const forest = { grassCoverage: 0.6, canopy: 0.9, litter: 0.8 };
  const forestOff = sample(evaluatorOff, forest), forestOn = sample(evaluatorOn, forest);
  assert.ok(['r', 'g', 'b'].some(key => Math.abs(forestOff[key] - forestOn[key]) > 1e-4), 'a vegetated floor takes the plant body');
  for (const key of ['r', 'g', 'b']) assert.ok(forestOn[key] >= 0 && forestOn[key] <= 1);
});

test('moss coverage grows only under wet shade, saturated, and matches its CPU twin', () => {
  assert.equal(mossCoverageCpu(0.5, { canopy: 0, wetness: 1 }, ground), 0.5);
  assert.equal(mossCoverageCpu(0.5, { canopy: 1, wetness: 0 }, ground), 0.5);
  assert.ok(Math.abs(mossCoverageCpu(0.5, { canopy: 1, wetness: 1 }, ground) - 0.5 * (1 + ground.mossGain)) < 1e-12);
  assert.equal(mossCoverageCpu(0.98, { canopy: 1, wetness: 1 }, { ...ground, mossGain: 1 }), 1);
  arm('V05');
  const gpu = evaluate(mossCoverageGain(float(0.5), { canopy: float(0.8), wetness: float(0.6) }, 'barkMoss'));
  assert.ok(Math.abs(gpu - mossCoverageCpu(0.5, { canopy: 0.8, wetness: 0.6 }, ground)) < 1e-6);
  arm('off');
});

test('negative control: V01 alone neither tints soil nor grows moss', () => {
  arm('V01');
  assert.equal(vegetationSoilSettings(), null);
  const coverage = float(0.4);
  assert.equal(mossCoverageGain(coverage, { canopy: float(1), wetness: float(1) }, 'rockMoss'), coverage);
  arm('off');
});

test('the same masked pigment reaches both the near and fully blended mid terrain', () => {
  const page = { grassWeight: 1, dirtWeight: 0, rockWeight: 0, snowWeight: 0, wetness: .4, shoreline: 0,
    macroR: 1, macroG: 1, macroB: 1 };
  for (const nearMaterialBlend of [0, 1]) {
    const config = { materialBake: { render: { nearMaterialBlend } } };
    const off = createTerrainSurfaceEvaluator(config);
    const on = createTerrainSurfaceEvaluator(config, { soilGround: ground });
    const sample = (evaluator, patch) => evaluator.evaluate({ tileId: 4, tileR: .3, tileG: .26, tileB: .2,
      grassCoverage: .6, canopy: .9, litter: .8, bakeSample: { ...page, ...patch } }, {});
    assert.notDeepEqual(sample(on), sample(off));
    for (const patch of [{ water: 1 }, { shoreline: 1 }, { grassWeight: 0, rockWeight: 1 }, { grassWeight: 0, snowWeight: 1 }]) {
      assert.deepEqual(sample(on, patch), sample(off, patch));
    }
  }
});

test('baked terrain lays the same step from the bake weights, litter at its mean, and nothing on paths, rock or snow', async () => {
  const { applyBakedSoilPigment, BAKED_LITTER_MEAN } = await import('../../src/editor/materials/TerrainBakedSoilPigment.js');
  const floor = { groundCoreColor: '#273c25', litterColor: '#5c4a30' };
  const weights = (r, g, b, a) => ({ r: float(r), g: float(g), b: float(b), a: float(a) });
  const color = vec3(...base);
  arm('off');
  assert.equal(applyBakedSoilPigment(color, { weights: weights(1, 0, 0, 0), canopy: float(1), forestFloor: floor }), color);
  arm('V05');
  const { Color } = await import('three/webgpu');
  const lin = hex => { const c = new Color(hex); return [c.r, c.g, c.b]; };
  const cpu = vegetationSoilPigmentCpu(base, { coverage: 1, canopy: 0.9, litter: BAKED_LITTER_MEAN, path: 0, body: lin(floor.groundCoreColor), litterColor: lin(floor.litterColor) }, ground);
  const gpu = evaluate(applyBakedSoilPigment(color, { weights: weights(1, 0, 0, 0), canopy: float(0.9), forestFloor: floor }));
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(gpu[i] - cpu[i]) <= 2 / 255, `vegetated channel ${i}`);
  for (const w of [weights(0, 1, 0, 0), weights(0, 0, 1, 0), weights(0, 0, 0, 1)]) {
    const kept = evaluate(applyBakedSoilPigment(color, { weights: { ...w, r: float(1) }, canopy: float(1), forestFloor: floor }));
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(kept[i] - base[i]) < 1e-6, `bare channel ${i}`);
  }
  assert.ok(vegetationResponseState().consumers.V05.includes('terrain-baked'));
  arm('off');
});
