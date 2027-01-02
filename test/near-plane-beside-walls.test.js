import assert from 'node:assert/strict';
import test from 'node:test';
import { CharacterMotor } from '../src/editor/collision/character/CharacterMotor.js';
import { COLLISION_LAYERS } from '../src/editor/collision/CollisionLayers.js';
import { COLLIDER_TYPE_BOX, createPrimitiveCollider } from '../src/editor/collision/colliders/ColliderRecords.js';
import { TerrainCollisionProvider } from '../src/editor/collision/providers/TerrainCollisionProvider.js';
import { PlayerController } from '../src/editor/player/PlayerController.js';

const BODY = { radius: 0.35, bodyHeight: 1.8, skinWidth: 0.03, maxSlopeDegrees: 50, maxSubstepDistance: 0.35, maxIterations: 4 };
const ORIGIN_X = 1000;

/** A wall whose face stands at canonical x = 1000, from `bottom` up; the render origin lies there too. */
function besideWall(t, { bottom = 0, top = 3 } = {}) {
  const target = { addEventListener() {}, removeEventListener() {} };
  const before = { window: globalThis.window, document: globalThis.document };
  globalThis.window = target;
  globalThis.document = { ...target, pointerLockElement: null, exitPointerLock() {} };
  const wall = createPrimitiveCollider({
    sourceId: 'wall', type: COLLIDER_TYPE_BOX, layers: COLLISION_LAYERS.blocking, ownerChunkX: 0, ownerChunkZ: 0,
    position: [ORIGIN_X + 0.5, (bottom + top) / 2, 0], dimensions: [1, top - bottom, 20],
    aabb: { minX: ORIGIN_X, maxX: ORIGIN_X + 1, minY: bottom, maxY: top, minZ: -10, maxZ: 10 },
  });
  const runtime = {
    update() {}, resetTracking() {}, checkMovementReadiness: () => ({ ready: true }),
    querySweptCapsule: ({ out }) => { out.length = 0; out.push(wall); return out; },
  };
  const player = new PlayerController({
    canvas: target,
    terrainView: {
      getWorldHeight: () => 0,
      floatingOrigin: { toCanonical: (x, z) => ({ x: x + ORIGIN_X, z }), toRender: (x, z) => ({ x: x - ORIGIN_X, z }) },
    },
    config: { fovDegrees: 68, eyeHeight: 1.7, stepHeight: 1.1, groundSnapDistance: 0.6, walkSpeed: 3, runMultiplier: 2, gravity: 24, jumpSpeed: 8, maxPitchDegrees: 85 },
  });
  player.resize(1920, 1080);
  const terrainProvider = new TerrainCollisionProvider({ getHeight: () => 0, sampleDistance: BODY.radius });
  player.attachCollision({ runtime, motor: new CharacterMotor({ collisionRuntime: runtime, terrainProvider, config: BODY, stepHeight: 1.1, groundSnapDistance: 0.6 }) });
  player.setEnabled(true);
  t.after(() => { player.dispose(); Object.assign(globalThis, before); });
  let time = 0;
  return { player, nearAt(x) { player.setPose({ x, z: 0 }); player.update(time += 16); return player.camera.near; } };
}

/** How far from the eye the corners of the picture start. */
function cornerReach({ near, fov, aspect }) {
  const rise = Math.tan(fov * Math.PI / 360);
  return near * Math.hypot(1, rise, rise * aspect);
}

test('no corner of the picture reaches a wall the body can come up to', (t) => {
  const { player, nearAt } = besideWall(t);
  const open = nearAt(-10), openReach = cornerReach(player.camera);
  for (let gap = BODY.radius + BODY.skinWidth; gap < openReach + 1; gap += 0.05) {
    nearAt(-gap);
    assert.ok(cornerReach(player.camera) < gap, `cut open from ${gap.toFixed(2)} m`);
  }
  assert.equal(nearAt(-10), open, 'the far view gets its depth back');
});

test('the near plane does not flutter where a wall comes into reach', (t) => {
  const { nearAt } = besideWall(t);
  const open = nearAt(-10);
  let edge = 3;
  while (nearAt(-edge) === open) edge -= 0.01;
  assert.equal(nearAt(-edge - 0.05), nearAt(-edge));
});

test('a near plane set from outside stays, as the flicker check needs', (t) => {
  const { player, nearAt } = besideWall(t);
  nearAt(-0.5);
  player.camera.near *= 0.9;
  const nudged = player.camera.near;
  player.update(1000);
  assert.equal(player.camera.near, nudged);
});

test('what lies well below the eye leaves the near plane alone', (t) => {
  const { nearAt } = besideWall(t, { top: 0.5 });
  assert.equal(nearAt(-0.4), nearAt(-10));
});
