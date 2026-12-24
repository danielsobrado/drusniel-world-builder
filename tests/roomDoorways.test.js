import assert from 'node:assert/strict';
import test from 'node:test';
import { Mesh, BufferGeometry, PerspectiveCamera, Sphere, Vector3 } from 'three/webgpu';
import { anyRoomSeen, doorwayEye, roomDoorways } from '../src/editor/world/settlements/view/interior/RoomDoorways.js';
import { SettlementSite } from '../src/editor/world/settlements/view/SettlementSite.js';
import { shellPieces } from '../src/editor/workshop/village/HouseWallShell.js';
import { houseShell } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';

const house = (x, z, yaw) => ({ x, z, yaw, door: { room: [-3, 3, -4, 4], width: 1.2, x: 0.5, z: 4, face: 4.3 } });
const centre = { x: 1000, z: -500 }, origin = { x: 900, z: -450 };

/** An eye at a settlement-local point (world axes), looking at another. */
function eyeAt(from, to, height = 0) {
  const camera = new PerspectiveCamera(68, 16 / 9);
  camera.position.set(from[0] + centre.x - origin.x, 2, from[1] + centre.z - origin.z);
  camera.lookAt(to[0] + centre.x - origin.x, 2 + height, to[1] + centre.z - origin.z);
  camera.updateMatrixWorld();
  return doorwayEye(camera, origin, centre);
}

for (const yaw of [0, 0.7, Math.PI / 2, -2.3]) {
  test(`a room is seen through its doorway only, for a house turned ${yaw.toFixed(1)}`, () => {
    const building = house(20, -30, yaw);
    const doors = roomDoorways([building]).get('0:0');
    // The doorway in the plan's own terms: local (x, z) turned by yaw, then z mirrored into the world.
    const { doorLeft, doorRight, front } = houseShell(building), across = (doorLeft + doorRight) / 2;
    const at = (x, z) => [building.x + x * Math.cos(yaw) + z * Math.sin(yaw), -(building.z - x * Math.sin(yaw) + z * Math.cos(yaw))];
    const door = at(across, front);
    assert.ok(Math.hypot(doors[0].doorX - door[0], doors[0].doorZ - door[1]) < 1e-9);
    assert.equal(anyRoomSeen(doors, eyeAt(at(across, front + 20), door)), true, 'before the door, looking at it');
    assert.equal(anyRoomSeen(doors, eyeAt(at(across, front + 20), at(across, front + 60))), false, 'looking away');
    assert.equal(anyRoomSeen(doors, eyeAt(at(across, front - 40), door)), false, 'from behind the house');
    assert.equal(anyRoomSeen(doors, eyeAt(at(across, front + 120), door)), false, 'too far');
    assert.equal(anyRoomSeen(doors, eyeAt(at(0, 0), at(0, -10))), true, 'inside, whichever way one looks');
  });
}

test('without a level perspective view the rule stands aside', () => {
  assert.equal(doorwayEye(null, origin, centre), null);
  assert.equal(eyeAt([0, 0], [0, 1], -40), null);
});

test('a cell draws while a doorway of it is seen, and untagged batches keep the plain range', () => {
  const batch = (cell) => {
    const mesh = new Mesh(new BufferGeometry());
    mesh.geometry.boundingSphere = new Sphere(new Vector3(20, 0, 30), 50);
    if (cell) mesh.userData.interiorCell = cell;
    return mesh;
  };
  const tagged = batch('0:0'), plain = batch(null);
  const site = { centre, plan: { buildings: [house(20, -30, 0)] }, interiorMeshes: [tagged, plain] };
  const focus = { x: centre.x + 20, z: centre.z + 5 };
  const cull = eye => { SettlementSite.prototype.cullInteriors.call(site, focus, 60, 10, eye); return [tagged.visible, plain.visible]; };
  assert.deepEqual(cull(eyeAt([20, 5], [20, 26])), [true, true]);
  assert.deepEqual(cull(eyeAt([20, 5], [20, -40])), [false, true]);
  assert.deepEqual(cull(null), [true, true]);

  // The dark panel closes the doorways exactly while the rooms behind them are not drawn.
  const panel = batch('0:0');
  site.doorwayPanels = [panel];
  cull(eyeAt([20, 5], [20, 26]));
  assert.equal(panel.visible, false);
  cull(eyeAt([20, 5], [20, -40]));
  assert.equal(panel.visible, true);
  site.interiorMeshes = null;
  cull(eyeAt([20, 5], [20, 26]));
  assert.equal(panel.visible, true, 'rooms not built yet');
});

test('the sheet behind planks, logs and plaster is cut round an open door only', () => {
  const hole = { u0: 2, u1: 3.2, y0: 0, y1: 2.2 };
  assert.deepEqual(shellPieces(0, 6, 0, 3, null), [[0, 6, 0, 3]]);
  const pieces = shellPieces(0, 6, 0, 3, hole), area = pieces.reduce((sum, [a, b, y0, y1]) => sum + (b - a) * (y1 - y0), 0);
  assert.equal(pieces.some(([a, b, y0, y1]) => a < 2.6 && b > 2.6 && y0 < 1 && y1 > 1), false, 'clear through the doorway');
  assert.ok(Math.abs(area - (18 - 1.2 * 2.2)) < 1e-9);
});
