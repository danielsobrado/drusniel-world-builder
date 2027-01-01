import assert from 'node:assert/strict';
import test from 'node:test';
import { planSettlement } from '../src/editor/world/settlements/SettlementPlanner.js';
import { SHADE_LAYER, settlementPavingJob } from '../src/editor/world/settlements/paving/SettlementPavingGeometry.js';
import { cutRooms } from '../src/editor/world/settlements/paving/PavingRooms.js';

const drain = (job) => { for (;;) { const step = job.next(); if (step.done) return step.value; } };
const areaOf = ({ positions: p, indices }) => {
  let area = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[i + k] * 3);
    area += ((p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2])) / 2;
  }
  return area;
};

test('a room is cut out of the ground exactly, facing and attributes kept', () => {
  const layer = { positions: [-10, 1, 10, 10, 1, 10, 10, 1, -10, -10, 1, -10], uvs: [-10, -10, 10, -10, 10, 10, -10, 10],
    colors: Array(12).fill(0.5), edges: [0, 0, 0, 0], indices: [0, 1, 2, 0, 2, 3] };
  const building = { x: 1, z: 2, yaw: 0.6, door: { room: [-2, 2, -1.5, 1.5], x: 0, width: 1, z: 1.6, face: 2 } };
  drain(cutRooms([layer], [building]));
  // The room with 0.1 m under each wall, and the 1 m wide doorway beyond that.
  assert.ok(Math.abs(areaOf(layer) - (400 - 4.2 * 3.2 - 0.4)) < 1e-3, `${areaOf(layer)}`);
  for (let i = 0; i < layer.edges.length; i += 1) {
    assert.ok(Math.abs(layer.uvs[i * 2] - layer.positions[i * 3]) < 1e-6);
    assert.ok(Math.abs(layer.uvs[i * 2 + 1] + layer.positions[i * 3 + 2]) < 1e-6);
  }
});

test('no paving, earth or wall shade lies over the floor of a room, the market hall included', () => {
  const plan = planSettlement({ settlement: { id: 1, name: 'Test', population: 9000, cellX: 0, cellZ: 0 }, seed: 11, tileSize: 2,
    roadBearings: [0, 2], isBuildable: () => true, sampleHeight: () => 0 });
  const rooms = plan.buildings.filter(({ door }) => door?.room);
  assert.ok(rooms.some(({ kind }) => kind === 'markethall'), 'a market hall to check');
  const inside = ({ x, z, yaw, door: { room: [x0, x1, z0, z1] } }, px, pz) => {
    const u = Math.cos(yaw) * (px - x) - Math.sin(yaw) * (pz - z), v = Math.sin(yaw) * (px - x) + Math.cos(yaw) * (pz - z);
    return u > x0 && u < x1 && v > z0 && v < z1;
  };
  const layers = drain(settlementPavingJob(plan, () => 0, { earth: 4, cobble: 3, flagstone: 3 }));
  assert.ok(layers.some(({ kind }) => kind === SHADE_LAYER));
  for (const { kind, positions: p, indices } of layers) {
    if (!['earth', 'cobble', 'flagstone', SHADE_LAYER].includes(kind)) continue;
    for (let i = 0; i < indices.length; i += 3) {
      const x = (p[indices[i] * 3] + p[indices[i + 1] * 3] + p[indices[i + 2] * 3]) / 3;
      const z = -(p[indices[i] * 3 + 2] + p[indices[i + 1] * 3 + 2] + p[indices[i + 2] * 3 + 2]) / 3;
      const covered = rooms.find((room) => Math.hypot(room.x - x, room.z - z) < 20 && inside(room, x, z));
      assert.equal(covered?.kind, undefined, `${kind} over a floor`);
    }
  }
});
