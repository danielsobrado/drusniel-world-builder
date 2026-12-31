import assert from 'node:assert/strict';
import test from 'node:test';
import { houseParts } from '../src/labs/houseParts.js';
import { LabMeshCodec } from '../src/labs/LabMeshCodec.js';
import { createLabMesh } from '../src/labs/labMesh.js';
import { labCacheKey } from '../src/labs/labCacheKey.js';

const panes = { windows: [{ x: 2, z: 1, nx: 0, nz: 1, width: 2, sill: 1, head: 3 }], kind: 'smithy', seed: 1, version: 1 };
function glass() {
  const repeat = values => new Float32Array(Array(32).fill(values).flat());
  return {
    slot: 'recess', positions: repeat([1, 1, 1, 3, 1, 1, 3, 3, 1]),
    normals: repeat([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    uvs: null, colors: null, indices: Uint16Array.from({ length: 96 }, (_, i) => i),
    occlusion: new Uint8Array(96).fill(255),
  };
}

test('window frames round trip with independently transferable buffers, including unaligned Node buffers', () => {
  const raw = { parts: [glass()] };
  assert.equal(houseParts(raw)[0].attributes.paneFrame, undefined);
  const original = [createLabMesh('near', houseParts(raw, panes))];
  const bytes = LabMeshCodec.encode(original);
  const padded = Buffer.alloc(bytes.length + 1);
  padded.set(bytes, 1);
  for (const source of [bytes, padded.subarray(1)]) {
    const meshes = LabMeshCodec.decode(source);
    assert.deepEqual(meshes, original);
    const [{ attributes }] = meshes[0].parts;
    assert.equal(attributes.paneFrame.array[2], 3);
    structuredClone(attributes.paneFrame.array, { transfer: [attributes.paneFrame.array.buffer] });
    assert.equal(attributes.position.array.length, 288);
    assert.deepEqual(LabMeshCodec.decode(source), original);
  }
});

test('mesh keys distinguish window layouts and theme while equivalent copies reuse the same key', async () => {
  const key = async options => (await labCacheKey({ id: 'houses', generatorVersion: 'test' }, { seed: 1 },
    { levels: ['near', 'far'], options })).id;
  const original = await key({ panes });
  assert.equal(original, await key(structuredClone({ panes })));
  assert.notEqual(original, await key({}));
  assert.notEqual(original, await key({ panes: { ...panes, kind: 'bakery' } }));
  assert.notEqual(original, await key({ panes: { ...panes, windows: [{ ...panes.windows[0], width: 1 }] } }));
});

test('constant and repeated arrays preserve raw bits and invalid row references are rejected', () => {
  const values = new Float32Array(128);
  new Uint32Array(values.buffer).fill(0x80000000);
  const mesh = [{ parts: [{ slot: 'wood', index: null, attributes: { mask: { array: values, itemSize: 1, normalized: false } } }] }];
  const bytes = LabMeshCodec.encode(mesh);
  assert.deepEqual(LabMeshCodec.decode(bytes), mesh);
  const length = new DataView(bytes.buffer).getUint32(4, true);
  const references = Math.ceil((8 + length) / 8) * 8 + 8;
  bytes[references] = 1;
  assert.throws(() => LabMeshCodec.decode(bytes), { code: 'cache_corruption' });
  assert.throws(() => LabMeshCodec.decode(bytes.subarray(0, references)), { code: 'cache_corruption' });
});

test('large repeat distances, multiword values and typed subarrays survive packing', () => {
  for (const count of [512, 65538]) {
    const values = new Float32Array(count * 3 * 3 + 2);
    const array = values.subarray(1, values.length - 1);
    for (let i = 0; i < array.length; i++) array[i] = i % (3 * count);
    const meshes = [{ parts: [{ slot: 'stone', index: null, attributes: { position: { array, itemSize: 3, normalized: false } } }] }];
    const encoded = LabMeshCodec.encode(meshes);
    assert.ok(encoded.length < array.byteLength);
    assert.deepEqual(LabMeshCodec.decode(encoded), meshes);
  }
});
