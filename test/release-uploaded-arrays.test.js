import assert from 'node:assert/strict';
import test from 'node:test';
import { BufferAttribute } from 'three/webgpu';
import { attributeBytes, releaseUploadedArrays } from '../src/render/preparation/releaseUploadedArrays.js';

const rendererWith = (...uploaded) => ({ backend: { isWebGPUBackend: true, has: a => uploaded.includes(a), get: () => ({ buffer: {} }) } });

test('only what the graphics card holds is released, and it keeps its type, count and size', () => {
  const held = new BufferAttribute(new Uint16Array(8), 4, true), waiting = new BufferAttribute(new Float32Array(6), 3);
  assert.equal(releaseUploadedArrays(rendererWith(held), [held, waiting]), 16);
  assert.equal(held.array.length, 0);
  assert.ok(held.array instanceof Uint16Array);
  assert.equal(held.count, 2);
  assert.equal(attributeBytes(held), 16);
  assert.equal(waiting.array.length, 6);
});

test('without the WebGPU backend every copy stays', () => {
  const attribute = new BufferAttribute(new Float32Array(3), 3);
  assert.equal(releaseUploadedArrays(null, [attribute]), 0);
  assert.equal(releaseUploadedArrays({ backend: {} }, [attribute]), 0);
  assert.equal(attribute.array.length, 3);
});
