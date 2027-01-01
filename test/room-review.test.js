import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { COLLISION_LAYERS } from '../src/editor/collision/CollisionLayers.js';
import { COLLIDER_TYPE_BOX, createPrimitiveCollider } from '../src/editor/collision/colliders/ColliderRecords.js';
import { reviewLight } from '../scripts/lib/interior-review/baseline.mjs';
import { checkEntrance, enterableIndex, reviewCamera, roomPoint, walkRoute } from '../scripts/lib/interior-review/route.mjs';

const config = yaml.load(readFileSync('editor.config.yaml', 'utf8'));
const capsule = yaml.load(readFileSync('config/collision.yaml', 'utf8')).player;
const fixture = yaml.load(readFileSync('config/qa/interior-review.yaml', 'utf8'));
const route = {
  colliders: [], getHeight: () => 1, player: config.player, capsule, spacing: fixture.sampleSpacing,
  path: [{ x: 0, z: 0 }, { x: 2, z: 0 }, { x: 2, z: 1 }],
};

test('review follows every leg both ways at large canonical coordinates', () => {
  const offset = 1234567;
  const path = route.path.map(({ x, z }) => ({ x: x + offset, z: z - offset }));
  const { samples, stops } = walkRoute({ ...route, path });
  assert.equal(samples, 2 * (Math.ceil(2 / route.spacing) + Math.ceil(1 / route.spacing)));
  assert.equal(stops.length, path.length);
  assert.ok(Math.abs(stops[2].z - path[2].z) < 1e-6);
  assert.equal(stops[2].y, 1);
});

test('review refuses a solid between two clear waypoints', () => {
  const obstacle = createPrimitiveCollider({
    sourceId: 'bench', type: COLLIDER_TYPE_BOX, layers: COLLISION_LAYERS.solid, ownerChunkX: 0, ownerChunkZ: 0,
    position: [1, 2, 0], dimensions: [0.2, 2, 2],
    aabb: { minX: 0.9, maxX: 1.1, minY: 1, maxY: 3, minZ: -1, maxZ: 1 },
  });
  assert.throws(() => walkRoute({ ...route, colliders: [obstacle] }), /Blocked/);
});

test('review refuses invalid terrain, repeated stops and skipped substeps', () => {
  assert.throws(() => walkRoute({ ...route, getHeight: () => NaN }), /terrain/);
  assert.throws(() => walkRoute({ ...route, path: [route.path[0], route.path[0]] }), /waypoint/);
  assert.throws(() => walkRoute({ ...route, spacing: capsule.maxSubstepDistance + 1 }), /spacing/);
});

test('review requires a real doorway and body clearance', () => {
  const room = fixture.rooms[0];
  const building = { kind: room.kind, variant: room.variant,
    door: { x: 0, z: 3.2, height: 2.1, width: 1.2, room: [-3, 3, -3, 2.3] } };
  checkEntrance(room, building, capsule);
  assert.throws(() => checkEntrance(room, null, capsule), /Missing/);
  building.door.x = 1;
  assert.throws(() => checkEntrance(room, building, capsule), /entrance/);
  building.door.x = 0;
  building.door.height = capsule.bodyHeight - 0.1;
  assert.throws(() => checkEntrance(room, building, capsule), /entrance/);
});

test('a room is found by its kind and doorway wherever the town puts it', () => {
  const [room] = fixture.rooms;
  assert.ok(fixture.rooms.every(({ index }) => index === undefined));
  const tavern = { kind: room.kind, variant: room.variant, door: { x: 0, z: 3.2, height: 2.1, width: 1.2, room: [-3, 3, -3, 2.3] } };
  const shut = { ...tavern, door: null }, shop = { ...tavern, kind: 'shop' };
  const offset = { ...tavern, door: { ...tavern.door, x: 1 } };
  assert.equal(enterableIndex(room, [shop, shut, offset, tavern, tavern], capsule), 3);
  assert.throws(() => enterableIndex(room, [shop], capsule), /Missing enterable tavern/);
  assert.throws(() => enterableIndex(room, [shut], capsule), /Missing enterable tavern/);
  assert.throws(() => enterableIndex(room, [offset], capsule), /entrance/);
});

test('camera looks down the rotated room axis and survives an origin change', () => {
  for (const cellX of [0, 100000]) {
    const frame = { building: { x: 1, z: 2, yaw: Math.PI / 2, pad: 5 }, settlement: { cellX, cellZ: 3 }, tileSize: 8 };
    const feet = { ...roomPoint(frame, [0, 2]), y: 5 };
    assert.deepEqual(feet, { x: cellX * 8 + 3, z: -26, y: 5 });
    const pose = reviewCamera(frame, feet, [0, 1, 0], config.player);
    assert.ok(Math.abs(pose.yaw - Math.PI / 2) < 1e-6);
    assert.ok(pose.pitch < 0);
    assert.equal(pose.fov, config.player.fovDegrees);
    assert.throws(() => reviewCamera(frame, undefined, [0, 1, 0], config.player), /anchor/);
  }
});

test('review skies preserve night and cloud controls and reject silent preset fallback', () => {
  const skies = fixture.skies.map(spec => reviewLight(spec, config));
  assert.equal(skies.find(s => s.cover === 1).look.overcastAmount, 1);
  assert.ok(skies.some(s => s.look.night));
  assert.ok(skies.every(s => s.exposure > 0));
  assert.throws(() => reviewLight({ preset: 'missing', cover: 0 }, config), /sky/);
});
