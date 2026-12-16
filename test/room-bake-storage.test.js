import assert from 'node:assert/strict';
import test from 'node:test';
import { bakeDigest, encodeBake, decodeBake, propDigest } from '../src/editor/world/settlements/view/interior/RoomBakeRecord.js';
import { RoomBakeStorage } from '../src/editor/world/settlements/view/interior/RoomBakeStorage.js';

const data = { refine: true, lightOnly: true, building: { x: 7 }, lighting: { bounce: { diskBytes: 8192, cacheBytes: 2048 } } };
const generate = () => ({
  groups: [{ materialKey: 'wood', indices: Uint32Array.of(0, 1, 2), colors: Uint8ClampedArray.of(12), windowFrame: Uint16Array.of(41) }],
  channels: [{ materialKey: 'wood', fire: Float32Array.of(1, 2, 3), sky: Uint8Array.of(30, 40, 8, 201) }],
});

test('persistent room records preserve typed ownership and reject corrupt, stale and truncated results', async () => {
  const prop = x => propDigest({ props: new Map([['cup', { positions: Float32Array.of(x) }]]) });
  const key = await bakeDigest(data, await prop(1));
  const other = await bakeDigest(data, await prop(2));
  assert.notEqual(key, other);
  const bytes = await encodeBake(key, generate());
  const restored = await decodeBake(key, bytes);
  assert.deepEqual(restored, generate());
  await assert.rejects(decodeBake(other, bytes));
  await assert.rejects(decodeBake(key, bytes.subarray(0, -1)));
  bytes[bytes.length - 1] ^= 1;
  await assert.rejects(decodeBake(key, bytes));
});

test('a new worker restores the bake and a changed building generates fresh lighting', async () => {
  const records = new Map();
  const saved = Promise.withResolvers();
  const create = () => ({
    get: key => records.get(key),
    put(key, bytes) { records.set(key, { bytes }); saved.resolve(); },
  });
  const first = await new RoomBakeStorage(create).bake(data, generate);
  structuredClone(first, { transfer: [first.channels[0].fire.buffer] });
  await saved.promise;
  const next = new RoomBakeStorage(create);
  const disk = await next.bake(data, () => assert.fail('Unexpected retrace'));
  assert.ok(disk.diskHit);
  assert.deepEqual(disk.channels, generate().channels);
  const memory = await next.bake(data, () => assert.fail('Unexpected retrace'));
  assert.ok(memory.cacheHit && !memory.diskHit);
  assert.deepEqual(await next.bake({ ...data, building: { x: 9 } }, generate), generate());
});

test('blocked storage and disabled persistence preserve the worker result', async () => {
  const storage = new RoomBakeStorage(() => { throw new Error('Blocked'); });
  storage.warn = () => {};
  assert.deepEqual(await storage.bake(data, generate), generate());
  assert.deepEqual(await storage.bake({ ...data, lighting: { bounce: { cacheBytes: 0 } } }, generate), generate());
});
