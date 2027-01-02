import assert from 'node:assert/strict';
import test from 'node:test';
import { DoubleSide, Mesh, MeshBasicMaterial, Object3D, Raycaster, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { CharacterMotor } from '../src/editor/collision/character/CharacterMotor.js';
import { COLLISION_BUILD_DEFERRED } from '../src/editor/collision/CollisionBuildResult.js';
import { CollisionWorld } from '../src/editor/collision/CollisionWorld.js';
import { createSweptCapsuleAabb } from '../src/editor/collision/colliders/ColliderBounds.js';
import { findMeshSideContact, findMeshTopSupport } from '../src/editor/collision/mesh/MeshCapsuleQuery.js';
import { CragCollisionProvider } from '../src/editor/collision/providers/CragCollisionProvider.js';
import { ALPINE_CELL_METERS, ALPINE_ROCK_KINDS } from '../src/editor/stylized/alpine/alpineRockField.js';
import { createAlpineRockGeometry } from '../src/editor/stylized/alpine/alpineRockGeometry.js';
import { placeAlpineRock } from '../src/editor/stylized/alpine/AlpineRockView.js';
import { CELL_PENDING } from '../src/editor/stylized/lod/CellResidency.js';

const SIZE = 128, EYE = 1.7, CONFIG = { minimumCollidableHeight: 0.3, minimumCollidableWidth: 0.4, bvhMaxLeafTriangles: 4 };
const material = new MeshBasicMaterial({ side: DoubleSide });
const crag = (kind, extra = {}) => ({ x: 64, y: 0, z: -64, scale: 6, stretch: 1.27, yaw: 0.8, dx: 0.5, dz: -0.3, kind, burial: 0.42, tiltFactor: 0.55, ...extra });

/** One crag in the middle of chunk 0, as the game draws it and as the player meets it. */
function standing(rock) {
  const cell = [Math.floor(rock.x / ALPINE_CELL_METERS), Math.floor(rock.z / ALPINE_CELL_METERS)];
  const provider = new CragCollisionProvider({ view: { rocksInCell: (x, z) => (x === cell[0] && z === cell[1] ? [rock] : null) }, chunkWorldSize: SIZE, config: CONFIG });
  const world = new CollisionWorld({ chunkWorldSize: SIZE, binSize: 12 });
  provider.attachWorld(world);
  const { colliders } = provider.buildChunkData(0, 0);
  world.replaceOwnerChunk({ chunkX: 0, chunkZ: 0, revision: 1, colliders });
  const place = new Object3D();
  placeAlpineRock(place, rock, { x: 0, z: 0 });
  const mesh = new Mesh(createAlpineRockGeometry(rock.kind), material);
  mesh.matrixWorld.copy(place.matrix);
  const ray = new Raycaster();
  const eyeInside = ({ x, y, z }) => {
    ray.set(new Vector3(x, y + EYE, z), new Vector3(0.013, 1, 0.017).normalize());
    return ray.intersectObject(mesh).length % 2 === 1;
  };
  const surface = new MeshBVH(mesh.geometry.clone().applyMatrix4(place.matrix));
  const nearest = ({ x, y, z }) => surface.closestPointToPoint(new Vector3(x, y + EYE, z));
  const motor = new CharacterMotor({
    collisionRuntime: {
      querySweptCapsule: ({ layers, out, ...sweep }) => world.collectCandidates(createSweptCapsuleAabb(sweep), layers, out),
      checkMovementReadiness: () => ({ ready: true, missing: [] }),
      findMeshSideContact: (capsule, collider, skinWidth, out) => findMeshSideContact({ capsule, collider, prototype: world.getPrototype(collider.prototypeId), skinWidth, out }),
      findMeshTopSupport: (options) => findMeshTopSupport({ ...options, prototype: world.getPrototype(options.collider.prototypeId) }),
    },
    terrainProvider: {
      constrainMovement: ({ endX, endZ }) => ({ x: endX, z: endZ, constrained: false }),
      sample: () => ({ sourceId: 'terrain', height: 0, normal: { x: 0, y: 1, z: 0 }, walkable: true }),
    },
    config: { radius: 0.35, bodyHeight: 1.8, skinWidth: 0.03, maxSlopeDegrees: 50, maxSubstepDistance: 0.35, maxIterations: 4 },
    stepHeight: 0.45,
    groundSnapDistance: 0.6,
  });
  const walk = (start, angle, meters, visit = () => {}) => {
    let position = start;
    for (let gone = 0; gone < meters; gone += 0.15) {
      const result = motor.move({ start: position, displacement: { x: Math.cos(angle) * 0.15, z: Math.sin(angle) * 0.15 }, grounded: true });
      position = { ...result.position, y: result.supportHeight ?? result.position.y };
      visit(position);
    }
    return position;
  };
  const solidNear = ({ x, y, z }, reach) => motor.solidWithin({ x, y: y + EYE, z }, reach);
  return { colliders, walk, eyeInside, nearest, solidNear, dispose: () => { provider.dispose(); mesh.geometry.dispose(); } };
}

/** How far up a near plane reaches, and how far its corners are from the eye, at 68 degrees and 16:9. */
const RISE = Math.tan(34 * Math.PI / 180), CORNER = Math.hypot(1, RISE, RISE * 16 / 9);

test('a player who walks at a crag of any kind never gets their eye inside it, nor cuts it open with the near plane', () => {
  for (let kind = 0; kind < ALPINE_ROCK_KINDS; kind += 1) {
    for (const scale of [3, 6, 14]) {
      const rock = crag(kind, { scale }), { walk, eyeInside, nearest, solidNear, dispose } = standing(rock);
      for (let way = 0; way < 8; way += 1) {
        const angle = way * Math.PI / 4, far = scale * 2;
        walk({ x: rock.x - Math.cos(angle) * far, y: 0, z: rock.z - Math.sin(angle) * far }, angle, far * 1.2, (at) => {
          assert.equal(eyeInside(at), false, `kind ${kind}, scale ${scale}, way ${way}: eye inside at ${JSON.stringify(at)}`);
          // PlayerController draws from 0.5 m, and from 0.12 m while something solid is this near.
          const near = solidNear(at, 0.5 * CORNER + 0.15) ? 0.12 : 0.5;
          const { distance, point } = nearest(at);
          // The rounded head passes close under an overhang, which a level gaze does not reach.
          if (point.y < at.y + EYE + near * RISE) assert.ok(distance >= near * CORNER, `kind ${kind}, scale ${scale}, way ${way}: ${distance} m away, drawn from ${near} m`);
        });
      }
      dispose();
    }
  }
});

test('a player who starts inside a crag, as an old save may, can walk out of it', () => {
  for (let kind = 0; kind < ALPINE_ROCK_KINDS; kind += 1) {
    const rock = crag(kind), { walk, eyeInside, dispose } = standing(rock);
    const inside = { x: rock.x, y: 0, z: rock.z };
    assert.equal(eyeInside(inside), true, `kind ${kind}: starts inside`);
    const out = (at) => Math.hypot(at.x - rock.x, at.z - rock.z) > rock.scale * 2;
    for (let way = 0; way < 8; way += 1) {
      // Straight on; where a hollow of the rock holds them, whichever way is open.
      let end = walk(inside, way * Math.PI / 4, rock.scale * 3);
      for (let turn = 1; turn < 8 && !out(end); turn += 1) end = walk(end, (way + turn) * Math.PI / 4, rock.scale * 3);
      assert.ok(out(end), `kind ${kind}, way ${way}: gets out`);
    }
    dispose();
  }
});

test('a chunk with many new shapes makes one of them a build, and is whole once all are made', () => {
  const rocks = [0.6, 0.9, 1.2].map((stretch, index) => crag(1, { stretch, x: 64 + index }));
  const provider = new CragCollisionProvider({ view: { rocksInCell: (x, z) => (x === 2 && z === -2 ? rocks : null) }, chunkWorldSize: SIZE, config: CONFIG });
  provider.attachWorld(new CollisionWorld({ chunkWorldSize: SIZE, binSize: 12 }));
  const builds = Array.from({ length: 3 }, () => provider.buildChunkData(0, 0));
  assert.deepEqual(builds.map((build) => build.colliders?.length), [undefined, undefined, 3]);
  provider.dispose();
});

test('pebbles stay walk-through, and a chunk waits for cells whose ground is not made yet', () => {
  const small = standing(crag(0, { scale: 0.35 }));
  assert.equal(small.colliders.length, 0);
  small.dispose();
  const pending = new CragCollisionProvider({ view: { rocksInCell: () => CELL_PENDING }, chunkWorldSize: SIZE, config: CONFIG });
  assert.equal(pending.buildChunkData(0, 0), COLLISION_BUILD_DEFERRED);
});
