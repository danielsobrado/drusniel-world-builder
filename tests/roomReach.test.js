import assert from 'node:assert/strict';
import test from 'node:test';
import { Mesh, BufferGeometry, PerspectiveCamera, Sphere, Vector3 } from 'three/webgpu';
import { anyRoomReached, roomEye, roomReaches } from '../src/editor/world/settlements/view/interior/RoomReach.js';
import { buildExteriorDoorway } from '../src/editor/world/settlements/view/interior/SettlementExteriorDoor.js';
import { SettlementSite } from '../src/editor/world/settlements/view/SettlementSite.js';
import { houseShell } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';

const house = (x, z, yaw) => ({ x, z, yaw, pad: 0, door: { room: [-3, 3, -4, 4], width: 1.2, x: 0.5, z: 4, face: 4.3 } });
const centre = { x: 1000, z: -500 }, origin = { x: 900, z: -450 };

/** An eye at a settlement-local point (world axes). */
function eyeAt([x, z]) {
  const camera = new PerspectiveCamera(68, 16 / 9);
  camera.position.set(x + centre.x - origin.x, 2, z + centre.z - origin.z);
  camera.updateMatrixWorld();
  return roomEye(camera, origin, centre);
}

for (const yaw of [0, 0.7, Math.PI / 2, -2.3]) {
  test(`a room is drawn from its doorstep inwards, for a house turned ${yaw.toFixed(1)}`, () => {
    const building = house(20, -30, yaw), houses = roomReaches([building]).get('0:0');
    // Local (x, z) turned by yaw, then z mirrored into the world.
    const at = (x, z) => [building.x + x * Math.cos(yaw) + z * Math.sin(yaw), -(building.z - x * Math.sin(yaw) + z * Math.cos(yaw))];
    const { doorLeft, doorRight, front, x0, x1, back, inner } = houseShell(building), across = (doorLeft + doorRight) / 2;
    for (const [x, z] of [[0, 0], [x0, back], [x1, back], [x0, inner], [x1, inner], [across, front], [across, front + 2.5]]) {
      assert.equal(anyRoomReached(houses, eyeAt(at(x, z))), true, `room at ${x}, ${z}`);
    }
    assert.equal(anyRoomReached(houses, eyeAt(at(across, front + 12))), false, 'from the street');
  });
}

test('an ordinary open door is closed to the eye by its dark panel, which is what the rule rests on', () => {
  const building = house(0, 0, 0), shell = houseShell(building);
  const panels = openEntrance => {
    let slot = null, count = 0;
    const b = new Proxy({}, { get: (_, name) => (...args) => {
      if (name === 'use') slot = args[0];
      if (name === 'wall' && slot === 'exterior' && args[0] === shell.doorLeft && args[2] === shell.doorRight) count += 1;
      return b;
    } });
    buildExteriorDoorway(b, building, shell, 0, 2.1, openEntrance);
    return count;
  };
  assert.equal(panels(false), 1);
  assert.equal(panels(true), 0);
});

test('a cell draws while one of its houses is reached, and untagged batches keep the plain range', () => {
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
  assert.deepEqual(cull(eyeAt([20, 30])), [true, true]);
  assert.deepEqual(cull(eyeAt([20, 5])), [false, true]);
  assert.deepEqual(cull(roomEye(null, origin, centre)), [true, true]);
});
