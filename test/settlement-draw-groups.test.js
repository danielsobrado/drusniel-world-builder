import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';

import { SettlementDrawGroups } from '../src/editor/world/settlements/view/SettlementDrawGroups.js';
import { GROUPED_LAYER } from '../src/editor/world/settlements/view/SettlementDrawGroup.js';
import { SettlementMaterialCanon, workshopMaterialSignature } from '../src/editor/world/settlements/view/SettlementMaterialCanon.js';
import { fakeVertexGpu } from './helpers/fakeVertexGpu.js';

const gpu = fakeVertexGpu(), { renderer } = gpu;

function member(root, source, { capacity, count, x, list = false }) {
  const box = new THREE.BoxGeometry(1, 1, 1);
  const geometry = list ? box.toNonIndexed() : box;
  geometry.setAttribute('instanceDither', new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3));
  const mesh = new THREE.InstancedMesh(geometry, source, capacity);
  mesh.instanceMatrix = new THREE.StorageInstancedBufferAttribute(mesh.instanceMatrix.array, 16);
  for (let index = 0; index < count; index += 1) {
    mesh.setMatrixAt(index, new THREE.Matrix4().makeTranslation(index, 0, 0));
    geometry.attributes.instanceDither.setXYZ(index, 1, index / 10, 1);
  }
  mesh.count = count;
  mesh.position.set(x, 0, 0);
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  root.add(mesh);
  return mesh;
}

test('meshes of one material draw as one indirect multi-draw, each from its own instance range', () => {
  const root = new THREE.Group();
  const groups = new SettlementDrawGroups({ root, renderer });
  const source = new THREE.MeshStandardNodeMaterial();
  const a = member(root, source, { capacity: 8, count: 2, x: 100 });
  const b = member(root, source, { capacity: 4, count: 3, x: -50 });
  groups.add(a);
  groups.add(b);
  groups.update(null, null);

  assert.equal(groups.groups.size, 1);
  const [group] = groups.groups.values();
  const mesh = group.mesh;
  assert.ok(mesh && mesh.visible);
  assert.ok(a.layers.isEnabled(GROUPED_LAYER) && !a.layers.isEnabled(0));
  const args = [...mesh.geometry.indirect.array.subarray(0, 10)];
  const indices = a.geometry.index.count, vertices = a.geometry.attributes.position.count;
  assert.deepEqual(args, [indices, 2, 0, 0, 0, indices, 3, indices, vertices, 8]);
  // b's third instance, at its anchor: translation 2 + (-50).
  assert.equal(mesh.instanceMatrix.array[(8 + 2) * 16 + 12], -48);
  assert.equal(mesh.geometry.attributes.instanceDither.array[(8 + 1) * 3 + 1], Math.fround(0.1));
  assert.equal(gpu.read(mesh.geometry.index)[indices], new THREE.BoxGeometry(1, 1, 1).index.array[0]);

  // A selection write reaches the group on the next update; a dropped member draws nothing.
  b.setMatrixAt(0, new THREE.Matrix4().makeTranslation(7, 0, 0));
  b.instanceMatrix.needsUpdate = true;
  a.count = 0;
  groups.update(null, null);
  assert.equal(mesh.instanceMatrix.array[8 * 16 + 12], -43);
  assert.equal(mesh.geometry.indirect.array[1], 0);

  root.remove(a);
  root.remove(b);
  groups.update(null, null);
  assert.equal(groups.groups.size, 0);
  assert.equal(mesh.parent, null);
});

test('a member waits for publication, and a full group rebuilds with every live member', () => {
  const root = new THREE.Group();
  const groups = new SettlementDrawGroups({ root, renderer });
  const source = new THREE.MeshStandardNodeMaterial();
  const first = member(root, source, { capacity: 8, count: 1, x: 0 });
  first.visible = false;
  groups.add(first);
  groups.update(null, null);
  assert.equal(groups.groups.size, 0, 'unpublished meshes draw themselves');
  first.visible = true;
  groups.update(null, null);
  const [group] = groups.groups.values();
  const before = group.mesh;
  const big = member(root, source, { capacity: 256, count: 1, x: 0 });
  groups.add(big);
  groups.update(null, null);
  assert.notEqual(group.mesh, before, 'outgrew its instance buffer');
  assert.equal(before.parent, null);
  assert.deepEqual([...group.mesh.geometry.indirect.array.subarray(5, 7)], [big.geometry.index.count, 1]);
});

test('a published member out of view joins its group, so its geometry is not kept twice', () => {
  const card = fakeVertexGpu(), root = new THREE.Group(), groups = new SettlementDrawGroups({ root, renderer: card.renderer });
  const mesh = member(root, new THREE.MeshStandardNodeMaterial(), { capacity: 8, count: 0, x: 0 });
  mesh.visible = false;
  groups.add(mesh);
  groups.update(null, null);
  assert.equal(groups.groups.size, 0);
  mesh.userData.published = true;
  groups.update(null, null);
  const [group] = groups.groups.values();
  assert.equal(mesh.geometry.attributes.position.array.length, 0);
  assert.equal(group.mesh.geometry.indirect.array[1], 0, 'nothing of it is drawn');
  assert.ok(group.mesh.geometry.boundingSphere, 'three sorts by it, and must not measure vertices that are only on the card');
  mesh.count = 1;
  mesh.visible = true;
  groups.update(null, null);
  assert.equal(group.mesh.geometry.indirect.array[1], 1);
});

test('without indirect-first-instance nothing is grouped', () => {
  const root = new THREE.Group();
  const groups = new SettlementDrawGroups({ root, renderer: { backend: { isWebGPUBackend: true }, hasFeature: () => false } });
  const source = new THREE.MeshStandardNodeMaterial();
  const mesh = member(root, source, { capacity: 8, count: 1, x: 0 });
  groups.add(mesh);
  groups.update(null, null);
  assert.equal(groups.groups.size, 0);
  assert.equal(mesh.layers.mask, 1);
});

test('equal workshop materials are shared; a different colour or texture is not', () => {
  const canon = new SettlementMaterialCanon();
  const map = new THREE.Texture();
  const make = (color, texture = map) => ({ roof: new THREE.MeshStandardNodeMaterial({ color, map: texture }) });
  const first = canon.adopt('a', make('#884422'), true);
  const second = canon.adopt('b', make('#884422'), true);
  const third = canon.adopt('c', make('#224488'), true);
  const fourth = canon.adopt('d', make('#884422', new THREE.Texture()), true);
  assert.ok(second.materials.roof === first.materials.roof);
  assert.deepEqual(Object.keys(second.fresh), []);
  assert.ok(third.materials.roof !== first.materials.roof);
  assert.ok(fourth.materials.roof !== first.materials.roof);
  canon.release('a');
  canon.release('b');
  assert.equal(canon.adopt('e', make('#884422'), true).fresh.roof !== undefined, true);
  // Plaster and bare masonry grade a mortar differently.
  const mortar = new THREE.MeshStandardNodeMaterial();
  assert.notEqual(workshopMaterialSignature(mortar, 'mortar', true), workshopMaterialSignature(mortar, 'mortar', false));
  assert.equal(workshopMaterialSignature(mortar, 'roof', true), workshopMaterialSignature(mortar, 'roof', false));
});

test('triangle-list members draw with four indirect arguments each', () => {
  const root = new THREE.Group();
  const groups = new SettlementDrawGroups({ root, renderer });
  const source = new THREE.MeshStandardNodeMaterial();
  const a = member(root, source, { capacity: 8, count: 2, x: 0, list: true });
  const b = member(root, source, { capacity: 8, count: 1, x: 0, list: true });
  groups.add(a);
  groups.add(b);
  groups.update(null, null);
  const [group] = groups.groups.values();
  const vertices = a.geometry.attributes.position.count;
  assert.equal(group.mesh.geometry.index, null);
  assert.deepEqual([...group.mesh.geometry.indirect.array.subarray(0, 8)], [vertices, 2, 0, 0, vertices, 1, vertices, 8]);
  assert.deepEqual(group.mesh.geometry.indirectOffset, [0, 16]);
});

test('a member with nothing in view issues no draw, and issues one again when it has', () => {
  const root = new THREE.Group(), groups = new SettlementDrawGroups({ root, renderer });
  const source = new THREE.MeshStandardNodeMaterial();
  const a = member(root, source, { capacity: 8, count: 2, x: 0 }), b = member(root, source, { capacity: 8, count: 1, x: 0 });
  groups.add(a);
  groups.add(b);
  groups.update(null, null);
  const { geometry } = [...groups.groups.values()][0].mesh;
  assert.deepEqual(geometry.indirectOffset, [0, 20]);
  a.count = 0;
  groups.update(null, null);
  assert.deepEqual(geometry.indirectOffset, [20]);
  const steady = geometry.indirectOffset;
  groups.update(null, null);
  assert.equal(geometry.indirectOffset, steady);
  a.count = 1;
  groups.update(null, null);
  assert.deepEqual(geometry.indirectOffset, [0, 20]);
});

test('a rebuild waits for the draw-preparation queue while the old mesh keeps drawing', () => {
  const root = new THREE.Group();
  let ready = false;
  const preparation = { settings: { enabled: true }, requestMaterial() {}, isMaterialReady: () => ready, cancel() {} };
  const groups = new SettlementDrawGroups({ root, renderer, getPreparation: () => preparation });
  const source = new THREE.MeshStandardNodeMaterial();
  const a = member(root, source, { capacity: 8, count: 1, x: 0 });
  groups.add(a);
  groups.update(null, null);
  const [group] = groups.groups.values();
  assert.equal(group.mesh, null, 'first build still preparing');
  assert.ok(!a.layers.isEnabled(GROUPED_LAYER), 'draws itself meanwhile');
  ready = true;
  groups.update(null, null);
  assert.ok(group.mesh?.parent === groups.container);
  assert.ok(a.layers.isEnabled(GROUPED_LAYER));
  const old = group.mesh;
  const indices = a.geometry.index.count;
  ready = false;
  const big = member(root, source, { capacity: 512, count: 1, x: 0 });
  groups.add(big);
  groups.update(null, null);
  assert.ok(group.mesh === old && old.parent === groups.container, 'old mesh still drawn');
  assert.equal(old.visible, true, 'old mesh stays visible while replacement prepares');
  assert.deepEqual([...old.geometry.indirect.array.subarray(0, 5)], [indices, 1, 0, 0, 0],
    'old mesh keeps live indirect draw count during staged rebuild');
  assert.ok(!big.layers.isEnabled(GROUPED_LAYER));
  // Live updates to existing members still propagate to the old mesh on subsequent frames.
  a.setMatrixAt(0, new THREE.Matrix4().makeTranslation(9, 0, 0));
  a.instanceMatrix.needsUpdate = true;
  groups.update(null, null);
  assert.equal(old.visible, true);
  assert.equal(old.geometry.indirect.array[1], 1);
  assert.equal(old.instanceMatrix.array[12], 9);
  ready = true;
  groups.update(null, null);
  assert.ok(group.mesh !== old && old.parent === null);
  assert.equal(group.mesh.visible, true);
  assert.equal(group.mesh.geometry.indirect.array[1], 1);
  assert.equal(group.mesh.geometry.indirect.array[6], 1);
  assert.ok(big.layers.isEnabled(GROUPED_LAYER));
});

test('removed members release mesh references immediately and compaction shrinks oversized buffers', () => {
  const root = new THREE.Group();
  const groups = new SettlementDrawGroups({ root, renderer });
  const source = new THREE.MeshStandardNodeMaterial();
  const small = member(root, source, { capacity: 8, count: 1, x: 0 });
  const big = member(root, source, { capacity: 512, count: 2, x: 10 });
  const extra = member(root, source, { capacity: 8, count: 1, x: 20 });
  groups.add(small);
  groups.add(big);
  groups.add(extra);
  groups.update(null, null);

  const [group] = groups.groups.values();
  const peakCapacity = group.mesh.instanceMatrix.count;
  assert.ok(peakCapacity >= 512, 'group grew for the large member');

  // Removing a small member that does not trigger compaction still drops its mesh reference immediately.
  root.remove(extra);
  groups.update(null, null);
  const deadSlot = group.members.find(slot => !slot.alive);
  assert.ok(deadSlot, 'dead slot remains until compaction');
  assert.equal(deadSlot.mesh, null, 'dead slot drops its strong mesh reference immediately');

  // Removing the 512-instance member triggers instance-waste compaction and shrinks the buffer.
  root.remove(big);
  groups.update(null, null);
  assert.ok(group.mesh.instanceMatrix.count < peakCapacity, 'instance buffer shrank after compaction');
  assert.equal(group.mesh.instanceMatrix.count, 64, 'shrank to minimum capacity for remaining 8-instance member');
  assert.equal(group.members.length, 1);
  assert.equal(group.mesh.geometry.indirect.array[1], 1);
});

const box = new THREE.BoxGeometry(1, 1, 1);
const bytesOf = geometry => [geometry.index, ...Object.values(geometry.attributes)]
  .reduce((sum, attribute) => sum + (attribute?.array.byteLength ?? 0), 0);
/** The vertices and indices a group's mesh draws for its `index`th member, from its indirect row. */
function drawn({ read }, { mesh }, index) {
  const [count, , first, base] = mesh.geometry.indirect.array.subarray(index * 5);
  return { indices: [...read(mesh.geometry.index).subarray(first, first + count)],
    positions: [...read(mesh.geometry.attributes.position).subarray(base * 3, base * 3 + box.attributes.position.array.length)] };
}

test('the group keeps the only copy of its members geometry, on the card, through every rebuild', () => {
  const card = fakeVertexGpu(), root = new THREE.Group(), groups = new SettlementDrawGroups({ root, renderer: card.renderer });
  const source = new THREE.MeshStandardNodeMaterial(), members = [];
  for (let index = 0; index < 12; index += 1) {
    const mesh = member(root, source, { capacity: 8, count: 1, x: 0 });
    mesh.geometry.attributes.position.array.forEach((value, at, array) => { array[at] = value + index; });
    // Every other one has drawn itself first, as in the game, so its buffers are on the card.
    if (index % 2) for (const name of ['position', 'normal', 'uv']) card.renderer._attributes.update(mesh.geometry.attributes[name]);
    members.push(mesh);
    groups.add(mesh);
    groups.update(null, null);
  }
  const [group] = groups.groups.values();
  for (const [index, mesh] of members.entries()) {
    const { indices, positions } = drawn(card, group, index);
    assert.deepEqual(indices, [...box.index.array]);
    assert.deepEqual(positions, [...box.attributes.position.array].map(value => Math.fround(value + index)), `member ${index}`);
    assert.equal(mesh.geometry.attributes.position.array.length, 0);
    assert.equal(mesh.geometry.attributes.position.count, box.attributes.position.count, 'still counted');
    assert.ok(mesh.geometry.boundingSphere.radius > 0, 'still bounded');
    assert.equal(card.renderer._attributes.has(mesh.geometry.attributes.position), false);
  }
  const { position, normal, uv } = group.mesh.geometry.attributes;
  for (const attribute of [position, normal, uv, group.mesh.geometry.index]) assert.equal(attribute.array.length, 0);
  assert.ok(card.residentBytes() <= 12 * bytesOf(box) * 1.5, 'one copy and its spare room');
  assert.equal(card.renderer.info.memory.total, card.residentBytes(), 'three counts what the card holds');
  groups.dispose();
  assert.equal(card.residentBytes(), 0);
});

test('a claimed member that must grow gets its geometry back from the group', () => {
  const card = fakeVertexGpu(), root = new THREE.Group(), groups = new SettlementDrawGroups({ root, renderer: card.renderer });
  const source = new THREE.MeshStandardNodeMaterial();
  for (let index = 0; index < 2; index += 1) groups.add(member(root, source, { capacity: 8, count: 1, x: index }));
  groups.update(null, null);
  groups.update(null, null);
  const [, old] = root.children.filter(child => child.isInstancedMesh), grown = member(root, source, { capacity: 64, count: 20, x: 1 });
  // As `instanceGeometryArrays` makes it: attributes over the old one's arrays, which are gone.
  for (const name of ['position', 'normal', 'uv']) {
    grown.geometry.setAttribute(name, new THREE.BufferAttribute(old.geometry.attributes[name].array, box.attributes[name].itemSize));
  }
  grown.geometry.setIndex(new THREE.BufferAttribute(old.geometry.index.array, 1));
  groups.returnGeometry(old, grown);
  assert.equal(grown.geometry.index.count, box.index.count);
  assert.deepEqual([...card.read(grown.geometry.attributes.position)], [...box.attributes.position.array], 'it can draw itself');
  root.remove(old);
  groups.add(grown);
  groups.update(null, null);
  const [group] = groups.groups.values();
  assert.deepEqual(drawn(card, group, group.members.findIndex(({ mesh }) => mesh === grown)).positions, [...box.attributes.position.array]);
});

test('geometry dropped before it was ever drawn leaves nothing on the card', () => {
  const card = fakeVertexGpu(), root = new THREE.Group();
  const preparation = { settings: { enabled: true }, requestMaterial() {}, isMaterialReady: () => false, cancel() {} };
  const groups = new SettlementDrawGroups({ root, renderer: card.renderer, getPreparation: () => preparation });
  groups.add(member(root, new THREE.MeshStandardNodeMaterial(), { capacity: 8, count: 1, x: 0 }));
  groups.update(null, null);
  assert.ok(card.residentBytes() > 0, 'the first build is waiting for its shaders');
  groups.dispose();
  assert.equal(card.residentBytes(), 0);
});
