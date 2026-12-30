import assert from 'node:assert/strict';
import test from 'node:test';
import { buildConstructionGeometry } from '../src/editor/construction/compile/buildConstructionGeometry.js';
import { advanceConstructionGroundPatch, createConstructionGroundPatch } from '../src/editor/construction/compile/ConstructionGroundPatch.js';
import { normalizeConstructionRecord } from '../src/editor/construction/ConstructionSchema.js';
import { createCubicBezierPathFromStroke } from '../src/editor/construction/curve/CubicBezierPath.js';
import { CONSTRUCTION_STYLE_KEYS } from '../src/editor/construction/masonry/ConstructionStyleCatalog.js';
import { planConstruction } from '../src/editor/construction/planning/ConstructionPlanner.js';
import { walls } from '../src/labs/walls.js';

const TOPS = ['irregular', 'flat', 'crenellated'];
const BANDS = ['near', 'middle', 'coarse'];
const TILE = 2;
/** Metres. The rows of the height grid are turned, so heights may differ in their last bits. */
const TOLERANCE = 1e-4;
const terrainView = { getCanonicalHeight: (x, z) => Math.sin(x / 5) * 0.6 + Math.cos(z / 3) * 0.4 };

function wallOf(key, top) {
  const path = createCubicBezierPathFromStroke([[-8, 0], [-3, 2], [3, -1], [8, 1]], { simplifyTolerance: 0.01 });
  const segmentId = path.segments[0].id;
  return normalizeConstructionRecord({
    version: 1, id: `wall-${key}`, revision: 1, seed: 77, kind: 'wall', style: { key, version: 1 },
    dimensions: { height: 3.2, thickness: 0.8 }, path,
    features: [{ id: 'door', kind: 'arch', segmentId, arcFraction: 0.5, width: 1.4, height: 2.2, sill: 0, profile: 'round' }],
    top: { style: top, base: 3.2, profile: [] },
  });
}

function patchUnder(record) {
  const patch = createConstructionGroundPatch({ minX: -9, maxX: 9, minZ: -4, maxZ: 4 }, record, TILE);
  while (!advanceConstructionGroundPatch(patch, terrainView));
  return patch;
}

const counts = (stats) => Object.fromEntries(Object.entries(stats).filter(([name]) => !name.endsWith('Ms')));

function assertSameGeometry(actual, expected) {
  assert.deepEqual(counts(actual.stats), counts(expected.stats));
  assert.deepEqual(actual.meshes.map(({ userData }) => userData), expected.meshes.map(({ userData }) => userData));
  actual.meshes.forEach((mesh, at) => {
    assert.deepEqual(mesh.index, expected.meshes[at].index);
    for (const [name, { array }] of Object.entries(expected.meshes[at].attributes)) {
      const built = mesh.attributes[name].array;
      assert.equal(built.length, array.length, name);
      assert.ok(built.every((value, index) => Math.abs(value - array[index]) <= TOLERANCE), `${name} differs`);
    }
  });
}

CONSTRUCTION_STYLE_KEYS.forEach((key, index) => {
  test(`the library plans and builds a ${key} wall as the game does`, () => {
    const record = wallOf(key, TOPS[index % TOPS.length]), groundPatch = patchUnder(record);
    const plan = planConstruction(record), planned = walls.plan(record);
    assert.deepEqual(planned, plan);
    for (const { placements, pathInterval, frame: { origin: [x, z] } } of plan.modules) {
      const request = { record, placements, moduleOrigin: { x, z }, pathInterval, groundPatch };
      for (const lodBand of BANDS) {
        const wanted = { ...request, lodBand, includeGrowth: lodBand === 'near' };
        assertSameGeometry(walls.build(wanted), buildConstructionGeometry(wanted));
      }
      const growth = { ...request, lodBand: 'near', includeGrowth: true, growthOnly: true };
      assertSameGeometry(walls.build(growth), buildConstructionGeometry(growth));
    }
  });
});
