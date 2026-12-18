import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { storage, struct, uniform } from 'three/tsl';
import { impostorCompactionPlan, impostorCullDispatch } from '../src/editor/stylized/impostor/ImpostorCompactionPlan.js';
import { createImpostorCullNodes } from '../src/editor/stylized/impostor/ImpostorCullNodes.js';

const limits = { maxComputeInvocationsPerWorkgroup: 256, maxComputeWorkgroupSizeX: 256,
  maxComputeWorkgroupStorageSize: 16384, maxComputeWorkgroupsPerDimension: 65535 };

// Model the same ping-pong inclusive scan and one reservation per nonempty group.
function simulate(flags, width, reverseGroups = false) {
  const groups = Math.ceil(flags.length / width);
  const output = new Uint32Array(flags.length);
  let count = 0, reservations = 0;
  for (let g = 0; g < groups; g++) {
    const group = reverseGroups ? groups - 1 - g : g;
    const first = group * width;
    const visible = Uint32Array.from({ length: width }, (_, lane) => Number(Boolean(flags[first + lane])));
    let scan = visible;
    for (let stride = 1; stride < width; stride *= 2) {
      const previous = scan;
      scan = Uint32Array.from(previous, (value, lane) => value + (lane >= stride ? previous[lane - stride] : 0));
    }
    const total = scan[width - 1];
    if (!total) continue;
    const base = count;
    count += total;
    reservations++;
    for (let lane = 0; lane < width; lane++) if (visible[lane]) output[base + scan[lane] - 1] = first + lane;
  }
  return { ids: output.subarray(0, count), reservations };
}

test('compaction admission checks every workgroup limit and dispatches complete groups', () => {
  const plan = impostorCompactionPlan(65, limits);
  assert.deepEqual(plan, { width: 64, sharedBytes: 516, maxGroups: 2 });
  for (const [key, value] of Object.entries({ maxComputeInvocationsPerWorkgroup: 63,
    maxComputeWorkgroupSizeX: 63, maxComputeWorkgroupStorageSize: 515, maxComputeWorkgroupsPerDimension: 1 })) {
    assert.equal(impostorCompactionPlan(65, { ...limits, [key]: value }), null);
  }
  for (const width of [0, 1, 3, 257, 512]) assert.equal(impostorCompactionPlan(65, limits, width), null);
  for (const count of [0, -1, 1.5, Infinity, 2 ** 32]) assert.equal(impostorCompactionPlan(count, limits), null);
  assert.equal(impostorCompactionPlan(65, null), null);
  for (const [count, groups] of [[0, 1], [1, 1], [64, 1], [65, 2]]) {
    assert.deepEqual(impostorCullDispatch(count, plan), [groups, 1, 1]);
    assert.equal(impostorCullDispatch(count, null), Math.max(1, count));
  }
});

test('scan compaction emits exact visible IDs without duplicates regardless of group order', () => {
  for (const width of [32, 64, 128, 256]) for (const count of [0, 1, width - 1, width, width + 1, 4 * width + 7, 65536]) {
    for (const mode of [0, 1, 2, 3]) {
      const flags = Uint8Array.from({ length: count }, (_, i) => mode === 0 ? 0 : mode === 1 ? 1
        : mode === 2 ? Number(i % 97 === 0) : Number(((Math.imul(i + 1, 2654435761) >>> 0) % 17) < 8));
      const expected = Uint32Array.from(Array.from(flags.keys()).filter(i => flags[i]));
      for (const reverse of [false, true]) {
        const result = simulate(flags, width, reverse);
        assert.deepEqual(result.ids.sort(), expected);
        assert.ok(result.reservations <= Math.ceil(count / width));
        if (mode === 0) assert.equal(result.reservations, 0);
        if (mode === 1) assert.equal(result.reservations, Math.ceil(count / width));
      }
    }
  }
});

test('workgroup compaction WGSL alternates ping-pong scan buffers across strides', () => {
  const renderer = new THREE.WebGPURenderer({ canvas: {
    width: 1, height: 1, style: {}, addEventListener() {}, removeEventListener() {},
  } });
  renderer.hasFeature = () => false;
  renderer.hasCompatibility = () => true;
  renderer.backend.capabilities.getUniformBufferLimit = () => 65536;
  renderer._bindings = { getSharedBindGroup: group => group };
  const b4 = new THREE.StorageBufferAttribute(new Float32Array(256), 4);
  const b1 = new THREE.StorageBufferAttribute(new Uint32Array(64), 1);
  const db = new THREE.IndirectStorageBufferAttribute(new Uint32Array([6, 0, 0, 0, 0]), 5);
  const ds = struct({
    vertexCount: 'uint', instanceCount: { type: 'uint', atomic: true },
    firstVertex: 'uint', firstInstance: 'uint', offset: 'uint',
  }, 'VegetationDrawBuffer');
  const inputs = {
    countUniform: uniform(0, 'uint'),
    transformRead: storage(b4, 'vec4', 64).toReadOnly(),
    parameterRead: storage(b4, 'vec4', 64).toReadOnly(),
    planeRead: storage(b4, 'vec4', 6).toReadOnly(),
    originUniform: uniform(new THREE.Vector3()),
    drawStorage: storage(db, ds, 1),
    visibleWrite: storage(b1, 'uint', 64),
  };
  const plan = impostorCompactionPlan(65536, limits);
  const builder = renderer.backend.createNodeBuilder(null, renderer);
  builder.compute = createImpostorCullNodes(inputs, 65536, plan);
  builder.build();
  const wgsl = builder.computeShader;
  const readArrays = [...wgsl.matchAll(/localId\.x >= (\d+)u[\s\S]*?(\bWorkgroupArray_\d+)\[\s*\(\s*localId\.x - \1u\s*\)\s*\]/g)]
    .map(match => ({ stride: Number(match[1]), array: match[2] }));
  assert.deepEqual(readArrays.map(row => row.stride), [1, 2, 4, 8, 16, 32]);
  for (let i = 1; i < readArrays.length; i++) {
    assert.notEqual(readArrays[i].array, readArrays[i - 1].array, `stride ${readArrays[i].stride} must read ping-ponged array`);
  }
  assert.doesNotMatch(wgsl, /\/\/ return /);
});
