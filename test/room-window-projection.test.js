import assert from 'node:assert/strict';
import test from 'node:test';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { createInteriorMeshes } from '../src/editor/world/settlements/view/interior/InteriorMeshes.js';
import { ANGLE_STEP, OPENING } from '../src/editor/world/settlements/view/interior/OpeningBake.js';
import { FRAME_SPAN, roomWindowFrame } from '../src/editor/world/settlements/view/interior/WindowFrame.js';

function buildRoom(yaw, windows, blocked) {
  const builder = new InteriorBuilder();
  const floor = 400;
  const frame = roomWindowFrame({ x0: -2, x1: 3, back: -2, inner: 4 }, floor);
  const lights = [OPENING.left, OPENING.right].map(opening => ({
    at: [opening === OPENING.left ? frame.left : frame.right, frame.center, frame.middle],
    strength: 1.2, radius: 3, sky: true, opening,
  }));
  builder.enter({ x: 1481, z: -1324, yaw }, lights, null, (point, normal, at) => at === lights[blocked - 1]?.at,
    windows ? frame : null);
  builder.use('wood').tri([0, floor, 1], [1, floor, 1], [0, floor, 0], [0, 1, 0], [0.46, 0.33, 0.22]);
  const [mesh] = createInteriorMeshes(builder.arrays(), null);
  return mesh.geometry.attributes;
}

test('rotated rooms retain pane alignment, tint and the original vertex budget across rebases', () => {
  for (const yaw of [0, 0.751, -2.37, Math.PI / 2, 2 * Math.PI - 0.0001]) {
    const attributes = buildRoom(yaw, true);
    const { color, sky, windowFrame } = attributes;
    const bytes = Object.values(attributes).reduce((sum, attribute) => sum + attribute.array.byteLength, 0);
    assert.equal(bytes / color.count, 60);
    assert.ok(Math.abs(color.getX(0) - 0.46) < 0.002);
    const angle = (sky.array[3] * 64 + (color.array[3] >> 2)) * ANGLE_STEP;
    assert.ok(Math.cos(angle - yaw) >= Math.cos(ANGLE_STEP / 2));
    const expected = [1.93, 2.93, 0, -1.45];
    expected.forEach((v, i) => assert.ok(Math.abs((windowFrame.getComponent(0, i) - 0.5) * FRAME_SPAN - v) < 0.0005));
  }
});

test('windowless rooms receive no projection and furniture blocks only the occluded side', () => {
  const mask = (windows, blocked) => buildRoom(-1.3, windows, blocked).color.array[3] & 3;
  assert.equal(mask(false), 0);
  assert.equal(mask(true), 3);
  assert.equal(mask(true, OPENING.left), 2);
  assert.equal(mask(true, OPENING.right), 1);
});
