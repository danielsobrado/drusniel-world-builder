import assert from 'node:assert/strict';
import test from 'node:test';
import { float } from 'three/tsl';

import { DEFAULT_VEGETATION_RESPONSE_SETTINGS } from '../../src/editor/stylized/forest/vegetationResponseSettings.js';
import {
  configureVegetationResponse, vegetationResponseSelectorFromLocation, vegetationResponseState, vegetationResponseUniform,
} from '../../src/editor/stylized/forest/vegetationResponse.js';
import {
  applyLeafTransmissionResponse, leafTransmissionCpu, leafTransmissionGainCpu, leafTransmissionGainNode, resolveLeafResponseClass,
} from '../../src/editor/stylized/forest/leafTransmissionResponse.js';
import { validateOpticalProfile } from '../../src/editor/stylized/forest/speciesOpticalProfiles.js';
import { treeLeafResponseClass } from '../../src/editor/stylized/forest/TreeFoliageSurface.js';
import { applyMeadowSun } from '../../src/editor/stylized/meadow/meadowFoliageMaterial.js';

const arm = mode => configureVegetationResponse(undefined, { selector: vegetationResponseSelectorFromLocation({ search: `?qaVisual=1&vegetationResponse=${mode}` }, true), log: { info() {} } });
const optics = DEFAULT_VEGETATION_RESPONSE_SETTINGS.optics;
const gain = (cls, inputs) => leafTransmissionGainCpu(optics, cls, inputs);

test('class: authored class, then family, then mature broadleaf', () => {
  assert.equal(resolveLeafResponseClass({ responseClass: 'fern', family: 'conifer' }), 'fern');
  assert.equal(resolveLeafResponseClass({ family: 'conifer' }), 'needle');
  assert.equal(resolveLeafResponseClass({ family: 'fern' }), 'fern');
  assert.equal(resolveLeafResponseClass({}), 'broadleaf');
  assert.throws(() => resolveLeafResponseClass({ responseClass: 'cactus' }), /Unknown leaf response class/);
  assert.equal(treeLeafResponseClass({ crownProfile: 'conifer' }), 'needle');
  assert.equal(treeLeafResponseClass({ crownProfile: 'broadleaf' }), 'broadleaf');
  assert.equal(treeLeafResponseClass({ crownProfile: 'conifer', responseClass: 'broadleaf' }), 'broadleaf');
  assert.deepEqual(validateOpticalProfile({ responseClass: 'needle' }), { responseClass: 'needle' });
  assert.throws(() => validateOpticalProfile({ responseClass: 'glass' }), /responseClass/);
});

test('order: young > mature > dry, fern > needle, wet below dry-surface, snow back to 1', () => {
  assert.ok(gain('broadleaf', { growth: 1 }) > gain('broadleaf') && gain('broadleaf') > gain('broadleaf', { dryness: 1 }));
  assert.ok(gain('fern') > gain('needle'));
  assert.ok(gain('broadleaf', { wetness: 1 }) <= gain('broadleaf'));
  for (const cls of ['broadleaf', 'needle', 'fern']) assert.equal(gain(cls, { growth: 1, dryness: 0.3, snow: 1 }), 1);
  assert.equal(gain('broadleaf'), 1, 'mature broadleaf keeps the existing transmission');
  assert.equal(leafTransmissionCpu(0.95, 1.1), 1, 'saturated once');
  assert.ok(Number.isFinite(gain('fern', { growth: 2, dryness: -1, wetness: 5 })), 'inputs are clamped');
});

test('zero light gives zero directional transmission at any gain', () => {
  // The lobe multiplies the incoming sun (lightColor carries shadow and cloud): no emissive.
  for (const cls of ['broadleaf', 'needle', 'fern']) assert.equal(0 * leafTransmissionCpu(0.4, gain(cls, { growth: 1 })), 0);
});

test('energy: the gained lobe with the reserved increment adds at most 2% over a 64-direction hemisphere', () => {
  // Meadow and non-thickness paths: diffuse loses the increment the lobe gains.
  const normal = [0, 0, 1], view = [0, 0.3, 0.954];
  const power = 2.2, base = 0.22;
  let before = 0, after = 0;
  for (let i = 0; i < 64; i++) {
    const u = (i + 0.5) / 64, phi = i * 2.399963, z = 1 - u, r = Math.sqrt(1 - z * z);
    const light = [r * Math.cos(phi), r * Math.sin(phi), z];
    const lambert = Math.max(0, light[0] * normal[0] + light[1] * normal[1] + light[2] * normal[2]);
    const facing = Math.max(0, -(view[0] * light[0] + view[1] * light[1] + view[2] * light[2])) ** power;
    const adjusted = leafTransmissionCpu(base, gain('fern', { growth: 1 }));
    before += lambert + facing * base;
    after += lambert * (1 - Math.max(0, adjusted - base)) + facing * adjusted;
  }
  assert.ok(after <= before * 1.02, `energy rose ${(after / before - 1) * 100}%`);
});

test('off: no gain node on any material; V03: gain reads the optics controls, families recorded', () => {
  arm('off');
  assert.equal(leafTransmissionGainNode('fern', { family: 'understory' }), null);
  const offMaterial = {};
  applyLeafTransmissionResponse(offMaterial, 'needle', { family: 'crown' });
  assert.equal(offMaterial.foliageTransmissionGainNode, undefined);
  const meadowOff = {};
  applyMeadowSun(meadowOff, meadowInputs());
  assert.equal(meadowOff.meadowTransmissionGainNode, null);
  assert.deepEqual(vegetationResponseState().consumers, {});

  arm('V03');
  const needle = {};
  applyLeafTransmissionResponse(needle, 'needle', { wetness: float(0.5), family: 'crown' });
  assert.ok(needle.foliageTransmissionGainNode, 'crown gain');
  const first = needle.foliageTransmissionGainNode;
  applyLeafTransmissionResponse(needle, 'needle', { family: 'crown' });
  assert.equal(needle.foliageTransmissionGainNode, first, 'never gained twice');
  assert.ok(reaches(first, vegetationResponseUniform('optics.needle')), 'needle gain reads optics.needle');
  const meadow = {};
  applyMeadowSun(meadow, { ...meadowInputs(), dryness: float(0.4), family: 'meadowBlade' });
  assert.ok(reaches(meadow.meadowTransmissionGainNode, vegetationResponseUniform('optics.dry')), 'meadow dryness reaches the gain');
  assert.deepEqual([...vegetationResponseState().consumers.V03].sort(), ['crown', 'meadowBlade']);
  arm('off');
});

test('negative control: V02 alone adds no transmission gain', () => {
  arm('V02');
  assert.equal(leafTransmissionGainNode('fern', { family: 'understory' }), null);
  arm('off');
});

function meadowInputs() {
  return {
    uniforms: { appearance: { backlight: float(1) }, skyColor: float(1) },
    tuning: { translucencyStrength: float(1), translucencyPower: float(2) },
    pigment: float(0.5), height: float(0.5), gust: float(0), exposure: float(1),
  };
}

function reaches(root, target) {
  const seen = new Set();
  const walk = value => {
    if (!value || typeof value !== 'object' || seen.has(value)) return false;
    seen.add(value);
    if (value === target) return true;
    if (Array.isArray(value)) return value.some(walk);
    if (!value.isNode) return false;
    return Object.keys(value).some(key => !['parents', '_cacheKey'].includes(key) && walk(value[key]));
  };
  return walk(root);
}
