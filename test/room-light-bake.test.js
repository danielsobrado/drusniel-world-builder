import assert from 'node:assert/strict';
import test from 'node:test';
import { seeded } from '../src/editor/world/settlements/view/interior/RoomPlan.js';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { ROOM_OCCLUSION, roomOcclusion, solidBoxes } from '../src/editor/world/settlements/view/interior/RoomOcclusion.js';

/** The formulas as designed, kept as oracles for the scalar loops that run per vertex. */
function lightOracle(lights, shadow, point, n) {
  const light = [0, 0, 0, 0, 0, 0];
  for (const source of lights) {
    const to = source.at.map((value, axis) => value - point[axis]);
    const distance = Math.hypot(...to) || 1e-3;
    const facing = Math.max(0, to.reduce((sum, value, axis) => sum + value * n[axis], 0) / distance) * 0.85 + 0.15;
    const end = distance / (source.radius * 2.5);
    if (end >= 1) continue;
    let reach = facing * (1 - end ** 4) ** 2 * source.strength / (1 + (distance / source.radius) ** 2);
    if (source.dir) {
      const along = Math.max(0, -to.reduce((sum, value, axis) => sum + value * source.dir[axis], 0) / distance);
      reach *= source.fill + (1 - source.fill) * along ** source.focus;
    }
    if (reach > 0.03 && shadow(point, n, source.at)) reach *= 0.2;
    if (source.sky) light[3 + (source.opening ?? 0)] += reach;
    else source.color.forEach((value, channel) => { light[channel] += value * reach; });
  }
  return light;
}

function occlusionOracle(room, floor, top, pieces, point, n, spec = ROOM_OCCLUSION) {
  let open = 1;
  for (const [axis, at, inward] of [[1, floor, 1], [1, top, -1], [0, room.x0, 1], [0, room.x1, -1], [2, room.back, 1], [2, room.inner, -1]]) {
    const distance = (point[axis] - at) * inward, across = 1 - Math.abs(n[axis]);
    if (distance > -0.05 && distance < spec.edgeReach * 4 && across > 0.01) {
      open *= 1 - spec.edge * across * Math.exp(-Math.max(0, distance) / spec.edgeReach);
    }
  }
  for (const box of solidBoxes(floor, pieces)) {
    const gaps = [0, 1, 2].map(axis => Math.max(box[axis * 2] - point[axis], 0, point[axis] - box[axis * 2 + 1]));
    if (gaps.some(gap => gap > spec.contactReach * 4)) continue;
    if ([0, 1, 2].reduce((sum, axis) => sum + (box[6 + axis] - point[axis]) * n[axis], 0) <= 0) continue;
    open *= 1 - spec.contact * Math.exp(-Math.hypot(...gaps) / spec.contactReach);
  }
  return Math.max(spec.floor, open);
}

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) <= 1e-12 * Math.max(1, Math.abs(expected)), `${actual} ${expected}`);

test('baked light and occlusion match their formulas across a room', () => {
  const room = { x0: -3, x1: 3, back: -4, inner: 2 };
  const pieces = [{ solid: [-1, 1, -2, -1, 0.8] }, { solid: [1.8, 2.9, 0, 1.4, 1.9] }];
  const lights = [
    { at: [0, 41, -3.5], color: [1, 0.6, 0.2], strength: 2.5, radius: 2 },
    { at: [2, 41.2, 1], color: [1, 0.7, 0.4], strength: 0.6, radius: 0.7 },
    { at: [0, 41.1, 2], sky: true, strength: 1.2, radius: 2.4, dir: [0, 0, -1], focus: 4, fill: 0.12 },
    { at: [-3, 41.4, -1], sky: true, opening: 1, strength: 0.7, radius: 1.4, dir: [1, 0, 0], focus: 4, fill: 0.12 },
  ];
  const shadow = (point, n, at) => point[0] > at[0];
  const occlusion = roomOcclusion(room, 40, 42.7, pieces);
  const builder = new InteriorBuilder();
  builder.enter({ x: 0, z: 0, yaw: 0 }, lights, occlusion, shadow);
  const random = seeded(7);
  for (let i = 0; i < 4000; i++) {
    const point = [random() * 6 - 3, 40 + random() * 2.7, random() * 6 - 4];
    const raw = [random() - 0.5, random() - 0.5, random() - 0.5];
    const n = i % 3 ? raw.map(value => value / Math.hypot(...raw)) : [0, 1, 0];
    lightOracle(lights, shadow, point, n).forEach((value, channel) => close(builder.lightAt(point, n)[channel], value));
    close(occlusion(point, n), occlusionOracle(room, 40, 42.7, pieces, point, n));
  }
  assert.ok(builder.lightAt(lights[0].at, [0, 1, 0]).every(Number.isFinite), 'a vertex on its light');
});
