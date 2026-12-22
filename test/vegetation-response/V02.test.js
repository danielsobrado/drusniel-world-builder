import { GroundContactField } from '../../src/editor/stylized/groundContact/GroundContactField.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { float, uniform, vec2 } from 'three/tsl';

import { DEFAULT_VEGETATION_RESPONSE_SETTINGS } from '../../src/editor/stylized/forest/vegetationResponseSettings.js';
import { configureVegetationResponse, vegetationResponseSelectorFromLocation } from '../../src/editor/stylized/forest/vegetationResponse.js';
import { sunGapFrame, sunGapSample, sunGapSampleCpu, updateSunGapField } from '../../src/editor/stylized/forest/sunGapField.js';
import { certifySunPermission, rasterizeCasterShadows, rayHitsBox, sunAngles, sunBin, terrainClear } from '../../src/editor/stylized/forest/sunPermission.js';
import { worldWindUniforms } from '../../src/editor/weather/wind/worldWindState.js';
import { NOISE_WRAP_METRES } from '../../src/editor/stylized/StylizedNoiseNodes.js';
import { evaluateShaderNode as evaluate } from '../helpers/evaluateShaderNode.js';

const gaps = DEFAULT_VEGETATION_RESPONSE_SETTINGS.gaps;
const norm = v => { const l = Math.hypot(...v); return v.map(c => c / l); };
const SUN = norm([0.6, 1, 0.25]);
const WIND = { prevailing: [1, 0], strength: 0.18, referenceStrength: 0.18 };
const base = { sun: SUN, seconds: 3.7, ...WIND };
const arm = mode => configureVegetationResponse(undefined, { selector: vegetationResponseSelectorFromLocation({ search: `?qaVisual=1&vegetationResponse=${mode}` }, true), log: { info() {} } });

test('points on one sun ray at 0, 0.5, 2 and 5 m read one floor point within 0.01 m', () => {
  const floor = [12.3, -4.1];
  const points = [0, 0.5, 2, 5].map(h => [floor[0] + SUN[0] / SUN[1] * h, floor[1] + SUN[2] / SUN[1] * h, h]);
  const samples = points.map(([x, z, h]) => sunGapSampleCpu({ ...base, worldXZ: [x, z], heightMetres: h }, gaps));
  for (const sample of samples) {
    assert.ok(Math.hypot(sample.projected[0] - floor[0], sample.projected[1] - floor[1]) < 0.01);
    assert.ok(Math.hypot(sample.sample[0] - samples[0].sample[0], sample.sample[1] - samples[0].sample[1]) < 0.01, 'one offset for every receiver on the ray');
  }
});

test('heights above maxReceiverMetres clamp, and a low sun projects no further than sunY 0.25 allows', () => {
  const tall = sunGapSampleCpu({ ...base, worldXZ: [0, 0], heightMetres: 40 }, gaps);
  const six = sunGapSampleCpu({ ...base, worldXZ: [0, 0], heightMetres: 6 }, gaps);
  assert.deepEqual(tall.projected, six.projected);
  const low = sunGapSampleCpu({ ...base, sun: norm([1, 0.05, 0]), worldXZ: [0, 0], heightMetres: 1 }, gaps);
  assert.ok(Math.abs(low.projected[0]) <= 1 / 0.25 + 1e-9);
});

test('calm holds still, a frozen clock reproduces, wind moves the field', () => {
  const at = seconds => sunGapSampleCpu({ ...base, seconds, worldXZ: [5, 5], heightMetres: 0 }, gaps).sample;
  const calm = seconds => sunGapSampleCpu({ ...base, strength: 0, seconds, worldXZ: [5, 5], heightMetres: 0 }, gaps).sample;
  assert.deepEqual(calm(0), calm(2));
  assert.deepEqual(calm(0), [5, 5]);
  assert.deepEqual(at(1.5), at(1.5));
  const moved = Math.max(...[0, 0.5, 1, 1.5].map(t => Math.hypot(at(t)[0] - at(t + 2)[0], at(t)[1] - at(t + 2)[1])));
  assert.ok(moved > 0.02, `moved ${moved} m in 2 s`);
  assert.ok(moved <= 2 * (gaps.branchMetres + gaps.leafMetres), 'bounded by the two amplitudes');
});

test('a sun below minSunY or full overcast stops the motion and closes the gaps', () => {
  const low = sunGapSampleCpu({ ...base, sun: norm([1, 0.1, 0]), worldXZ: [0, 0], heightMetres: 0 }, gaps);
  assert.equal(low.motion, 0);
  assert.deepEqual(low.offset.map(Math.abs), [0, 0]);
  const grey = sunGapSampleCpu({ ...base, overcast: 1, worldXZ: [0, 0], heightMetres: 0 }, gaps);
  assert.equal(grey.motion, 0);
});

test('a floating-origin rebase moves nothing, and no large coordinate reaches the shader', () => {
  arm('V02');
  const sky = { sunDirection: uniform(new THREE.Vector3(...SUN)) };
  worldWindUniforms.prevailing.value.set(1, 0);
  worldWindUniforms.prevailingStrength.value = 0.18;
  worldWindUniforms.referenceStrength.value = 0.18;
  const canonical = [1_234_567.25, -987_654.5];
  const results = [];
  for (const renderOrigin of [[0, 0], [1_234_500, -987_600]]) {
    worldWindUniforms.windowCenter.value.set(0, 0);
    worldWindUniforms.windowCenterCanonical.value.set(renderOrigin[0], renderOrigin[1]);
    const frame = updateSunGapField(3.7, gaps);
    assert.ok(Math.abs(frame.alongBase) < 2 * Math.PI && Math.abs(frame.originWrapped[0]) < NOISE_WRAP_METRES);
    const render = [canonical[0] - renderOrigin[0], canonical[1] - renderOrigin[1]];
    const node = sunGapSample(sky, { heightMetres: float(2), worldXZ: vec2(...render) });
    results.push(evaluate(node.sample));
  }
  const wrap = v => ((v % NOISE_WRAP_METRES) + NOISE_WRAP_METRES) % NOISE_WRAP_METRES;
  const cpu = sunGapSampleCpu({ ...base, worldXZ: canonical, heightMetres: 2 }, gaps).sample.map(wrap);
  for (const result of results) {
    result.map(wrap).forEach((v, i) => {
      const d = Math.abs(v - cpu[i]);
      assert.ok(Math.min(d, NOISE_WRAP_METRES - d) < 0.01, `shader ${v} vs reference ${cpu[i]}`);
    });
  }
  arm('off');
});

test('sunGapFrame reduces phases in doubles', () => {
  const frame = sunGapFrame({ seconds: 86_400 * 30, originOffset: [5e7, -3e7], prevailing: [0.6, 0.8], gaps });
  assert.ok(frame.alongBase >= 0 && frame.alongBase < 2 * Math.PI);
  assert.ok(frame.acrossBase >= 0 && frame.acrossBase < 2 * Math.PI);
});

// --- Permission fixture: 24 m flat soil, canopy patch, roof at y=3 centred (-3, 3, 0), wall on its west edge.
const STEP = 0.5, RES = 48, ORIGIN = -12;
const ROOF = { minX: -5, maxX: -1, minY: 2.9, maxY: 3.1, minZ: -2, maxZ: 2 };
const WALL = { minX: -5.1, maxX: -4.9, minY: 0, maxY: 3, minZ: -2, maxZ: 2 };
const flat = { terrainUpper: () => 0, maxTerrain: 0 };
const bin = sunBin({ ...sunAngles(SUN), binDegrees: 2 });
const certify = (overrides = {}) => {
  const grid = { resolution: RES, originX: ORIGIN, originZ: ORIGIN, step: STEP };
  const casters = overrides.casters === undefined ? [ROOF, WALL] : overrides.casters;
  let blocked = null;
  if (casters) {
    blocked = new Uint8Array(RES * RES);
    rasterizeCasterShadows(blocked, { ...grid, casters, bin, floorMin: 0, marginMetres: 1 });
  }
  const out = new Uint8Array(RES * RES);
  const count = certifySunPermission(out, {
    ...grid, floorHeight: () => 0, canopyKnown: () => true, blocked, bin, ...flat, ...overrides,
  });
  return { out, count };
};
/** Reference: a floor texel is in solid shadow if the exact sun ray hits the roof or wall. */
const shadowed = (x, z, pad = 0) => [ROOF, WALL].some(box => rayHitsBox([x, 0, z], SUN, box, pad));

test('no permission in solid shadow; at least 20% of the clear canopy patch is certified', () => {
  const { out } = certify();
  let opaque = 0, leaked = 0, clear = 0, certifiedClear = 0;
  for (let iz = 0; iz < RES; iz++) for (let ix = 0; ix < RES; ix++) {
    const x = ORIGIN + (ix + 0.5) * STEP, z = ORIGIN + (iz + 0.5) * STEP;
    if (shadowed(x, z)) { opaque++; if (out[iz * RES + ix]) leaked++; }
    // The 12 m canopy patch, away from the roof's shadow by more than the 0.10 m edge band.
    else if (Math.abs(x) <= 6 && Math.abs(z) <= 6 && !shadowed(x, z, 0.1)) { clear++; if (out[iz * RES + ix]) certifiedClear++; }
  }
  assert.ok(opaque > 0, 'the fixture casts a solid shadow');
  assert.equal(leaked, 0, 'no permission inside solid shadow');
  assert.ok(certifiedClear / clear >= 0.2, `certified ${certifiedClear}/${clear}`);
});

test('unknown casters, canopy, floor or terrain give zero permission', () => {
  assert.equal(certify({ casters: null }).count, 0);
  assert.equal(certify({ canopyKnown: () => false }).count, 0);
  assert.equal(certify({ floorHeight: () => Number.NaN }).count, 0);
  assert.equal(certify({ terrainUpper: () => Number.NaN, maxTerrain: 10 }).count, 0);
});

test('a hill up-sun blocks permission; a hill down-sun does not', () => {
  const hill = sign => ({ terrainUpper: (x, z, r) => (sign * x + r > 20 ? 100 : 0), maxTerrain: 100 });
  assert.equal(certify({ ...hill(1), casters: [] }).count, 0, 'the sun is toward +x: a hill there shades the floor');
  assert.equal(certify({ ...hill(-1), casters: [] }).count, RES * RES);
  assert.equal(terrainClear([0, 0, 0], [0, 1, 0], { terrainUpper: () => Number.NaN, maxTerrain: 1e3, stepMetres: 4 }), true, 'overhead sun never meets terrain');
});

test('the 2° bin is swept: a post off the centre ray but inside the bin still blocks', () => {
  const centre = bin.centre;
  const far = 30;
  // A thin post 30 m up-sun, nudged 0.3 m sideways: the centre ray misses it, a bin direction does not.
  const box = { minX: centre[0] * far / centre[1] - 0.05, maxX: centre[0] * far / centre[1] + 0.05, minY: far - 0.05, maxY: far + 0.05,
    minZ: centre[2] * far / centre[1] + 0.3, maxZ: centre[2] * far / centre[1] + 0.35 };
  assert.equal(rayHitsBox([0, 0, 0], centre, box, 0), false);
  const blocked = new Uint8Array(1);
  rasterizeCasterShadows(blocked, { resolution: 1, originX: -0.5, originZ: -0.5, step: 1, casters: [box], bin, floorMin: 0, marginMetres: 0 });
  assert.equal(blocked[0], 1);
});

test('the swept footprint holds every exact shadow point of a tall box over the whole bin', () => {
  const box = { minX: 1, maxX: 1.4, minY: 0, maxY: 18, minZ: -0.2, maxZ: 0.2 };
  const blocked = new Uint8Array(RES * RES);
  rasterizeCasterShadows(blocked, { resolution: RES, originX: ORIGIN, originZ: ORIGIN, step: STEP, casters: [box], bin, floorMin: 0, marginMetres: 0 });
  const angles = sunAngles(SUN);
  let checked = 0;
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
    const b = sunBin({ azimuthDegrees: Math.floor(angles.azimuthDegrees / 2) * 2 + i / 4, elevationDegrees: Math.floor(angles.elevationDegrees / 2) * 2 + j / 4, binDegrees: 2 });
    const dir = b.centre;
    for (const y of [0, 6, 12, 18]) for (const [x, z] of [[1, -0.2], [1.4, 0.2], [1, 0.2], [1.4, -0.2]]) {
      const sx = x - dir[0] / dir[1] * y, sz = z - dir[2] / dir[1] * y;
      const ix = Math.floor((sx - ORIGIN) / STEP), iz = Math.floor((sz - ORIGIN) / STEP);
      if (ix < 0 || iz < 0 || ix >= RES || iz >= RES) continue;
      assert.equal(blocked[iz * RES + ix], 1, `shadow point ${sx.toFixed(2)}, ${sz.toFixed(2)} unmarked`);
      checked++;
    }
  }
  assert.ok(checked > 100);
});

test('a forest of thin trunks marks strips, not squares', () => {
  const trunks = [];
  for (let x = -8; x <= 8; x += 8) for (let z = -8; z <= 8; z += 8) trunks.push({ minX: x - 0.2, maxX: x + 0.2, minY: 0, maxY: 9, minZ: z - 0.2, maxZ: z + 0.2 });
  const blocked = new Uint8Array(RES * RES);
  const marked = rasterizeCasterShadows(blocked, { resolution: RES, originX: ORIGIN, originZ: ORIGIN, step: STEP, casters: trunks, bin, floorMin: 0, marginMetres: 1 });
  // 8 m spacing, 9 m trunks, the configured 1 m margin: about half the floor stays certifiable.
  assert.ok(marked / (RES * RES) < 0.6, `${marked} of ${RES * RES} marked`);
  assert.ok(marked > 0);
});

// --- Routing: the shared leaf-shadow wrapper.
import { applyCanopyGatedLeafShadowTransmittance } from '../../src/editor/stylized/forest/understoryShadowTransmittance.js';
import { vegetationResponseState } from '../../src/editor/stylized/forest/vegetationResponse.js';
import { sunGapUniforms } from '../../src/editor/stylized/forest/sunGapField.js';

function reaches(root, predicate) {
  const seen = new Set();
  const walk = value => {
    if (!value || typeof value !== 'object' || seen.has(value)) return false;
    seen.add(value);
    if (predicate(value)) return true;
    if (value.isTexture) return false;
    if (Array.isArray(value)) return value.some(walk);
    if (!value.isNode && !value.isTextureNode) return false;
    return Object.keys(value).some(key => !['parents', '_cacheKey'].includes(key) && walk(value[key]));
  };
  return walk(root);
}
const readsCompanion = node => reaches(node, v => v.isTexture && v.name === 'wsc-canopy-companion');
const readsGapPhase = node => reaches(node, v => v === sunGapUniforms.alongBase);
const shadowGraph = (ground, family) => {
  const material = { userData: {}, receivedShadowNode: null, receivedShadowPositionNode: null };
  applyCanopyGatedLeafShadowTransmittance(material, ground, null, { noise: null, family });
  return material.receivedShadowNode(float(0.3));
};
const wsc = () => ({ canopy: float(0.8), validity: float(1), height: float(12) });

test('off: the leaf-shadow wrapper reads neither the gap phase nor the companion', () => {
  arm('off');
  const graph = shadowGraph(wsc(), 'understory');
  assert.equal(readsCompanion(graph), false);
  assert.equal(readsGapPhase(graph), false);
  assert.deepEqual(vegetationResponseState().consumers, {});
});

test('V02: wrapped receivers read the moving phase and the sun permission, families recorded', () => {
  arm('V02');
  for (const [family, ground] of [['understory', wsc()], ['terrain', { canopy: float(0.8) }], ['meadowBlade', { canopy: float(0.5) }]]) {
    const graph = shadowGraph(ground, family);
    assert.equal(readsCompanion(graph), true, family);
    assert.equal(readsGapPhase(graph), true, family);
  }
  assert.deepEqual([...vegetationResponseState().consumers.V02].sort(), ['meadowBlade', 'terrain', 'understory']);
  arm('off');
});

test('V02: a receiver without a canopy gate keeps the original wrapper and is not a consumer', () => {
  arm('V02');
  const graph = shadowGraph(null, 'building');
  assert.equal(readsCompanion(graph), false);
  assert.equal(vegetationResponseState().consumers.V02, undefined);
  arm('off');
});

test('negative control: V01 alone does not move the gaps', () => {
  arm('V01');
  assert.equal(readsGapPhase(shadowGraph(wsc(), 'understory')), false);
  arm('off');
});

// --- The WSC job: zero first, proven later.
import { WscSunPermission } from '../../src/editor/stylized/groundContact/wscSunPermission.js';
import { registerSunCasterSource, solidFamiliesComplete } from '../../src/editor/stylized/forest/sunCasterFeed.js';
import { foliageLight } from '../../src/editor/stylized/forest/foliageLight.js';

test('WSC job: certifies a clear window, clears in the same frame a blocker arrives, recertifies', () => {
  arm('V02');
  foliageLight.sunDirection.value.set(...SUN);
  const res = 8, step = 2;
  const flatPage = { heights: new Float32Array(65 * 65) };
  const terrainView = { worldStore: { chunkSize: 64, tileSize: 2 }, slots: [-1, 0, 1].flatMap(cx => [-1, 0, 1].map(cz => ({
    descriptor: { chunkX: cx, chunkZ: cz, originCellX: cx * 64, originCellZ: cz * 64, key: `${cx}:${cz}` }, page: flatPage, pageRevision: 1,
  }))) };
  const texture = { image: { data: new Uint8Array(res * res * 4) }, needsUpdate: false };
  const permission = new WscSunPermission({ resolution: res, terrainView, texture });
  const window = { originX: 0, originZ: -16, step, heights: new Float64Array(res * res), generation: 1 };
  let revision = 1, boxes = [];
  const release = registerSunCasterSource({ id: 'fixture', revision: () => revision, casters: () => ({ ready: true, boxes }) });
  const alpha = () => [...texture.image.data].filter((_, i) => i % 4 === 3);
  permission.update(window, Infinity);
  assert.ok(alpha().every(a => a === 255), 'open flat ground is certified');
  // A wall appears over the whole window: the very next update zeroes before rebuilding.
  revision = 2; boxes = [{ minX: -4, maxX: 20, minY: 0, maxY: 40, minZ: -20, maxZ: 4 }];
  permission.update(window, 0);
  assert.ok(alpha().every(a => a === 0), 'no frame of stale permission');
  permission.update(window, Infinity);
  assert.ok(alpha().every(a => a === 0));
  revision = 3; boxes = [];
  permission.update(window, Infinity);
  assert.ok(alpha().every(a => a === 255));
  release();
  permission.update(window, Infinity);
  assert.ok(alpha().every(a => a === 0), 'no feed, no permission');
  arm('off');
  permission.update(window, Infinity);
  assert.ok(alpha().every(a => a === 0));
});

test('a feed vouches only with every solid family', () => {
  assert.equal(solidFamiliesComplete(['trees', 'rocks', 'settlements', 'objects', 'constructions']), true);
  assert.equal(solidFamiliesComplete(['trees', 'rocks', 'towns', 'objects', 'constructions']), true);
  assert.equal(solidFamiliesComplete(['trees', 'rocks', 'objects', 'constructions']), false);
  assert.equal(solidFamiliesComplete(['rocks', 'settlements', 'objects', 'constructions']), false);
});

// --- Rigid outdoor receivers and receiver-known heights (plan V02 step 5).
import { applySunGapOutdoorSolid } from '../../src/editor/stylized/forest/understoryShadowTransmittance.js';
import { sunGapShadowTerms } from '../../src/editor/stylized/forest/sunGapShadow.js';

test('off: bark, rocks and masonry are returned untouched', () => {
  arm('off');
  for (const family of ['bark', 'rock', 'masonry', 'townKit']) {
    const material = { userData: {}, receivedShadowNode: null };
    assert.equal(applySunGapOutdoorSolid(material, family), material);
    assert.equal(material.receivedShadowNode, null, family);
    assert.equal(material.userData.leafShadowTransmittance, undefined, family);
  }
  assert.deepEqual(vegetationResponseState().consumers, {});
});

test('V02: bark, rocks and masonry read the gap phase and permission through the WSC gate, once', () => {
  arm('V02');
  for (const family of ['bark', 'rock', 'masonry']) {
    const material = { userData: {}, receivedShadowNode: null, receivedShadowPositionNode: null };
    applySunGapOutdoorSolid(material, family);
    const first = material.receivedShadowNode;
    applySunGapOutdoorSolid(material, family);
    assert.equal(material.receivedShadowNode, first, `${family} wrapped twice`);
    assert.equal(material.userData.leafShadowCanopyGated, true, family);
    const graph = first(float(0.3));
    assert.equal(readsCompanion(graph), true, family);
    assert.equal(readsGapPhase(graph), true, family);
  }
  assert.deepEqual([...vegetationResponseState().consumers.V02].sort(), ['bark', 'masonry', 'rock']);
  arm('off');
});

test('a receiver-known height wins over the WSC floor; without either it is zero', () => {
  arm('V02');
  const marker = float(1.25);
  const own = sunGapShadowTerms({ canopy: float(0.5), height: float(40) }, { family: 'meadowBlade', receiverHeight: marker });
  assert.equal(reaches(own.sample, v => v === marker), true, 'blade root height must feed the projection');
  const none = sunGapShadowTerms({ canopy: float(0.5) }, { family: 'terrain' });
  assert.equal(reaches(none.sample, v => v === marker), false);
  arm('off');
});

test('a ridge trunk sweeps against its own floor height, not a distant valley minimum', () => {
  const heights = new Float64Array(RES * RES).fill(30);
  // One valley corner 20 m lower than the ridge sets window floorMin = 10.
  heights[0] = 10;
  const trunk = { minX: 4 - 0.2, maxX: 4 + 0.2, minY: 30, maxY: 39, minZ: -0.2, maxZ: 0.2 };
  const byLocalFloor = new Uint8Array(RES * RES);
  const markedLocal = rasterizeCasterShadows(byLocalFloor, {
    resolution: RES, originX: ORIGIN, originZ: ORIGIN, step: STEP,
    casters: [trunk], bin, floorMin: 10, heights, marginMetres: 1,
  });
  // Directly down-sun of the 9 m trunk on the 30 m plateau (~3 m away) must be blocked.
  const nearX = 4 - SUN[0] / SUN[1] * 5, nearZ = -SUN[2] / SUN[1] * 5;
  const nearIx = Math.floor((nearX - ORIGIN) / STEP), nearIz = Math.floor((nearZ - ORIGIN) / STEP);
  assert.equal(byLocalFloor[nearIz * RES + nearIx], 1, 'local shadow right behind trunk is blocked');
  // 16 m height-drop down-sun (~9.6 m away) is past the 9 m trunk shadow on the 30 m plateau.
  const farX = 4 - SUN[0] / SUN[1] * 16, farZ = -SUN[2] / SUN[1] * 16;
  const farIx = Math.floor((farX - ORIGIN) / STEP), farIz = Math.floor((farZ - ORIGIN) / STEP);
  assert.equal(byLocalFloor[farIz * RES + farIx], 0, 'ridge floor past local trunk shadow stays clear');
  assert.ok(markedLocal > 0 && markedLocal < RES * RES * 0.12, `compact local strip: ${markedLocal}`);
  // If that far texel actually drops into a cliff/valley (h = 18 -> drop 21 m), it IS blocked.
  heights[farIz * RES + farIx] = 18;
  const withValley = new Uint8Array(RES * RES);
  rasterizeCasterShadows(withValley, {
    resolution: RES, originX: ORIGIN, originZ: ORIGIN, step: STEP,
    casters: [trunk], bin, floorMin: 10, heights, marginMetres: 1,
  });
  assert.equal(withValley[farIz * RES + farIx], 1, 'cliff drop into trunk shadow is still blocked');
});

test('V02 blocked texels keep existing canopy breakup on ground/understory while withholding it on outdoor solids', async () => {
  const { positionWorld } = await import('three/tsl');
  const { setFoliageCalibrationOverride } = await import('../../src/editor/stylized/forest/foliageCalibration.js');
  const { ensureWscCanopyTexture } = await import('../../src/editor/stylized/worldSurfaceContext/WscCanopyCompanion.js');
  const { wscUniforms } = await import('../../src/editor/stylized/worldSurfaceContext/WorldSurfaceContextState.js');
  arm('V02');
  setFoliageCalibrationOverride({ leafShadowTransmittance: 0.15, leafSunFleck: 1, leafShadeDepth: 1 });
  foliageLight.sunDirection.value.set(...SUN);
  wscUniforms.renderOrigin.value.set(-64, -64);
  wscUniforms.inverseSpan.value = 1 / 128;
  wscUniforms.active.value = 1;
  const companionTex = ensureWscCanopyTexture();
  try {
    const uCanopy = uniform(1);
    const uValidity = uniform(1);
    const uShadow = uniform(0);
    const baseValues = new Map([[uShadow, 0], [uCanopy, 1], [uValidity, 1], [positionWorld, [0, 0, 0]]]);

    const existingMat = { userData: {}, receivedShadowNode: null, receivedShadowPositionNode: null };
    applyCanopyGatedLeafShadowTransmittance(existingMat, { canopy: uCanopy, validity: uValidity }, float(1), { noise: null, family: 'terrain' });
    const existingBlocked = evaluate(existingMat.receivedShadowNode(uShadow), {
      values: baseValues, textures: new Map([[companionTex, [0, 0, 0, 0]]]),
    });
    assert.ok(Math.abs(existingBlocked - 0.9) < 1e-4, `existing receiver keeps sunfleck breakup when blocked: got ${existingBlocked}`);

    const solidMat = { userData: {}, receivedShadowNode: null, receivedShadowPositionNode: null };
    applyCanopyGatedLeafShadowTransmittance(solidMat, { canopy: uCanopy, validity: uValidity }, float(1), { noise: null, family: 'masonry', outdoorSolid: true });
    const solidBlocked = evaluate(solidMat.receivedShadowNode(uShadow), {
      values: baseValues, textures: new Map([[companionTex, [0, 0, 0, 0]]]),
    });
    assert.ok(Math.abs(solidBlocked - 0) < 1e-4, `outdoor solid receiver withholds breakup when blocked: got ${solidBlocked}`);
    const solidClear = evaluate(solidMat.receivedShadowNode(uShadow), {
      values: baseValues, textures: new Map([[companionTex, [0, 0, 0, 1]]]),
    });
    assert.ok(Math.abs(solidClear - 0.9) < 1e-4, `outdoor solid receiver receives shafts when certified: got ${solidClear}`);
  } finally {
    wscUniforms.active.value = 0;
    setFoliageCalibrationOverride(null);
    arm('off');
  }
});

test('certification gets a small slice of its own, and none on a frame that built the window', t => {
  let clock = 1000;
  t.mock.method(performance, 'now', () => clock);
  const deadlines = [];
  const field = {
    windowMs: 0,
    updateWindow() { clock += this.windowMs; return true; },
    publishedWindow: () => ({}),
    sunPermission: { update: (_window, deadline) => deadlines.push(deadline - clock) },
  };
  GroundContactField.prototype.update.call(field, {}, {});
  field.windowMs = 4;
  GroundContactField.prototype.update.call(field, {}, {});
  assert.deepEqual(deadlines, [0.5, 0], 'still called when over budget, so outdated permission is cleared');
});
