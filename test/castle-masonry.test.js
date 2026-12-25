import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { disposeModelParts } from '../src/editor/assets/modelParts.js';
import { bedAtOpenings, fittedRuns, ringLength, runEdge } from '../src/editor/workshop/ProceduralWorkshopCourseRuns.js';
import { createStoneAgeing } from '../src/editor/workshop/ProceduralWorkshopStoneAgeing.js';
import { createProceduralWorkshopParts } from '../src/editor/workshop/ProceduralWorkshopGenerator.js';
import { gatehouseTowerDimensions } from '../src/editor/workshop/ProceduralWorkshopTowerDimensions.js';
import { buildingRecipe } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { SETTLEMENT_STYLES } from '../src/editor/world/settlements/SettlementProfile.js';

const window_ = { centerX: 0, bottom: 4, width: 0.55, springHeight: 0.72, radius: 0.275 };
const RING = ringLength(2.7);
const covered = (runs) => runs.reduce((sum, { start, end }) => sum + end - start, 0);

test('a tower course runs right round, and an opened one goes from jamb to jamb', () => {
  const closed = fittedRuns({ width: RING, low: 1, high: 1.4, openings: [window_], ring: true, phase: 2 });
  assert.deepEqual(closed.map(({ start, end }) => [start, end]), [[2, 2 + RING]]);
  const [open, ...rest] = fittedRuns({ width: RING, low: 4.1, high: 4.5, openings: [window_], ring: true });
  assert.equal(rest.length, 0);
  assert.ok(open.start >= window_.width / 2 && open.start < window_.width / 2 + 0.2);
  assert.ok(Math.abs(open.end - RING + open.start) < 1e-9);
  const two = fittedRuns({ width: RING, low: 4.1, high: 4.5, openings: [window_, { ...window_, centerX: 4 }], ring: true });
  assert.equal(two.length, 2);
  assert.ok(covered(two) < RING - window_.width * 2 && covered(two) > RING - window_.width * 2 - 0.5);
});

test('beds move to sills and crowns without losing height, and end stones are cut to the arch', () => {
  const courses = Array.from({ length: 20 }, (_, index) => ({ y: index * 0.4 + 0.2, height: 0.4 }));
  const moved = bedAtOpenings(courses, [{ ...window_, bottom: 4.1 }]);
  assert.ok(moved.some(({ y, height }) => Math.abs(y - height / 2 - 4.1) < 1e-9));
  assert.ok(Math.abs(moved.reduce((sum, { height }) => sum + height, 0) - 8) < 1e-9);
  assert.ok(moved.every(({ height }) => height >= 0.4 * 0.55 - 1e-9));
  const gate = { centerX: 0, bottom: 0, width: 2.8, springHeight: 2, radius: 1.4 }, band = { low: 2.6, high: 3 };
  const [left] = fittedRuns({ width: 10, ...band, openings: [gate] });
  const at = (y) => runEdge(left.end, left.after, y, { side: 1, ...band });
  assert.ok(Math.abs(at(2.6) - left.end) < 1e-9 && at(3) > left.end + 0.1);
});

test('ageing belongs to the stone, and a wall without weathering has none', () => {
  const recipe = { seed: 5, height: 7, weathering: 0.3 }, stone = { index: 12, width: 0.6, height: 0.35, u: 1, v: 2, face: true };
  assert.deepEqual(createStoneAgeing(recipe)(stone), createStoneAgeing(recipe)(stone));
  assert.equal(createStoneAgeing({ ...recipe, weathering: 0 }), null);
  const stones = Array.from({ length: 400 }, (_, index) => createStoneAgeing(recipe)({ ...stone, index }));
  const chipped = stones.filter(({ chip }) => chip).length;
  assert.ok(chipped > 40 && chipped < 200, `${chipped} of 400 stones chipped`);
});

test('no gatehouse of any style has a hole in its towers', () => {
  const direction = new THREE.Vector3(), origin = new THREE.Vector3();
  for (const style of Object.values(SETTLEMENT_STYLES).slice(0, 3)) {
    const recipe = buildingRecipe(style, 'gatehouse', 0), { radius, depth, height } = gatehouseTowerDimensions(recipe);
    const parts = createProceduralWorkshopParts(recipe), face = radius + depth / 2;
    const meshes = parts.map(({ geometry }) => new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })));
    const ray = new THREE.Raycaster();
    try {
      for (let y = height * 0.45; y < height * 0.75; y += 0.14) {
        for (let angle = -0.6; angle <= 0.6; angle += 0.06) {
          direction.set(-Math.sin(angle), 0, -Math.cos(angle));
          origin.set(-recipe.width * 0.39, y, 0).addScaledVector(direction, -(face + 2));
          ray.set(origin, direction);
          const [hit] = ray.intersectObjects(meshes);
          assert.ok(hit && hit.distance < 2.2, `${style.key}: ${hit ? (hit.distance - 2).toFixed(2) : 'no'} m deep at ${y.toFixed(1)}, ${angle.toFixed(2)}`);
        }
      }
    } finally {
      disposeModelParts(parts);
    }
  }
});
