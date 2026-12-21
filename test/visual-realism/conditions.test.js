// P3 tests (docs/plans/visual-realism/04-weathering-2026-12-20.md and the P3 vectors of
// 12-examples-2026-12-20.md). Synthetic geometry; every expectation is a fixture.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { ShelterIndex } from '../../src/render/realism/conditions/shelterIndex.js';
import { dripFromArea, landRunoff, roofEdges, routeRoofRunoff } from '../../src/render/realism/conditions/roofRunoff.js';
import {
  composeContact, dripStain, moisture, structureAge, surfaceMasks, trafficFrom,
} from '../../src/render/realism/conditions/surfaceConditions.js';
import {
  CONDITIONS_BYTES, conditionsInvalidation, resolveSurfaceConditions,
} from '../../src/render/realism/conditions/resolveSurfaceConditions.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} ≈ ${b}`);
/** Horizontal rectangle at height y (a slab, deck or flat roof). */
const slab = (id, x0, z0, x1, z1, y, extra = {}) => ({ id, polygon: [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], ...extra });
/** Vertical wall in the plane x = const or z = const. */
const wallX = (id, x, z0, z1, y0, y1) => ({ id, polygon: [[x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]] });
const wallZ = (id, z, x0, x1, y0, y1) => ({ id, polygon: [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]] });
const indexOf = (...faces) => {
  const index = new ShelterIndex();
  for (const face of faces) index.add(face);
  return index;
};

test('open square gets full access; the worked five-ray vector gives .20', () => {
  assert.equal(new ShelterIndex().access([3, 0, -7]), 1);
  // Vertical and ±X leaning rays blocked by a narrow slab, ±Z clear.
  const strip = indexOf(slab('strip', -1, -0.2, 1, 0.2, 2));
  near(strip.access([0, 0, 0]), 0.2, 1e-12);
});

test('stacked roofs and a balcony above the street', () => {
  const stacked = indexOf(slab('lower', -5, -5, 5, 5, 3), slab('upper', -5, -5, 5, 5, 6));
  assert.equal(stacked.access([0, 0, 0]), 0);
  assert.equal(stacked.access([0, 3, 0], [0, 1, 0], 'lower'), 0, 'the lower roof is still under the upper');
  const balcony = indexOf(slab('balcony', 0, -1, 2, 1, 4));
  // A 2 × 2 m balcony 4 m up stops the vertical ray only: the leaning rays pass its edges.
  near(balcony.access([1, 0, 0]), 0.4, 1e-12);
  const deep = indexOf(slab('deep', -4, -4, 4, 4, 4));
  assert.equal(deep.access([0, 0, 0]), 0);
  assert.equal(balcony.access([8, 0, 0]), 1, 'the street beyond the balcony is open');
  assert.equal(balcony.access([1, 4, 0], [0, 1, 0], 'balcony'), 1, 'the balcony itself is open to the sky');
});

test('an aperture lets the vertical ray through, not the leaning ones', () => {
  const roof = indexOf(slab('roof', -6, -6, 6, 6, 3, { holes: [[[-0.5, 3, -0.5], [0.5, 3, -0.5], [0.5, 3, 0.5], [-0.5, 3, 0.5]]] }));
  near(roof.access([0, 0, 0]), 0.6, 1e-12);
});

test('a courtyard: walls stop the leaning rays, the sky above stays open', () => {
  const court = indexOf(wallX('w', -2, -2, 2, 0, 6), wallX('e', 2, -2, 2, 0, 6), wallZ('s', -2, -2, 2, 0, 6), wallZ('n', 2, -2, 2, 0, 6));
  near(court.access([0, 0, 0]), 0.6, 1e-12);
});

test('unknown neighbourhoods invalidate; removal clears shelter at once', () => {
  const index = new ShelterIndex({ known: (bx) => bx < 3 });
  index.add({ ...slab('a', -2, -2, 2, 2, 3), structureId: 'house-1' });
  assert.equal(index.access([20, 0, 0]), null);
  assert.equal(index.access([0, 0, 0]), 0);
  assert.deepEqual(index.removeStructure('house-1'), ['a']);
  assert.equal(index.access([0, 0, 0]), 1);
});

test('runoff: two equal eaves get 12 m² each in 24 half-square-metre segments', () => {
  // A 6 × 4 m gable: two faces, ridge along X at z = 2, eaves at z = 0 and z = 4.
  const south = { id: 'south', polygon: [[0, 3, 0], [6, 3, 0], [6, 4, 2], [0, 4, 2]] };
  const north = { id: 'north', polygon: [[0, 4, 2], [6, 4, 2], [6, 3, 4], [0, 3, 4]] };
  const eave = roofEdges(south).find(e => e.a[2] === 0 && e.b[2] === 0);
  near(eave.share, 1, 1e-12);
  const { points, total, rejected } = routeRoofRunoff([south, north]);
  near(total, 24, 1e-12);
  assert.equal(rejected, 0);
  const southEave = points.filter(p => p.z === 0);
  assert.equal(southEave.length, 24);
  for (const p of southEave) near(p.area, 0.5, 1e-12);
  near(points.reduce((s, p) => s + p.area, 0), 24, 1e-9);
  near(dripFromArea(3), 0.776869840, 1e-9);
});

test('runoff crosses a valley to the lower face, uses a known outlet exclusively, and stops loops', () => {
  // An upper face drains across a shared edge onto a lower face, which drains to its eave.
  const upper = { id: 'a-upper', polygon: [[0, 5, 0], [4, 5, 0], [4, 4, 2], [0, 4, 2]] };
  const lower = { id: 'b-lower', polygon: [[0, 4, 2], [4, 4, 2], [4, 3, 4], [0, 3, 4]] };
  const valley = routeRoofRunoff([upper, lower]);
  near(valley.total, 16, 1e-12);
  near(valley.points.filter(p => p.z === 4).reduce((s, p) => s + p.area, 0), 16, 1e-9);
  const guttered = routeRoofRunoff([{ ...upper, outlet: { id: 'gutter-1', position: [0, 4, 0] } }, lower]);
  near(guttered.points.filter(p => p.outletId === 'gutter-1').reduce((s, p) => s + p.area, 0), 8, 1e-12);
  // Two flat faces sharing every edge pair at equal height: ties go by id, never in a cycle.
  const flatA = slab('flat-a', 0, 0, 2, 2, 3);
  const flatB = slab('flat-b', 2, 0, 4, 2, 3);
  const flat = routeRoofRunoff([flatA, flatB]);
  near(flat.points.reduce((s, p) => s + p.area, 0) + flat.rejected, flat.total, 1e-9);
});

test('runoff is conserved across a negative page boundary as the roof moves', () => {
  const grid = { originX: -64, originZ: -64, side: 128, texelM: 1 };
  for (const shift of [-70, -66, -64.3, -60]) {
    const roof = [{ id: 'r', polygon: [[shift, 3, 0], [shift + 4, 3, 0], [shift + 4, 4, 2], [shift, 4, 2]] }];
    const { points, total, rejected } = routeRoofRunoff(roof);
    const { areas, offPage } = landRunoff(points, grid);
    const landed = areas.reduce((s, a) => s + a, 0);
    assert.ok(Math.abs(landed + offPage + rejected - total) <= 1e-5 * total, `shift ${shift}`);
    assert.ok(areas.every(Number.isFinite));
  }
});

test('masks: the worked vectors for access, rain, film, moisture, age and moss', () => {
  const masks = surfaceMasks({ access: 0.2, ngY: 1, familyWetness: 0.8, drip: 0, porosity: 0.5 });
  near(masks.rain, 0.16, 1e-12);
  near(masks.film, 0.132, 1e-12);
  near(moisture({ humidity: 0.6, canopy: 0.4, hollowM: 0.275, drip: 0.2, wind: 0.5 }), 0.405, 1e-12);
  near(structureAge({ years: 80 }), 0.588887709, 1e-9);
  assert.equal(structureAge({ kind: 'ruin' }), 1 - Math.exp(-200 / 90));
  assert.equal(structureAge({ kind: 'building', freshlyEdited: true }), 0, 'a fresh edit wins');
  const age = structureAge({ years: 80 });
  const moss = surfaceMasks({ access: 1, ngY: 1, age, M: 0.405, shade: 0.5, traffic: 0.2 }).mossPotential;
  near(moss, age * 0.405 * 0.675 * 0.82, 1e-12);
});

test('dry weather and covered receivers stay dry; snow follows access and traffic', () => {
  const dry = surfaceMasks({ access: 1, ngY: 1, familyWetness: 0, drip: 0.5, groundWetClock: 0 });
  assert.equal(dry.rain, 0.65 * 0 * 0.5);
  const covered = surfaceMasks({ access: 0, ngY: 1, familyWetness: 0.8, drip: 0, groundWetClock: 1, existingPuddle: 1 });
  assert.equal(covered.rain, 0);
  assert.equal(covered.film, 0);
  assert.equal(covered.puddle, 0, 'no ground puddle under cover');
  assert.equal(covered.snowAccess, 0);
  near(surfaceMasks({ access: 1, ngY: 1, traffic: 0.5 }).snowAccess, 0.6, 1e-12);
  assert.equal(trafficFrom(), 0, 'no evidence, no traffic');
  near(trafficFrom({ crossings24h: 32 }), 1 - Math.exp(-1), 1e-12);
  assert.equal(trafficFrom({ distanceToOpenThresholdM: 0.1 }), 1);
});

test('old copper and iron oxidise; stone does not; stains stay below their source', () => {
  const masks = surfaceMasks({ access: 1, ngY: 0, age: structureAge({ kind: 'ruin' }), M: 0.8, cavity: 0.6 });
  assert.ok(masks.oxidation > 0.4);
  const copper = composeContact({ baseColor: [0.95, 0.64, 0.54], roughness: 0.32, metalness: 1, family: 'copper' }, masks, [0.3, 0.25, 0.2]);
  assert.ok(copper.baseColor[1] / copper.baseColor[0] > 0.64 / 0.95, 'verdigris shifts toward green');
  assert.ok(copper.baseColor[2] / copper.baseColor[0] > 0.54 / 0.95);
  assert.ok(copper.metalness < 1 - masks.oxidation + 1e-12);
  assert.ok(copper.roughness > 0.32);
  const stone = composeContact({ baseColor: [0.6, 0.58, 0.55], roughness: 0.79, metalness: 0, family: 'limestone' }, masks, [0.3, 0.25, 0.2]);
  assert.equal(stone.metalness, 0);
  assert.equal(dripStain({ drip: 1, age: 1, x: 0, dropM: -0.1 }), 0);
  assert.ok(dripStain({ drip: 1, age: 1, x: 0, dropM: 0.2 }) > dripStain({ drip: 1, age: 1, x: 0.3, dropM: 0.2 }));
  assert.equal(dripStain({ drip: 1, age: 1, x: 0, dropM: 3 }), 0);
});

function snapshot(overrides = {}) {
  return { originX: -64, originZ: -32, revision: 7, epoch: 3, confidence: () => 1, groundHeight: () => 0, ...overrides };
}

test('conditions plane: WSC frame, canonical identity across a rebase, incremental edits', () => {
  const faces = { shelter: indexOf(slab('roof', -10, -10, -2, -2, 4)), roofs: [slab('roof', -10, -10, -2, -2, 4)] };
  const first = resolveSurfaceConditions(snapshot(), faces, { humidity: 0.6 });
  assert.equal(first.data.byteLength, CONDITIONS_BYTES);
  assert.equal(first.data.byteLength, 65536);
  assert.deepEqual([first.originX, first.originZ, first.revision, first.epoch], [-64, -32, 7, 3]);
  // The receivers are canonical: the render origin never enters, so a rebase rebuilds identical bytes.
  const again = resolveSurfaceConditions(snapshot(), faces, { humidity: 0.6 });
  assert.deepEqual(again.data, first.data);
  const texel = (field, x, z) => field.data[((Math.floor(z + 32)) * 128 + Math.floor(x + 64)) * 4];
  assert.equal(texel(first, -6, -6), 0, 'under the roof');
  assert.equal(texel(first, 30, 30), 255, 'open ground');
  near(first.runoff.landed + first.runoff.offPage + first.runoff.rejected, first.runoff.total, 1e-5 * first.runoff.total);
  // Remove the roof: only the invalidated rectangle is recomputed, the rest is reused byte for byte.
  const footprint = { minX: -10, minZ: -10, maxX: -2, maxZ: -2 };
  const rect = conditionsInvalidation(footprint, null, 4, 0);
  near(rect.minX, -10 - (0.35 * 4 + 1), 1e-12);
  const edited = resolveSurfaceConditions(snapshot(), { shelter: new ShelterIndex(), roofs: [] }, { humidity: 0.6 },
    { previous: first, invalidated: rect });
  assert.equal(texel(edited, -6, -6), 255);
  assert.notEqual(edited.data, first.data, 'a new array per generation');
  for (let j = 0; j < 128; j += 1) {
    for (let i = 0; i < 128; i += 1) {
      if (i >= edited.dirty.i0 && i <= edited.dirty.i1 && j >= edited.dirty.j0 && j <= edited.dirty.j1) continue;
      assert.equal(edited.data[(j * 128 + i) * 4], first.data[(j * 128 + i) * 4]);
    }
  }
});

test('zero confidence and unknown shelter keep the previous texel exactly', () => {
  const faces = { shelter: new ShelterIndex(), roofs: [] };
  const previous = resolveSurfaceConditions(snapshot(), faces);
  const marked = new Uint8Array(previous.data);
  marked.fill(77);
  const prior = { ...previous, data: marked };
  const blind = resolveSurfaceConditions(snapshot({ confidence: () => 0 }), faces, {}, { previous: prior });
  assert.deepEqual(blind.data, marked);
  assert.equal(blind.keptTexels, 128 * 128);
  const unknown = resolveSurfaceConditions(snapshot(), { shelter: new ShelterIndex({ known: () => false }), roofs: [] }, {}, { previous: prior });
  assert.deepEqual(unknown.data, marked);
});

test('conditions never touch navigation, collision or gameplay water', () => {
  const dir = new URL('../../src/render/realism/conditions/', import.meta.url);
  for (const name of readdirSync(dir)) {
    const source = readFileSync(new URL(name, dir), 'utf8');
    assert.doesNotMatch(source, /collision|navigation|navmesh|WaterSimulation|playerController/i, name);
  }
});
