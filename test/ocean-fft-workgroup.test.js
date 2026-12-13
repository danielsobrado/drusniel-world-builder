import assert from 'node:assert/strict';
import test from 'node:test';
import { oceanFftWorkgroupPlan } from '../src/editor/water/fft/OceanFftWorkgroupPolicy.js';
import { synthesize2d } from '../src/editor/water/fft/OceanFourierReference.js';
import { TAU } from '../src/editor/water/fft/OceanFftConstants.js';

const limits = { maxComputeInvocationsPerWorkgroup: 256, maxComputeWorkgroupSizeX: 256,
  maxComputeWorkgroupStorageSize: 16384, maxComputeWorkgroupsPerDimension: 65535 };

test('workgroup plan checks every required limit and never admits partial groups', () => {
  const topology = { size: 128, cascades: 2 };
  assert.deepEqual(oceanFftWorkgroupPlan(topology, limits), { size: 128, sharedBytes: 2048, dispatch: [256, 1, 1] });
  for (const [key, value] of Object.entries({ maxComputeInvocationsPerWorkgroup: 127,
    maxComputeWorkgroupSizeX: 127, maxComputeWorkgroupStorageSize: 2047, maxComputeWorkgroupsPerDimension: 255 })) {
    assert.equal(oceanFftWorkgroupPlan(topology, { ...limits, [key]: value }), null);
  }
  assert.equal(oceanFftWorkgroupPlan(topology, null), null);
  assert.equal(oceanFftWorkgroupPlan({ size: 512, cascades: 2 }, limits), null);
});

function localTransform(input, size, cascades) {
  let data = input;
  const modes = size * size;
  for (const horizontal of [true, false]) {
    const target = new Float64Array(data.length);
    for (let group = 0; group < size * cascades; group++) {
      const offset = lane => horizontal ? group * size + lane
        : Math.floor(group / size) * modes + lane * size + group % size;
      let scratch = Array.from({ length: size }, (_, lane) => data.slice(2 * offset(lane), 2 * offset(lane) + 2));
      for (let sub = 2; sub <= size; sub *= 2) {
        const half = sub / 2;
        scratch = Array.from({ length: size }, (_, lane) => {
          const even = Math.floor(lane / sub) * half + lane % half;
          const [ar, ai] = scratch[even], [br, bi] = scratch[even + size / 2];
          const angle = TAU * (lane % sub) / sub, c = Math.cos(angle), s = Math.sin(angle);
          return [ar + br * c - bi * s, ai + br * s + bi * c];
        });
      }
      scratch.forEach((value, lane) => target.set(value, 2 * offset(lane)));
    }
    data = target;
  }
  return data;
}

test('complete local axis addressing matches the direct 2D DFT for independent cascades', () => {
  for (const size of [4, 8, 16, 32]) {
    const modes = size * size, cascades = 3;
    const input = Float64Array.from({ length: 2 * modes * cascades }, (_, i) => Math.sin(i * 0.271) + Math.cos(i * 0.139));
    const actual = localTransform(input, size, cascades);
    for (let cascade = 0; cascade < cascades; cascade++) {
      const start = cascade * modes * 2;
      const expected = synthesize2d(input.subarray(start, start + modes * 2), size);
      expected.forEach((value, i) => assert.ok(Math.abs(value - actual[start + i]) < 1e-8));
    }
  }
});
