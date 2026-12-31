import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three/webgpu';
import { runLabJob } from '../src/labs/runLabJob.js';
import { frameOptions } from '../src/config/FrameArchitecture.js';
import { solidFaces } from '../src/labs/solidFaces.js';
import { StreetOcclusion } from '../src/editor/world/settlements/view/StreetOcclusion.js';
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

test('a closed face filters only completely hidden draws in the exact camera pass', () => {
  const camera = new T.PerspectiveCamera(90, 1, 0.1, 100);
  const mesh = instances(3), geometry = mesh.geometry;
  const face = { slot: 'stone', attributes: { position: { array: [-5,-4,0, 5,-4,0, 0,6,0] } } };
  assert.equal(solidFaces({ ...face, slot: 'recess' }), null);
  const members = [0, 1].map(i => ({
    mesh: { userData: { streetFaces: i ? null : solidFaces(face) },
      geometry: { boundingSphere: new T.Sphere(new T.Vector3(), i ? 0.5 : 8) } },
    placedIn: mesh, placement: { instanceStart: i }, count: 1,
  }));
  const groups = new Set([{ mesh, members, stride: 5, castShadow: true, hasStreetFaces: true }]);
  const full = geometry.indirectOffset = [0, 20];
  mesh.setMatrixAt(0, new T.Matrix4().makeTranslation(0, 0, -4));
  mesh.setMatrixAt(1, new T.Matrix4().makeTranslation(0, 0, -10));
  mesh.setMatrixAt(2, new T.Matrix4().makeTranslation(0, 0, -2));
  geometry.attributes.instanceDither.setX(0, 1);
  const filter = new StreetOcclusion(() => 0);
  function draw(view, expected) {
    mesh.onBeforeRender({}, {}, view, geometry, mesh.material);
    assert.deepEqual(geometry.indirectOffset, expected);
    mesh.onAfterRender({}, {}, view, geometry, mesh.material);
    assert.equal(geometry.indirectOffset, full);
  }
  filter.update(groups, camera);
  draw(camera, [0]);
  draw(camera.clone(), full);
  camera.matrixWorld.makeTranslation(1, 0, 0);
  draw(camera, full);
  camera.matrixWorld.identity();
  members[1].count = 2;
  filter.update(groups, camera);
  draw(camera, full);
  members[1].count = 1;
  geometry.attributes.instanceDither.setX(0, 0.9);
  filter.update(groups, camera);
  draw(camera, full);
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
