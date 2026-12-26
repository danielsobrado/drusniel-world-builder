import assert from 'node:assert/strict';
import test from 'node:test';
import { planSettlement } from '../src/editor/world/settlements/SettlementPlanner.js';
import { pavingLiftAt } from '../src/editor/world/settlements/paving/PavingLift.js';
import { PAVING_LAYERS, settlementPavingJob } from '../src/editor/world/settlements/paving/SettlementPavingGeometry.js';
import { SettlementResidents } from '../src/editor/actors/SettlementResidents.js';

const TILES = { earth: 4, cobble: 3, flagstone: 3 };
const drain = (job) => { for (;;) { const step = job.next(); if (step.done) return step.value; } };

function pavedTown() {
  const plan = planSettlement({ settlement: { id: 21, name: 'Test', population: 9000, cellX: 0, cellZ: 0 }, seed: 11, tileSize: 2,
    roadBearings: [0, 2], isBuildable: () => true, sampleHeight: () => 0 });
  return { plan, layers: drain(settlementPavingJob(plan, () => 0, TILES)).filter(({ kind }) => PAVING_LAYERS.includes(kind)) };
}

/** Height of the highest drawn surface over each point, and how frayed it is there. */
function surfaceOver(layers, points) {
  const best = points.map(() => ({ y: 0, edge: 1 })), cells = Map.groupBy(points.keys(), (i) => `${Math.floor(points[i][0] / 8)},${Math.floor(points[i][1] / 8)}`);
  const near = function* near(minX, maxX, minZ, maxZ) {
    for (let x = Math.floor(minX / 8); x <= Math.floor(maxX / 8); x += 1) for (let z = Math.floor(minZ / 8); z <= Math.floor(maxZ / 8); z += 1) yield* cells.get(`${x},${z}`) ?? [];
  };
  for (const { positions, edges, indices } of layers) for (let at = 0; at < indices.length; at += 3) {
    const corner = [0, 1, 2].map((k) => { const i = indices[at + k]; return [positions[i * 3], -positions[i * 3 + 2], positions[i * 3 + 1], edges[i]]; });
    const [[ax, az], [bx, bz], [cx, cz]] = corner, area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    if (Math.abs(area) < 1e-9) continue;
    const [minX, maxX, minZ, maxZ] = [Math.min(ax, bx, cx), Math.max(ax, bx, cx), Math.min(az, bz, cz), Math.max(az, bz, cz)];
    for (const index of near(minX, maxX, minZ, maxZ)) {
      const [x, z] = points[index];
      if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
      const b = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area, c = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area, a = 1 - b - c;
      if (Math.min(a, b, c) < 0) continue;
      const [y, edge] = [2, 3].map((k) => a * corner[0][k] + b * corner[1][k] + c * corner[2][k]);
      if (edge < 0.5 && y > best[index].y) best[index] = { y, edge };
    }
  }
  return best;
}

test('feet stand on the paving that is drawn, wherever it is whole', () => {
  const { plan, layers } = pavedTown();
  const reach = plan.profile.radius, points = Array.from({ length: 1500 }, (_, i) => {
    const angle = i * 2.399963, r = reach * Math.sqrt((i + 0.5) / 1500); return [Math.sin(angle) * r, Math.cos(angle) * r]; });
  const drawn = surfaceOver(layers, points), wrong = drawn.map(({ y }, i) => ({ y, lift: pavingLiftAt(plan, ...points[i]) })).filter(({ y }) => y > 0).map(({ y, lift }) => Math.abs(y - lift)).sort((a, b) => a - b);
  assert.ok(wrong.length > 300, `${wrong.length} points on paving`);
  assert.ok(wrong[Math.floor(wrong.length * 0.95)] < 0.01, `95 in 100 within ${wrong[Math.floor(wrong.length * 0.95)]} m`);
  assert.ok(wrong.at(-1) < 0.045, `worst ${wrong.at(-1)} m`);
});

test('there is no paving before it is laid, nor outside the town', () => {
  const { plan } = pavedTown();
  assert.equal(pavingLiftAt({ ...plan }, 0, 0), 0);
  assert.equal(pavingLiftAt(plan, plan.profile.radius * 20, 0), 0);
});

test('a kerb is no step: height changes gently on the way off a square', () => {
  const { plan } = pavedTown(), [square] = plan.squares;
  let last = pavingLiftAt(plan, square.x, square.z), steepest = 0;
  assert.ok(last > 0.09);
  for (let r = 0; r < square.radius + 12; r += 0.02) { const lift = pavingLiftAt(plan, square.x + r, square.z); steepest = Math.max(steepest, Math.abs(lift - last)); last = lift; }
  assert.ok(steepest < 0.02, `${steepest} m within 2 cm`);
});

test('residents get ground plus paving, masonry first, and bare ground elsewhere', () => {
  const residents = Object.create(SettlementResidents.prototype);
  Object.assign(residents, { terrainView: { getCanonicalHeight: () => 40 }, terraceFooting: () => null, pavingLift: () => 0.08 });
  assert.equal(residents.footing(0, 0), 40.08);
  residents.pavingLift = () => 0; assert.equal(residents.footing(0, 0), null);
  residents.terraceFooting = () => 42; assert.equal(residents.footing(0, 0), 42);
  residents.terraceFooting = () => false; assert.equal(residents.footing(0, 0), null);
});
