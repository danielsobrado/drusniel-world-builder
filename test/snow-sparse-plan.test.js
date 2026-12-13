import assert from 'node:assert/strict';
import test from 'node:test';
import { collectSnowDirtyBins, snowSparsePlan } from '../src/editor/stylized/deformation/SnowSparsePlan.js';

const limits = {
  maxComputeInvocationsPerWorkgroup: 256, maxComputeWorkgroupSizeX: 256,
  maxUniformBufferBindingSize: 65536, maxComputeWorkgroupsPerDimension: 65535,
};
const stationary = { synchronized: true, moved: false, relaxDt: 0 };
const plan = snowSparsePlan(512, limits);
const packed = ids => {
  const data = new Uint32Array(plan.bins * 4);
  for (const id of ids) data[id * 4 + 2] = 1;
  return data;
};

test('sparse layout respects workgroup and uniform limits', () => {
  assert.deepEqual(plan, { width: 32, axis: 16, bins: 256, lanes: 64, groupsPerBin: 16 });
  for (const [key, value] of Object.entries({ maxComputeInvocationsPerWorkgroup: 63,
    maxComputeWorkgroupSizeX: 63, maxUniformBufferBindingSize: 4095, maxComputeWorkgroupsPerDimension: 4095 })) {
    assert.equal(snowSparsePlan(512, { ...limits, [key]: value }), null);
  }
  assert.equal(snowSparsePlan(511, limits), null);
  assert.equal(snowSparsePlan(512, null), null);
});

test('dirty bin list is unique, ordered, and clears logically between updates', () => {
  const out = new Uint32Array(plan.bins);
  assert.equal(collectSnowDirtyBins(plan, packed([255, 0, 15, 240, 0]), out, stationary), 4);
  assert.deepEqual([...out.subarray(0, 4)], [0, 15, 240, 255]);
  assert.equal(collectSnowDirtyBins(plan, packed([91]), out, stationary), 1);
  assert.equal(out[0], 91);
});

test('initialization, movement, relaxation, missing bins and full coverage select control', () => {
  const out = new Uint32Array(plan.bins);
  for (const change of [{ synchronized: false }, { moved: true }, { relaxDt: 0.4 }, { relaxDt: NaN }]) {
    assert.equal(collectSnowDirtyBins(plan, packed([0]), out, { ...stationary, ...change }), 0);
  }
  for (const data of [null, packed([]), packed(Array.from({ length: plan.bins }, (_, i) => i))]) {
    assert.equal(collectSnowDirtyBins(plan, data, out, stationary), 0);
  }
});

test('sparse dispatch covers exactly dirty texels and mirrored copy preserves both buffers', () => {
  const size = plan.axis * plan.width;
  const front = new Uint32Array(size * size), back = front.slice(), oracle = front.slice();
  const out = new Uint32Array(plan.bins);
  for (const dirty of [[0, 15, 240, 255], [42], [0, 42], [255]]) {
    const count = collectSnowDirtyBins(plan, packed(dirty), out, stationary);
    const seen = new Set();
    for (let group = 0; group < count * plan.groupsPerBin; group++) {
      const bin = out[Math.floor(group / plan.groupsPerBin)];
      for (let lane = 0; lane < plan.lanes; lane++) {
        const local = group % plan.groupsPerBin * plan.lanes + lane;
        const x = bin % plan.axis * plan.width + local % plan.width;
        const z = Math.floor(bin / plan.axis) * plan.width + Math.floor(local / plan.width);
        const index = z * size + x;
        assert.ok(!seen.has(index));
        seen.add(index);
        back[index] = front[index] + 1;
      }
    }
    assert.equal(seen.size, dirty.length * plan.width ** 2);
    for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
      if (dirty.includes(Math.floor(z / plan.width) * plan.axis + Math.floor(x / plan.width))) oracle[z * size + x]++;
    }
    for (const index of seen) front[index] = back[index];
    assert.deepEqual(front, oracle);
    assert.deepEqual(back, oracle);
  }
});
