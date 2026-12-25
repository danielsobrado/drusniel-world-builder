import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Frustum, Group, Matrix4, MeshBasicNodeMaterial, PerspectiveCamera, Vector3 } from 'three/webgpu';
import { DetailVisibility } from '../src/editor/stylized/lod/detail/DetailVisibility.js';
import { DetailPreparationLeases } from '../src/editor/stylized/lod/detail/DetailPreparationLeases.js';
import { disposeSharedInstanceGeometry, sharedInstanceGeometry } from '../src/editor/stylized/lod/detail/sharedInstanceGeometry.js';
import { createInstancedRenderers, disposeInstancedRenderers } from '../src/editor/stylized/lod/StylizedLodRuntime.js';
import { InstanceAnchor } from '../src/editor/stylized/lod/InstanceAnchor.js';
import { InstancePoolGrowth } from '../src/editor/stylized/lod/InstancePoolGrowth.js';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';

const HOME = { x: 1000000, z: 2000000 };
const row = (x, z) => ({ matrix: new Matrix4().makeTranslation(HOME.x + x, 0, HOME.z + z), fade: 1, seed: 0 });

function fixture(t, { capacity = 8, maxCapacity = 64 } = {}) {
  const state = { origin: { ...HOME } };
  const root = new Group(), geometry = new BoxGeometry(), material = new MeshBasicNodeMaterial();
  const prototypes = [[{ geometry, material }]];
  const options = { root, partsByPrototype: prototypes, name: 'test', castShadow: false };
  const meshes = createInstancedRenderers({ ...options, capacity });
  const view = { root, prototypes, meshes, instanceAnchor: new InstanceAnchor(), layerName: 'test',
    poolGrowth: () => new InstancePoolGrowth(meshes, { ...options, maxCapacity }),
    terrainView: { floatingOrigin: { getState: () => state.origin } } };
  const visibility = new DetailVisibility(view);
  const camera = new PerspectiveCamera(60, 1.5, 0.1, 200);
  t.after(() => { visibility.dispose(); disposeInstancedRenderers(root, meshes); geometry.dispose(); material.dispose(); });
  /** Canonical positions a mesh draws, whatever anchor and root it has. */
  const drawn = mesh => {
    root.updateMatrixWorld(true);
    return Array.from({ length: mesh.count }, (_, index) => {
      const p = new Vector3().fromArray(mesh.instanceMatrix.array, index * 16 + 12).applyMatrix4(mesh.matrixWorld);
      return `${Math.round(p.x + state.origin.x - HOME.x)},${Math.round(p.z + state.origin.z - HOME.z)}`;
    }).sort();
  };
  return { state, view, visibility, camera, drawn, mesh: () => meshes[0][0],
    look: (x, z) => camera.lookAt(camera.position.x + x, camera.position.y, camera.position.z + z) };
}

test('only plants around the view are submitted, and an empty selection draws nothing', t => {
  const { visibility, camera, drawn, mesh, look } = fixture(t);
  look(0, -1);
  visibility.adopt([[row(0, -12), row(0, 20)]]);
  visibility.update(camera);
  assert.deepEqual(drawn(mesh()), ['0,-12']);
  assert.equal(PerfCounters.get('testVisibilityEligible'), 2);
  assert.equal(PerfCounters.get('testVisibilitySubmitted'), 1);
  assert.equal(PerfCounters.get('testVisibilityTriangles'), 12);
  look(1, 0);
  visibility.update(camera);
  assert.equal(mesh().count, 0);
  assert.equal(mesh().visible, false);
});

test('no plant in the camera frustum is ever missing, however fast the camera moves and however little time is left', t => {
  const { visibility, camera, drawn, mesh } = fixture(t, { capacity: 2048, maxCapacity: 2048 });
  const rows = [];
  for (let x = -40; x <= 40; x += 4) for (let z = -40; z <= 40; z += 4) rows.push(row(x, z));
  visibility.adopt([rows]);
  camera.position.y = 2;
  let yaw = 0, urgent = PerfCounters.get('testVisibilityUrgent');
  visibility.update(camera);
  const turns = [0.5, 1, 3, 3, 3, 9, 40, 170, 0.2, 5, 5, 5, 5, 20];
  for (let frame = 0; frame < 84; frame++) {
    yaw += turns[frame % turns.length] * Math.PI / 180;
    camera.position.x += Math.sin(frame) * 0.9;
    camera.position.z += Math.cos(frame * 0.7) * 0.9;
    camera.rotation.set(0.1 * Math.sin(frame), yaw, 0, 'YXZ');
    // No spare time at all: deferred work never runs.
    visibility.update(camera, () => true, () => {});
    camera.updateMatrixWorld();
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    const shown = new Set(drawn(mesh()));
    for (const { matrix } of rows) {
      const e = matrix.elements, x = e[12] - HOME.x, z = e[14] - HOME.z;
      if (frustum.containsPoint(new Vector3(x, 0, z))) assert.ok(shown.has(`${x},${z}`), `frame ${frame}: plant ${x},${z}`);
    }
    assert.ok(shown.size < rows.length, 'culling still happens');
  }
  assert.ok(PerfCounters.get('testVisibilityUrgent') > urgent);
});

test('new resident rows keep the last selection drawn until theirs is published', t => {
  const { visibility, camera, drawn, mesh, look } = fixture(t);
  look(0, -1);
  visibility.adopt([[row(0, -12)]]);
  visibility.update(camera);
  visibility.adopt([[row(0, -12), row(3, -15)]]);
  visibility.update(camera, () => true);
  assert.deepEqual(drawn(mesh()), ['0,-12']);
  assert.equal(mesh().visible, true);
  for (const step of visibility.settle()) assert.equal(step, undefined);
  assert.deepEqual(drawn(mesh()), ['0,-12', '3,-15']);
  assert.equal(visibility.settle().next().done, true, 'nothing left to publish');
});

test('without a camera every resident plant is drawn', t => {
  const { visibility, drawn, mesh } = fixture(t);
  visibility.adopt([[row(0, -12), row(0, 20)]]);
  visibility.complete();
  assert.deepEqual(drawn(mesh()), ['0,-12', '0,20']);
});

test('a steady turn finishes the selections it starts', t => {
  const { visibility, camera, look } = fixture(t, { capacity: 256, maxCapacity: 256 });
  look(0, -1);
  visibility.adopt([Array.from({ length: 200 }, (_, index) => row(0, index - 100))]);
  visibility.update(camera);
  const oneStep = () => { let calls = 0; return () => calls++ > 0; };
  camera.rotation.y += 5 * Math.PI / 180;
  visibility.update(camera, oneStep());
  const { job } = visibility;
  assert.ok(job);
  camera.rotation.y += 4 * Math.PI / 180;
  visibility.update(camera, oneStep());
  assert.equal(visibility.job, job, 'not restarted for each new pose');
});

test('a floating origin move and an anchor rebase leave every plant where it was', t => {
  const { state, visibility, view, camera, drawn, mesh, look } = fixture(t);
  look(0, -1);
  visibility.adopt([[row(0, -12), row(0, 20)]]);
  visibility.update(camera);
  for (const shift of [128, 4096]) {
    state.origin = { x: state.origin.x + shift, z: state.origin.z };
    camera.position.x -= shift;
    view.instanceAnchor.place(view.root, state.origin);
    assert.deepEqual(drawn(mesh()), ['0,-12']);
    camera.position.z -= 1.9;
    visibility.update(camera);
    assert.deepEqual(drawn(mesh()), ['0,-12']);
  }
  assert.equal(view.instanceAnchor.x, state.origin.x, 'the far move rebased the anchor');
});

test('another camera sees every resident plant without copying a vertex buffer', t => {
  const { state, visibility, view, camera, drawn, mesh, look } = fixture(t);
  look(0, -1);
  visibility.adopt([[row(0, -12), row(0, 20)]]);
  visibility.update(camera);
  const capture = () => {
    let seen = null;
    visibility.withAuxiliaryCamera(camera, () => {
      const [parts] = visibility.auxiliary.meshes;
      const own = visibility.auxiliary.root.visible;
      assert.equal(mesh().visible, !own, 'one set or the other');
      seen = drawn(own ? parts[0] : mesh());
    });
    return seen;
  };
  assert.equal(visibility.auxiliary.meshes.length, 0, 'nothing is built until a capture asks');
  assert.deepEqual(capture(), ['0,-12'], 'the first capture uses the selection');
  visibility.update(camera);
  assert.deepEqual(capture(), ['0,-12', '0,20']);
  assert.equal(mesh().visible, true);
  assert.equal(visibility.auxiliary.root.visible, false);
  const [auxiliary] = visibility.auxiliary.meshes[0];
  assert.equal(auxiliary.geometry.attributes.position, mesh().geometry.attributes.position);
  assert.notEqual(auxiliary.geometry.attributes.instanceDither, mesh().geometry.attributes.instanceDither);
  // The main anchor rebases; the auxiliary rows keep theirs.
  state.origin = { x: HOME.x + 4096, z: HOME.z };
  camera.position.x = -4096;
  camera.position.z = -1.9;
  visibility.update(camera, () => false);
  assert.notEqual(view.instanceAnchor.x, visibility.auxiliary.anchor.x);
  assert.deepEqual(capture(), ['0,-12', '0,20']);
});

test('a pool that grows takes its reflection meshes with it, and they come back', t => {
  const { visibility, camera, drawn, mesh, look } = fixture(t, { capacity: 2 });
  look(0, -1);
  visibility.adopt([[row(0, -12)]]);
  visibility.update(camera);
  visibility.withAuxiliaryCamera(camera, () => {});
  visibility.update(camera);
  assert.equal(visibility.auxiliary.ready, true);
  const before = mesh(), old = visibility.auxiliary.meshes[0][0];
  visibility.adopt([[row(0, -12), row(1, -12), row(2, -12)]]);
  visibility.update(camera);
  assert.ok(mesh() !== before);
  assert.deepEqual(drawn(mesh()), ['0,-12', '1,-12', '2,-12']);
  assert.equal(visibility.auxiliary.ready, false);
  assert.equal(old.parent, null);
  visibility.update(camera);
  assert.equal(visibility.auxiliary.meshes[0][0].count, 3);
  assert.equal(visibility.auxiliary.meshes[0][0].geometry.index, mesh().geometry.index);
});

test('disposing a sharing geometry leaves the borrowed attributes to their owner', () => {
  const source = new BoxGeometry(), shared = sharedInstanceGeometry(source, 4);
  let held = null;
  shared.addEventListener('dispose', () => { held = [Object.keys(shared.attributes), shared.index]; });
  disposeSharedInstanceGeometry(shared);
  assert.deepEqual(held, [[], null]);
  assert.ok(source.index && source.attributes.position);
});

test('draws of resident plants out of view are kept under preparation until ready', () => {
  const calls = [];
  let ready = false;
  const leases = new DetailPreparationLeases((mesh, priority) => mesh === 'c' ? null
    : { ready: () => ready, release: () => calls.push(mesh), priority });
  leases.hold([['a'], ['b'], ['c']], [[{}], [], [{}]]);
  leases.hold([['a']], [[{}]]);
  assert.deepEqual([...leases.leases.keys()], ['a'], 'one lease for each resident draw that needs one');
  leases.poll();
  assert.deepEqual(calls, []);
  ready = true;
  leases.poll();
  assert.deepEqual(calls, ['a']);
  leases.dispose();
  assert.deepEqual(calls, ['a']);
});
