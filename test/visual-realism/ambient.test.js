// P4 tests (docs/plans/visual-realism/05-light-transport-2026-12-20.md and the P3–P4
// vectors of 12-examples-2026-12-20.md). Synthetic scenes; every expectation is a fixture.
import assert from 'node:assert/strict';
import test from 'node:test';
import { vec3, vec4 } from 'three/tsl';
import { evaluateShaderNode } from '../helpers/evaluateShaderNode.js';
import { ShelterIndex } from '../../src/render/realism/conditions/shelterIndex.js';
import {
  SKY_DIRECTIONS, decodeTransfer, foldTransfer, packTransfer, traceSkyTransfer,
} from '../../src/render/realism/light/skyVisibility.js';
import {
  applyAmbientTransfer, directionGain, manualSpecularScale, specularOcclusion, transferHue,
} from '../../src/render/realism/light/ambientTransfer.js';
import { applyAmbientTransferNode, decodeTransferNode } from '../../src/render/realism/light/ambientTransferNodes.js';
import { interiorBounce } from '../../src/render/realism/light/interiorBounceOracle.js';
import { luminance } from '../../src/render/realism/realismMath.js';

const near = (a, b, e = 1e-6, message = '') => assert.ok(Math.abs(a - b) <= e, `${message} ${a} ≈ ${b}`);
const nearAll = (a, b, e = 1e-6) => a.forEach((v, i) => near(v, b[i], e));
const up = [0, 1, 0];
const flat = () => 0;
const quad = (id, corners, extra = {}) => ({ id, polygon: corners, ...extra });
const box = (index, prefix, [x0, y0, z0], [x1, y1, z1], extra = {}) => {
  index.add(quad(`${prefix}-floor`, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], extra));
  index.add(quad(`${prefix}-ceiling`, [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], extra));
  index.add(quad(`${prefix}-w`, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], extra));
  index.add(quad(`${prefix}-e`, [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], extra));
  index.add(quad(`${prefix}-s`, [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], extra));
  index.add(quad(`${prefix}-n`, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], extra));
};

test('sixteen golden-angle directions are unit and in the upper hemisphere', () => {
  assert.equal(SKY_DIRECTIONS.length, 16);
  for (const d of SKY_DIRECTIONS) {
    near(Math.hypot(...d), 1, 1e-12);
    assert.ok(d[1] > 0);
  }
});

test('open sky, half blocked, all blocked and all unknown', () => {
  const open = traceSkyTransfer([0, 0, 0], up, { index: new ShelterIndex(), terrainHeight: flat });
  assert.deepEqual([open.open, open.V, open.confidence], [1, 1, 1]);
  assert.deepEqual(open.B, up, 'open = 1 uses Ng, no quadrature bias');
  // Worked vector: four equal-weight rays, two clear.
  const rays = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1]].map((d, i) => ({ d, w: 1, known: true, clear: i < 2 }));
  const half = foldTransfer(rays, up);
  near(half.open, 0.5, 1e-12);
  near(half.V, 0.59, 1e-12);
  const gains = applyAmbientTransfer([1, 1, 1], [1, 1, 1], up, { ...half, B: up }, 1);
  nearAll(gains.sky, [0.59, 0.59, 0.59], 1e-12);
  nearAll(gains.ground, [0.775, 0.775, 0.775], 1e-12);
  const unchanged = applyAmbientTransfer([0.3, 0.4, 0.5], [0.2, 0.1, 0.05], up, half, 0);
  assert.deepEqual(unchanged, { sky: [0.3, 0.4, 0.5], ground: [0.2, 0.1, 0.05] }, 'v = 0 is exactly the control');
  const partial = foldTransfer(rays.map((r, i) => ({ ...r, known: i < 3, clear: i < 2 })), up);
  near(partial.confidence, 0.75, 1e-12);
  near(partial.open, 2 / 3, 1e-12);
  const blind = foldTransfer(rays.map(r => ({ ...r, known: false })), up);
  assert.deepEqual(blind, { open: 1, B: up, V: 1, confidence: 0 });
  const sealed = new ShelterIndex();
  box(sealed, 'cell', [-3, -1, -3], [3, 3, 3]);
  const closed = traceSkyTransfer([0, 0, 0], up, { index: sealed, terrainHeight: flat });
  assert.equal(closed.open, 0);
  near(closed.V, 0.18, 1e-12);
  const unknown = traceSkyTransfer([0, 0, 0], up, { index: new ShelterIndex(), terrainHeight: () => null });
  assert.equal(unknown.confidence, 0);
});

test('terrain blocks a ray above the .02 m margin; a nearer known blocker ends the ray', () => {
  const ridge = (x) => (x > 3 ? 40 : 0);
  const t = traceSkyTransfer([0, 0, 0], up, { index: new ShelterIndex(), terrainHeight: ridge });
  assert.ok(t.open < 1 && t.open > 0);
  assert.equal(t.confidence, 1);
  const unknownFar = (x, z) => (Math.hypot(x, z) > 6 ? null : 0);
  const walled = new ShelterIndex();
  box(walled, 'cell', [-2, -1, -2], [2, 50, 2]);
  const inside = traceSkyTransfer([0, 0, 0], up, { index: walled, terrainHeight: unknownFar });
  assert.equal(inside.confidence, 1, 'the walls are known and nearer than the unknown terrain');
});

test('a saturated red wall gives the ground its hue at unchanged luminance', () => {
  const street = new ShelterIndex();
  street.add(quad('red', [[2, -1, -20], [2, -1, 20], [2, 20, 20], [2, 20, -20]], { albedo: [0.6, 0.02, 0.02] }));
  const t = traceSkyTransfer([0, 0, 0], up, { index: street, terrainHeight: flat });
  nearAll(t.wallColour, [0.6, 0.02, 0.02], 1e-12);
  const G = [0.2, 0.22, 0.25];
  const shifted = transferHue(G, t.wallColour, 0.2 * (1 - t.open));
  assert.ok(Math.abs(luminance(...shifted) - luminance(...G)) < 1e-5);
  assert.ok(shifted[0] / shifted[2] > G[0] / G[2]);
});

test('a two-storey roof and a balcony: the upper floor sees sky, the street below less', () => {
  const town = new ShelterIndex();
  town.add(quad('upper-floor', [[-4, 3, -4], [4, 3, -4], [4, 3, 4], [-4, 3, 4]]));
  const street = traceSkyTransfer([0, 0, 0], up, { index: town, terrainHeight: flat });
  const deck = traceSkyTransfer([0, 3, 0], up, { index: town, terrainHeight: flat, sourceFaceId: 'upper-floor' });
  assert.equal(deck.open, 1, 'the originating face is ignored');
  // Rays steeper than atan(3/4) meet the floor above; the low ones still see sky past its edge.
  assert.ok(street.open > 0 && street.open < 0.5, `street open ${street.open}`);
});

test('transfer packs to RGBA8, decodes within 2/255, and the TSL mirror matches the CPU equation', () => {
  const t = foldTransfer([[0.6, 0.6, 0], [0, 1, 0], [-0.7, 0.7, 0.1], [0, 0.3, 0.95]]
    .map(d => d.map(c => c / Math.hypot(...d))).map((d, i) => ({ d, w: d[1], known: true, clear: i !== 2 })), up);
  const bytes = packTransfer(t);
  const decoded = decodeTransfer(bytes);
  near(decoded.open, t.open, 0.5 / 255);
  for (let k = 0; k < 3; k += 1) near(decoded.B[k], t.B[k], 2 / 255);
  const texel = bytes.map(b => b / 255);
  const N = [0.3, 0.9, 0.3].map(c => c / Math.hypot(0.3, 0.9, 0.3));
  const node = decodeTransferNode(vec4(...texel));
  const out = applyAmbientTransferNode(vec3(0.4, 0.5, 0.7), vec3(0.2, 0.15, 0.1), vec3(...N), node, 0.8);
  const cpu = applyAmbientTransfer([0.4, 0.5, 0.7], [0.2, 0.15, 0.1], N, decoded, 0.8);
  nearAll(evaluateShaderNode(out.sky), cpu.sky, 2e-5);
  nearAll(evaluateShaderNode(out.ground), cpu.ground, 2e-5);
});

test('specular occlusion: unoccluded at AO 1, never above 1, and scaled by roughness outdoors', () => {
  near(specularOcclusion(1, 0.5, 0.4), 1, 1e-12);
  assert.ok(specularOcclusion(0.3, 0.2, 0.8) < 0.3 + 1e-12);
  assert.equal(manualSpecularScale(0.2, 1, 0), 1, 'a mirror keeps its environment');
  near(manualSpecularScale(0, 1, 1), 0.35, 1e-12);
});

test('interior oracle: .5/π under a uniform lit hemisphere, half with half missing', () => {
  const lit = { albedo: [0.5, 0.5, 0.5], irradiance: [1, 1, 1] };
  const dome = new ShelterIndex();
  box(dome, 'room', [-20, -0.01, -20], [20, 20, 20], lit);
  nearAll(interiorBounce([0, 0, 0], up, [1, 1, 1], dome, 'room-floor'), Array(3).fill(0.5 / Math.PI), 1e-9);
  near(0.5 / Math.PI, 0.159154943, 1e-9);
  // Only the x < 0 half of the room exists: rays leaning toward +x escape and count as zero.
  const half = new ShelterIndex();
  half.add(quad('ceiling', [[-20, 20, -20], [0, 20, -20], [0, 20, 20], [-20, 20, 20]], lit));
  half.add(quad('w', [[-20, -1, -20], [-20, -1, 20], [-20, 20, 20], [-20, 20, -20]], lit));
  half.add(quad('s', [[-20, -1, -20], [0, -1, -20], [0, 20, -20], [-20, 20, -20]], lit));
  half.add(quad('n', [[-20, -1, 20], [0, -1, 20], [0, 20, 20], [-20, 20, 20]], lit));
  near(interiorBounce([0, 0, 0], up, [1, 1, 1], half)[0], 0.079577472, 0.003);
  // Receiver albedo applies once.
  nearAll(interiorBounce([0, 0, 0], up, [0.5, 1, 0], dome, 'room-floor').map(v => v / (0.5 / Math.PI)), [0.5, 1, 0], 1e-9);
});

function twoRooms(withDoor) {
  const lit = { albedo: [0.8, 0.8, 0.8], irradiance: [5, 5, 5] };
  const dark = { albedo: [0.8, 0.8, 0.8], irradiance: [0, 0, 0] };
  const index = new ShelterIndex();
  const door = [[0, -0.6], [0, 0.6], [2.1, 0.6], [2.1, -0.6]];
  const wall = (id, x, material) => index.add({
    id, polygon: [[x, 0, -3], [x, 0, 3], [x, 3, 3], [x, 3, -3]], ...material,
    holes: withDoor ? [door.map(([y, z]) => [x, y, z])] : [],
  });
  for (const [prefix, x0, x1, material] of [['dark', -3, 3, dark], ['lit', 3.001, 9, lit]]) {
    index.add({ id: `${prefix}-floor`, polygon: [[x0, 0, -3], [x1, 0, -3], [x1, 0, 3], [x0, 0, 3]], ...material });
    index.add({ id: `${prefix}-ceiling`, polygon: [[x0, 3, -3], [x1, 3, -3], [x1, 3, 3], [x0, 3, 3]], ...material });
    index.add({ id: `${prefix}-s`, polygon: [[x0, 0, -3], [x1, 0, -3], [x1, 3, -3], [x0, 3, -3]], ...material });
    index.add({ id: `${prefix}-n`, polygon: [[x0, 0, 3], [x1, 0, 3], [x1, 3, 3], [x0, 3, 3]], ...material });
  }
  index.add({ id: 'dark-w', polygon: [[-3, 0, -3], [-3, 0, 3], [-3, 3, 3], [-3, 3, -3]], ...dark });
  index.add({ id: 'lit-e', polygon: [[9, 0, -3], [9, 0, 3], [9, 3, 3], [9, 3, -3]], ...lit });
  wall('dark-e', 3, dark);
  wall('lit-w', 3.001, lit);
  return index;
}

test('no transfer through a sealed partition; a door lets light through', () => {
  const facingDoor = [1, 0, 0];
  assert.deepEqual(interiorBounce([2.5, 1, 0], facingDoor, [1, 1, 1], twoRooms(false)), [0, 0, 0]);
  assert.ok(interiorBounce([2.5, 1, 0], facingDoor, [1, 1, 1], twoRooms(true))[0] > 0);
  near(directionGain(up, [1, 0, 0]), 0.75, 1e-12, 'clamped at the lower bound');
});

test('a receiver held fixed while the camera moves keeps its transfer', () => {
  const town = new ShelterIndex();
  town.add(quad('eave', [[-1, 3, -1], [1, 3, -1], [1, 3, 1], [-1, 3, 1]]));
  const a = traceSkyTransfer([0, 0, 0], up, { index: town, terrainHeight: flat });
  const b = traceSkyTransfer([0, 0, 0], up, { index: town, terrainHeight: flat });
  assert.deepEqual(a, b, 'no camera, time or origin term enters the trace');
});
