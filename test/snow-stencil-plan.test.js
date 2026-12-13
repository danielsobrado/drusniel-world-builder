import assert from 'node:assert/strict';
import test from 'node:test';
import { SNOW_UPWIND_SCALE, snowStencilEligible, snowStencilPlan } from '../src/editor/stylized/deformation/SnowStencilPlan.js';

const limits = {
  maxComputeInvocationsPerWorkgroup: 256,
  maxComputeWorkgroupSizeX: 256,
  maxComputeWorkgroupStorageSize: 16384,
  maxComputeWorkgroupsPerDimension: 65535,
};

test('512-square field uses complete groups and a two-texel halo', () => {
  const p = snowStencilPlan(512, limits);
  assert.deepEqual(p, { size: 512, width: 8, halo: 2, stride: 12, lanes: 64,
    entries: 144, sharedBytes: 2304, tilesPerAxis: 64, groups: 4096 });
  assert.equal(p.groups * p.lanes, 512 ** 2);
});

test('rejects missing capability, incomplete groups, and insufficient limits', () => {
  assert.equal(snowStencilPlan(512, null), null);
  for (const size of [0, 7, 9, 511, NaN]) assert.equal(snowStencilPlan(size, limits), null);
  for (const [key, value] of Object.entries({
    maxComputeInvocationsPerWorkgroup: 63, maxComputeWorkgroupSizeX: 63,
    maxComputeWorkgroupStorageSize: 2303, maxComputeWorkgroupsPerDimension: 4095,
  })) assert.equal(snowStencilPlan(512, { ...limits, [key]: value }), null);
});

test('only relaxation with bounded wind selects the tiled kernel', () => {
  const p = snowStencilPlan(512, limits);
  for (let i = 0; i < 360; i++) {
    const angle = i * Math.PI / 180;
    assert.equal(snowStencilEligible(p, 0.4, Math.cos(angle), Math.sin(angle)), true);
  }
  for (const dt of [0, 0.001, NaN, Infinity]) assert.equal(snowStencilEligible(p, dt, 1, 0), false);
  for (const wind of [NaN, Infinity, -2, 2]) assert.equal(snowStencilEligible(p, 0.4, wind, 0), false);
  assert.equal(snowStencilEligible(null, 0.4, 1, 0), false);
});

test('cooperative tile addresses match all direct stencil offsets at every toroidal seam', () => {
  const p = snowStencilPlan(16, limits);
  const wrap = x => ((x % p.size) + p.size) % p.size;
  const direct = (x, z) => wrap(z) * p.size + wrap(x);
  for (let g = 0; g < p.groups; g++) {
    const tx = g % p.tilesPerAxis * p.width;
    const tz = Math.floor(g / p.tilesPerAxis) * p.width;
    const shared = Array(p.entries).fill(-1);
    for (let lane = 0; lane < p.lanes; lane++) {
      for (let i = lane; i < p.entries; i += p.lanes) {
        assert.equal(shared[i], -1);
        shared[i] = direct(tx + i % p.stride - p.halo, tz + Math.floor(i / p.stride) - p.halo);
      }
    }
    assert.ok(shared.every(value => value >= 0));
    for (let lane = 0; lane < p.lanes; lane++) {
      const x = lane % p.width, z = Math.floor(lane / p.width);
      for (let dz = -p.halo; dz <= p.halo; dz++) {
        for (let dx = -p.halo; dx <= p.halo; dx++) {
          const index = (z + p.halo + dz) * p.stride + x + p.halo + dx;
          assert.equal(shared[index], direct(tx + x + dx, tz + z + dz));
        }
      }
    }
  }
  assert.equal(Math.round(SNOW_UPWIND_SCALE), p.halo);
});
