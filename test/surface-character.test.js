import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import { attribute, float } from 'three/tsl';

import { biomeCharacter, resolveBiomeLooks } from '../src/editor/biomes/BiomeLooks.js';
import { applyBarkWeathering, resolveBarkWeathering } from '../src/editor/stylized/barkWeathering.js';
import {
  NEUTRAL_CHARACTER, CHARACTER_MAX, buildingCharacter, characterDraw, treeCharacter,
} from '../src/editor/stylized/surfaceCharacter/characterRule.js';
import {
  registerSurfaceCharacter, resolveSurfaceCharacter, surfaceCharacter,
} from '../src/editor/stylized/surfaceCharacter/SurfaceCharacterConfig.js';
import { packTrunkCharacter, unpackTrunkCharacter } from '../src/editor/stylized/surfaceCharacter/trunkCharacterCode.js';
import { applyUnderstoryCharacter } from '../src/editor/stylized/surfaceCharacter/understoryCharacter.js';
import { townBuildingCharacter, townSnow } from '../src/editor/world/settlements/view/SettlementClimate.js';
import { gradeSettlementMaterial } from '../src/editor/world/settlements/view/SettlementGrade.js';
import { gradeTownMaterial } from '../src/render/materials/townGrade.js';
import { buildShader, shaderTestRenderer } from './helpers/buildShader.js';

const loadYaml = (path) => yaml.load(readFileSync(new URL(path, import.meta.url), 'utf8'));
const LOOKS = resolveBiomeLooks(loadYaml('../config/biome-looks.yaml').biomeLooks);
const ON = resolveSurfaceCharacter();
const OFF = resolveSurfaceCharacter({ enabled: false });
const SEEDS = Array.from({ length: 6000 }, (_, i) => (i + 0.5) / 6000);
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** Materials read the registered settings while they are built. */
function withSettings(settings, run) {
  const before = surfaceCharacter();
  registerSurfaceCharacter(settings);
  try { return run(); } finally { registerSurfaceCharacter(before); }
}

function instanced(material, attributes) {
  const geometry = new THREE.BoxGeometry();
  for (const [name, size] of Object.entries(attributes)) {
    geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(size).fill(1), size));
  }
  return new THREE.InstancedMesh(geometry, material, 1);
}

test('the shipped settings resolve, and bad ones are refused', () => {
  const shipped = resolveSurfaceCharacter(loadYaml('../editor.config.yaml').stylizedSurface.surfaceCharacter);
  assert.equal(shipped.enabled, true);
  assert.equal(shipped.buildings.enabled, true);
  assert.throws(() => resolveSurfaceCharacter({ spread: 1.2 }), /spread/);
  assert.throws(() => resolveSurfaceCharacter({ lichens: 1 }), /not a known setting/);
  assert.throws(() => resolveSurfaceCharacter({ enabled: 'yes' }), /boolean/);
  assert.throws(() => resolveSurfaceCharacter({ buildings: { spread: -1 } }), /buildings\.spread/);
});

test('it stays out of the trees block, whose keys belong to the impostor signature', () => {
  assert.equal(loadYaml('../editor.config.yaml').stylizedSurface.trees.surfaceCharacter, undefined);
});

test('a seed always draws the same character, and its three amounts are independent', () => {
  assert.deepEqual(treeCharacter({ seed: 0.37 }, ON), treeCharacter({ seed: 0.37 }, ON));
  const draws = [0, 1, 2].map((channel) => SEEDS.map((seed) => characterDraw(seed, channel)));
  for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) {
    const covariance = mean(draws[a].map((value, i) => value * draws[b][i]));
    const spread = Math.sqrt(mean(draws[a].map((v) => v * v)) * mean(draws[b].map((v) => v * v)));
    assert.ok(Math.abs(covariance / spread) < 0.06, `channels ${a} and ${b} correlate`);
  }
});

test('a wood and a street keep their overall tone, with about one in six standing out', () => {
  for (let channel = 0; channel < 3; channel += 1) {
    const draws = SEEDS.map((seed) => characterDraw(seed, channel));
    assert.ok(Math.abs(mean(draws)) < 0.03, `mean ${mean(draws)}`);
    const strong = draws.filter((value) => Math.abs(value) > 0.55).length / draws.length;
    assert.ok(strong > 0.13 && strong < 0.2, `strong share ${strong}`);
    const houses = SEEDS.map((seed) => buildingCharacter({ seed }, ON)[channel]);
    assert.ok(Math.abs(mean(houses) - 1) < 0.03);
  }
});

test('age, wealth and biome lean the amounts the right way, within bounds', () => {
  const at = (options) => mean(SEEDS.slice(0, 1500).map((_, i) => treeCharacter({ seed: SEEDS[i * 4], ...options }, ON)[0]));
  assert.ok(at({ ageClass: 'sapling' }) < at({ ageClass: 'mature' }));
  assert.ok(at({ ageClass: 'mature' }) < at({ ageClass: 'ancient' }));
  const poor = buildingCharacter({ seed: 0.4, wealthTier: 'poor' }, ON);
  const noble = buildingCharacter({ seed: 0.4, wealthTier: 'noble' }, ON);
  for (let i = 0; i < 3; i += 1) assert.ok(noble[i] < poor[i]);
  for (const seed of SEEDS) {
    for (const value of treeCharacter({ seed, ageClass: 'ancient', biome: [2, 2, 2] }, ON)) assert.ok(value >= 0 && value <= CHARACTER_MAX);
  }
});

test('a stall or barrel in use carries far less moss than a wall', () => {
  for (const seed of SEEDS.slice(0, 200)) {
    const [wall] = buildingCharacter({ seed, kind: 'house' }, ON);
    assert.deepEqual(buildingCharacter({ seed }, ON), buildingCharacter({ seed, kind: 'house' }, ON));
    for (const kind of ['stall', 'barrels', 'cart']) assert.ok(buildingCharacter({ seed, kind }, ON)[0] <= wall * 0.3);
  }
});

test('deserts grow no moss on trunks or walls, and wet woods more than dry ones', () => {
  const DESERT = 1; const DECIDUOUS = 6; const RAINFOREST = 8;
  for (const seed of SEEDS.slice(0, 200)) {
    assert.equal(treeCharacter({ seed, biome: biomeCharacter(LOOKS, 'trunk', DESERT) }, ON)[0], 0);
    assert.equal(buildingCharacter({ seed, biome: biomeCharacter(LOOKS, 'building', DESERT) }, ON)[0], 0);
  }
  for (const column of ['trunk', 'building']) {
    assert.ok(biomeCharacter(LOOKS, column, RAINFOREST)[0] > biomeCharacter(LOOKS, column, DECIDUOUS)[0]);
  }
});

test('a town on a biome border takes the share it stands in', () => {
  const table = new Float32Array(256 * 3).fill(1);
  table.set([0, 0.5, 2], 1 * 3);
  const settlement = { cellX: 0, cellZ: 0 };
  const generator = { sampleTile: (x) => (x > 0 ? 0 : x < 0 ? 1 : 6) };
  // Water (0) is left out: three tiles of 6 and one of desert.
  assert.deepEqual(townBuildingCharacter(generator, settlement, table), [0.75, 0.875, 1.25]);
  // A large town's own tiles are all street (13), so its biome is asked for instead.
  const city = { sampleTile: () => 13, sampleBiome: () => 1 };
  assert.deepEqual(townBuildingCharacter(city, settlement, table), [...table.slice(3, 6)]);
  const snow = []; snow[1] = 0.8;
  assert.ok(Math.abs(townSnow(generator, settlement, snow) - 0.2) < 1e-9);
  assert.deepEqual(townBuildingCharacter(null, settlement, table), NEUTRAL_CHARACTER);
  assert.deepEqual(townBuildingCharacter(generator, settlement, null), NEUTRAL_CHARACTER);
  assert.equal(townSnow(generator, settlement, []), 0);
});

test('a trunk code survives float32, and the identity morphology decodes to neutral', () => {
  assert.equal(packTrunkCharacter(NEUTRAL_CHARACTER), 1);
  assert.deepEqual(unpackTrunkCharacter(1), [...NEUTRAL_CHARACTER]);
  for (const values of [[0, 0, 0], [CHARACTER_MAX, CHARACTER_MAX, CHARACTER_MAX], [0.3, 2.1, 1.4]]) {
    const packed = packTrunkCharacter(values);
    assert.equal(Math.fround(packed), packed);
    unpackTrunkCharacter(packed).forEach((value, i) => assert.ok(Math.abs(value - values[i]) <= CHARACTER_MAX / 126 + 1e-9));
  }
});

test('switched off, everyone is neutral', () => {
  assert.equal(treeCharacter({ seed: 0.9, ageClass: 'dead' }, OFF), NEUTRAL_CHARACTER);
  assert.equal(buildingCharacter({ seed: 0.9 }, OFF), NEUTRAL_CHARACTER);
  assert.equal(buildingCharacter({ seed: 0.9 }, resolveSurfaceCharacter({ buildings: { enabled: false } })), NEUTRAL_CHARACTER);
});

function barkShader(forceWebGL) {
  const material = new THREE.MeshStandardNodeMaterial();
  const settings = resolveBarkWeathering(loadYaml('../editor.config.yaml').stylizedSurface);
  applyBarkWeathering(material, { settings });
  return buildShader(instanced(material, { instanceDither: 3, instanceMorphology: 3 }), shaderTestRenderer({ forceWebGL }));
}

function wallShader(forceWebGL, grade = gradeSettlementMaterial) {
  const material = new THREE.MeshStandardNodeMaterial();
  grade(material, 'stone', { plastered: false });
  return buildShader(instanced(material, { instanceDither: 3, instanceBiomeLook: 4 }), shaderTestRenderer({ forceWebGL }));
}

function plantShader(forceWebGL) {
  const material = new THREE.MeshStandardNodeMaterial();
  material.colorNode = applyUnderstoryCharacter(material, { color: attribute('position', 'vec3').abs(), leaf: float(0.5), height: float(0.4) });
  return buildShader(instanced(material, { instanceDither: 3 }), shaderTestRenderer({ forceWebGL }));
}

for (const forceWebGL of [false, true]) {
  test(`character reaches bark, plants and walls on ${forceWebGL ? 'WebGL' : 'WebGPU'}`, () => {
    for (const [shader, name] of [[barkShader, 'instanceMorphology'], [wallShader, 'instanceBiomeLook'], [plantShader, 'instanceDither']]) {
      assert.match(withSettings(ON, () => shader(forceWebGL)).vertexShader, new RegExp(name));
      assert.doesNotMatch(withSettings(OFF, () => shader(forceWebGL)).vertexShader, new RegExp(name),
        `${name} must not be read when character is off`);
    }
  });
}

test('the workshop and interiors, which pass no character, keep their shader', () => {
  const grade = (material, slot, options) => gradeTownMaterial(material, slot, options);
  const on = withSettings(ON, () => wallShader(false, grade));
  const off = withSettings(OFF, () => wallShader(false, grade));
  assert.equal(on.fragmentShader, off.fragmentShader);
  assert.doesNotMatch(on.vertexShader, /instanceBiomeLook/);
});
