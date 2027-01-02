import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three/webgpu';
import { runLabJob } from '../src/labs/runLabJob.js';
import { frameOptions } from '../src/config/FrameArchitecture.js';
import { solidFaces } from '../src/labs/solidFaces.js';
import { StreetOcclusion } from '../src/editor/world/settlements/view/StreetOcclusion.js';
import { GpuStreetRows } from '../src/editor/world/settlements/view/GpuStreetRows.js';
import { streetShader } from '../src/editor/world/settlements/view/streetShader.js';
import { StreetCoverage } from '../src/editor/world/settlements/view/StreetCoverage.js';
import { GeometryWindow, approachDistance, demandPriority } from '../src/editor/world/settlements/view/TownDemand.js';
import { SettlementDrawGroup } from '../src/editor/world/settlements/view/SettlementDrawGroup.js';
import { DrawCostHistory } from '../src/render/preparation/DrawCostHistory.js';
import { DetailLevelSelector } from '../src/editor/stylized/lod/detail/DetailLevelSelector.js';

test('controls isolate prediction and retain behind-camera arrivals', () => {
  assert.equal(frameOptions('?frameArchitecture=1').streetProbe, false);
  assert.equal(frameOptions('?frameArchitecture=0&streetProbe=1').streetCull, true);
  const opts = frameOptions('?townPredict=1&frameArchitecture=0');
  assert.ok(opts.townPredict && !opts.streetCull && !opts.reuseDraws && !opts.drawCosts && !opts.townTiers);
  const origin = { x: 0, z: 0 }, ahead = { x: 200, z: 0 };
  assert.equal(approachDistance({ x: 180, z: 3 }, origin, ahead, 181), 3);
  assert.equal(approachDistance({ x: -8, z: 0 }, origin, ahead, 8), 8);
  assert.ok(demandPriority(180, 3, false, 84) < demandPriority(100, 100, false, 84));
});

test('tier cache evicts cold geometry by byte and entry limits', () => {
  const cache = new GeometryWindow(100, 2);
  cache.put('a', 1, 20);
  cache.put('b', 2, 30);
  assert.equal(cache.get('a'), 1);
  cache.put('c', 3, 40);
  assert.equal(cache.get('b'), null);
  cache.put('a', 4, 80);
  assert.equal(cache.bytes, 80);
  cache.put('d', 5, 110);
  assert.equal(cache.get('d'), null);
  cache.clear();
  assert.equal(cache.bytes, 0);
});

test('first use, version changes and large uploads retain separate estimates', () => {
  const history = new DrawCostHistory(), material = { version: 0 };
  const cold = history.classify(material, 1);
  history.record(cold, material, 3);
  const warm = history.classify(material, 1);
  assert.notEqual(warm, cold);
  assert.notEqual(warm, history.classify(material, 1e7));
  history.record(warm, material, 1);
  assert.equal(history.estimate(warm), 1);
  material.version++;
  assert.equal(history.estimate(history.classify(material, 1)), 3);
});

test('stable indirect lists skip uploads and preserve first instance on LOD changes', () => {
  const selector = new DetailLevelSelector(), geometry = new T.BufferGeometry();
  geometry.userData.detailLevels = [{ start: 0, count: 24 }, { start: 24, count: 6 }];
  selector.draw({ geometry }, [3, 1]);
  const { indirectOffset, indirect: { version } } = geometry;
  selector.draw({ geometry }, [3, 1]);
  assert.equal(geometry.indirect.version, version);
  assert.equal(geometry.indirectOffset, indirectOffset);
  selector.draw({ geometry }, [0, 4]);
  assert.deepEqual(geometry.indirectOffset, [20]);
  assert.equal(geometry.indirect.array[9], 0);
  assert.deepEqual(indirectOffset, [0, 20]);
});

function instances(n) {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('instanceDither', new T.InstancedBufferAttribute(new Float32Array(n * 3), 3));
  return new T.InstancedMesh(geometry, new T.MeshBasicMaterial(), n);
}

test('group copies a dirty scalar row without touching transforms, then handles a rebase', () => {
  const group = new SettlementDrawGroup({}), member = instances(3), mesh = instances(5);
  const slot = { mesh: member, placement: { instanceStart: 2 } };
  group.copyInstances(slot, mesh);
  const version = mesh.instanceMatrix.version;
  const into = mesh.geometry.attributes.instanceDither;
  into.clearUpdateRanges();
  const attr = member.geometry.attributes.instanceDither;
  attr.setX(1, 1);
  attr.addUpdateRange(3, 1);
  attr.needsUpdate = true;
  group.copyInstances(slot, mesh);
  assert.equal(mesh.instanceMatrix.version, version);
  assert.equal(into.getX(3), 1);
  assert.deepEqual(into.updateRanges, [{ start: 9, count: 3 }]);
  member.matrix.makeTranslation(10, 0, 0);
  group.copyInstances(slot, mesh);
  assert.equal(mesh.instanceMatrix.array[44], 10);
});

const WALL = [-4,-3,0, 4,-3,0, 4,3,0, -4,3,0];
const at = (x, y, z) => new T.Matrix4().makeTranslation(x, y, z);
const box = size => new T.Box3(new T.Vector3(-size, -size, -size), new T.Vector3(size, size, size));

/** One group: a design with a wall at `rows[0]`, and one of small boxes at the rest. */
function street(rows, { size = 0.5, spare = true } = {}) {
  const mesh = instances(rows.length), { geometry } = mesh;
  rows.forEach((row, index) => mesh.setMatrixAt(index, at(...row)));
  geometry.attributes.instanceDither.setX(0, 1);
  // As the distance fade leaves every town material.
  mesh.material.alphaTest = 0.001;
  const member = (streetFaces, half, instanceStart, count) => ({ placedIn: mesh, placement: { instanceStart }, count,
    mesh: { userData: { streetFaces }, geometry: { boundingBox: box(half) } } });
  const members = [member([WALL], 4, 0, 1), member(null, size, 1, rows.length - 1)];
  const args = new Uint32Array(spare ? 20 : 10);
  args.set([60000, 1, 0, 0, 0, 60000, rows.length - 1, 30, 7, 1]);
  geometry.indirect = { array: args, needsUpdate: false };
  geometry.indirectOffset = [0, 20];
  mesh.userData.memberSlots = 2;
  return { mesh, geometry, args, groups: new Set([{ mesh, members, stride: 5, castShadow: true, hasStreetFaces: true }]) };
}

function drawn({ mesh, geometry }, camera) {
  mesh.onBeforeRender({}, {}, camera, geometry, mesh.material);
  const { indirectOffset } = geometry;
  mesh.onAfterRender({}, {}, camera, geometry, mesh.material);
  assert.deepEqual(geometry.indirectOffset, [0, 20], 'other passes keep the full list');
  return indirectOffset;
}

test('a wall hides houses one by one, in the exact camera pass alone', () => {
  const camera = new T.PerspectiveCamera(90, 1, 0.1, 100), filter = new StreetOcclusion(() => 0);
  const hidden = street([[0, 0, -4], [0, 0, -10], [1, 1, -9]]);
  filter.update(hidden.groups, camera);
  assert.deepEqual(drawn(hidden, camera), [0]);
  assert.deepEqual(drawn(hidden, camera.clone()), [0, 20]);
  camera.matrixWorld.makeTranslation(1, 0, 0);
  assert.deepEqual(drawn(hidden, camera), [0, 20], 'the camera moved since');
  camera.matrixWorld.identity();
  hidden.geometry.attributes.instanceDither.setX(0, 0.9);
  filter.update(hidden.groups, camera);
  assert.deepEqual(drawn(hidden, camera), [0, 20], 'a fading wall hides nothing');

  // In front, behind, two in front, behind: two runs from the spare records, the group's own untouched.
  const rows = [[0, 0, -4], [0, 0, -2], [0, 0, -10], [1, 0, -2], [-1, 0, -2], [0, 0, -12]];
  const mixed = street(rows), own = [...mixed.args.subarray(0, 10)];
  filter.update(mixed.groups, camera);
  assert.deepEqual(drawn(mixed, camera), [0, 40, 60]);
  assert.deepEqual([...mixed.args], [...own, 60000, 1, 30, 7, 1, 60000, 2, 30, 7, 3]);
  assert.equal(mixed.geometry.indirect.needsUpdate, true);
  const full = street(rows, { spare: false });
  filter.update(full.groups, camera);
  assert.deepEqual(drawn(full, camera), [0, 20], 'without records the design is drawn whole');
});

test('a group with nothing in view is left out of the main pass and kept for shadows', () => {
  const camera = new T.PerspectiveCamera(90, 1, 0.1, 100), light = new T.OrthographicCamera(), filter = new StreetOcclusion(() => 0);
  const town = street([[0, 0, 20], [0, 0, 30]]);
  filter.update(town.groups, camera);
  assert.equal(town.mesh.layers.test(camera.layers), false);
  assert.equal(town.mesh.layers.test(light.layers), true);
  camera.matrixWorld.makeRotationY(Math.PI);
  assert.equal(town.mesh.layers.test(camera.layers), true, 'turned since the last update');
  filter.update(town.groups, camera);
  assert.equal(town.mesh.layers.test(camera.layers), true);
});

test('a failed card filter hands its runs back to the CPU list', (context) => {
  context.mock.method(console, 'error', () => {});
  const gpu = new GpuStreetRows(null, new StreetCoverage()), { mesh, geometry } = street([[0, 0, -4], [0, 0, -10]]);
  let dropped = false;
  gpu.entries.set(mesh, { drop: () => { dropped = true; gpu.entries.delete(mesh); } });
  gpu.fail(new Error('lost'));
  assert.equal(geometry.indirect.needsUpdate, true);
  assert.ok(dropped && gpu.failed);
});

test('the card tests every design with a box, however small', () => {
  // The size limit saves the CPU a draw command; on the card each record is drawn anyway, and a limit left hidden houses in.
  assert.match(streetShader, /let eligible = box\.low\.w > 0\.0;/);
});

test('floors are no blockers and the two halves of a wall are joined', () => {
  const part = (slot, ...array) => ({ slot, attributes: { position: { array } } });
  assert.deepEqual(solidFaces(part('wood', -5,0,-5, 5,0,-5, 5,0,5)), []);
  assert.equal(solidFaces(part('recess', -5,-4,0, 5,-4,0, 0,6,0)), null);
  const [wall, ...others] = solidFaces(part('mortar', -4,-3,0, 4,-3,0, 4,3,0, -4,-3,0, 4,3,0, -4,3,0));
  assert.equal(others.length, 0);
  assert.equal(wall.length, 12);
  const bent = solidFaces(part('mortar', -4,-3,0, 4,-3,0, 4,3,0, -4,-3,0, 4,3,0, -4,3,0.1));
  assert.deepEqual(bent.map(face => face.length), [9, 9], 'a bent wall stays two flat faces');
});

test('nothing that can be seen is ever hidden', () => {
  let seed = 7;
  const random = (from, to) => { seed = seed * 16807 % 2147483647; return from + (to - from) * seed / 2147483647; };
  const camera = new T.PerspectiveCamera(68, 16 / 9, 0.1, 1000), coverage = new StreetCoverage(), point = new T.Vector3();
  // An uneven projection, as temporal anti-aliasing makes it.
  camera.projectionMatrix.elements[8] = 0.03; camera.projectionMatrix.elements[9] = -0.02;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  const ray = new T.Ray(), hit = new T.Vector3(), corners = [0, 1, 2, 3].map(() => new T.Vector3());
  let offScreen = 0, behindWalls = 0;
  for (let trial = 0; trial < 6000; trial++) {
    camera.position.set(random(-50, 50), random(1, 9), random(-50, 50));
    camera.rotation.set(random(-0.5, 0.5), random(-3, 3), 0, 'YXZ');
    camera.updateMatrixWorld();
    coverage.begin(camera);
    const place = (x, y, z) => new T.Matrix4().makeRotationY(random(-3, 3)).setPosition(point.set(x, y, z).applyMatrix4(camera.matrixWorld));
    const walls = trial % 3 ? [0, 1].map(() => place(random(-8, 8), random(-2, 2), random(-16, 1))) : [];
    for (const wall of walls) coverage.add(WALL, wall, T.DoubleSide);
    const bounds = box(1), house = place(random(-60, 60), random(-4, 4), random(-60, 5));
    house.scale(new T.Vector3(random(0.5, 5), random(0.5, 4), random(0.5, 5)));
    if (!coverage.hides(bounds, house)) continue;
    if (walls.length) behindWalls++; else offScreen++;
    for (let sample = 0; sample < 60; sample++) {
      const face = sample % 3, on = [random(-1, 1), random(-1, 1), random(-1, 1)];
      on[face] = sample % 2 ? 1 : -1;
      const world = new T.Vector3(...on).applyMatrix4(house);
      const local = world.clone().applyMatrix4(camera.matrixWorldInverse);
      if (local.z > -camera.near) continue;
      local.applyMatrix4(camera.projectionMatrix);
      if (Math.abs(local.x) > 1 || Math.abs(local.y) > 1) continue;
      const covered = walls.some(wall => {
        corners.forEach((corner, i) => corner.fromArray(WALL, i * 3).applyMatrix4(wall));
        ray.origin.copy(camera.position); ray.direction.copy(world).sub(camera.position).normalize();
        const met = ray.intersectTriangle(corners[0], corners[1], corners[2], false, hit) ?? ray.intersectTriangle(corners[0], corners[2], corners[3], false, hit);
        return met && met.distanceTo(camera.position) < world.distanceTo(camera.position);
      });
      assert.ok(covered, `trial ${trial}: a visible point was hidden`);
    }
  }
  assert.ok(offScreen > 200 && behindWalls > 200, `${offScreen} off the screen, ${behindWalls} behind walls`);
});

test('paired house cache shares single-tier records and batches only missing levels', async () => {
  const saved = new Map(), calls = [];
  const context = {
    store: { read: async key => saved.get(key.id), write: async (key, value) => saved.set(key.id, value) },
    generators: { houses: () => ({
      id: 'houses', generatorVersion: 'test', normalize: x => x,
      generate: (_, { levels }) => {
        calls.push(levels);
        return levels.map(level => ({ level, parts: [] }));
      },
    }) },
  };
  const run = async (levels, seed = 1) => {
    const result = await runLabJob({ lab: 'houses', input: { seed }, levels, options: { independentTiers: true } }, context);
    await result.keep();
    assert.deepEqual(result.meshes.map(mesh => mesh.level), levels);
    return result.hit;
  };
  assert.equal(await run(['far']), false);
  assert.equal(await run(['near', 'far']), false);
  assert.equal(await run(['near']), true);
  assert.equal(await run(['near', 'far'], 2), false);
  assert.equal(await run(['far'], 2), true);
  assert.deepEqual(calls, [['far'], ['near'], ['near', 'far']]);
});
