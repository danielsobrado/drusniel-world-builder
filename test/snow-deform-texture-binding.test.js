import assert from 'node:assert/strict';
import test from 'node:test';
import { ivec2, textureLoad } from 'three/tsl';
import {
  GpuSnowDeformSim, gpuSnowDeformTexture, gpuSnowDeformTextureNode, gpuSnowDeformUniforms,
} from '../src/editor/stylized/deformation/GpuSnowDeformSim.js';

test('existing sampler-free texture loads follow the stable binding across texture swaps', () => {
  const alternate = gpuSnowDeformTexture.clone();
  const load = textureLoad(gpuSnowDeformTextureNode, ivec2(0, 0));
  try {
    assert.equal(load.sampler, false);
    assert.equal(gpuSnowDeformTextureNode.mergeable, false);
    assert.equal(load.value, gpuSnowDeformTexture);
    gpuSnowDeformTextureNode.value = alternate;
    assert.equal(load.value, alternate);
  } finally {
    gpuSnowDeformTextureNode.value = gpuSnowDeformTexture;
    alternate.dispose();
  }
});

test('opt-in simulation alternates published fields and retains control and WebGL fallback', () => {
  const player = { x: 0, z: 0 };
  for (const pingPong of [false, true]) {
    const calls = [];
    const renderer = { backend: { isWebGPUBackend: true }, compute: node => calls.push(node) };
    const sim = new GpuSnowDeformSim({ renderer, pingPong });
    try {
      assert.equal(gpuSnowDeformUniforms.active.value, 0);
      sim.brush({ ...player, seed: 1 });
      sim.update(0.01, player, player);
      assert.equal(calls.length, pingPong ? 1 : 2);
      assert.equal(gpuSnowDeformTextureNode.value === gpuSnowDeformTexture, !pingPong);
      assert.equal(gpuSnowDeformUniforms.active.value, 1);
      sim.update(0.01, player, player);
      assert.equal(calls.length, pingPong ? 1 : 2);
      sim.brush({ ...player, seed: 2 });
      sim.update(0.01, player, player);
      assert.equal(calls.length, pingPong ? 2 : 4);
      assert.equal(gpuSnowDeformTextureNode.value, gpuSnowDeformTexture);
    } finally {
      sim.dispose();
    }
  }
  const fallback = new GpuSnowDeformSim({ renderer: { backend: { isWebGPUBackend: false } }, pingPong: true });
  fallback.brush({ ...player, seed: 1 });
  fallback.update(0.01, player, player);
  assert.equal(fallback.queue.length, 0);
  assert.equal(gpuSnowDeformUniforms.active.value, 0);
  fallback.dispose();
});

test('failed submission hides the field and retains the queued brush for retry', () => {
  const renderer = { backend: { isWebGPUBackend: true }, compute: () => { throw new Error('failed'); } };
  const sim = new GpuSnowDeformSim({ renderer, pingPong: true });
  const player = { x: 0, z: 0 };
  try {
    sim.brush({ ...player, seed: 1 });
    assert.throws(() => sim.update(0.01, player, player), /failed/);
    assert.equal(gpuSnowDeformUniforms.active.value, 0);
    assert.equal(sim.queue.length, 1);
    assert.equal(sim.center, null);
    renderer.compute = () => {};
    sim.update(0.01, player, player);
    assert.equal(sim.queue.length, 0);
    assert.equal(gpuSnowDeformUniforms.active.value, 1);
  } finally {
    sim.dispose();
  }
});

test('tiled relaxation selects the correct direction while brush-only steps stay direct', () => {
  const calls = [];
  const renderer = {
    backend: { isWebGPUBackend: true, device: { limits: {
      maxComputeInvocationsPerWorkgroup: 256, maxComputeWorkgroupSizeX: 256,
      maxComputeWorkgroupStorageSize: 16384, maxComputeWorkgroupsPerDimension: 65535,
    } } },
    compute: node => calls.push(node),
  };
  const sim = new GpuSnowDeformSim({ renderer, pingPong: true, tiledStencil: true });
  const player = { x: 0, z: 0 };
  try {
    assert.ok(sim.tilePlan);
    sim.brush({ ...player, seed: 1 });
    sim.update(0.01, player, player);
    assert.deepEqual(calls, [sim.stepCompute]);
    for (let i = 0; i < 3; i++) sim.update(0.15, player, player);
    assert.deepEqual(calls, [sim.stepCompute, sim.tiledReverseCompute]);
    assert.equal(gpuSnowDeformTextureNode.value, gpuSnowDeformTexture);
    for (let i = 0; i < 3; i++) sim.update(0.15, player, player);
    assert.deepEqual(calls, [sim.stepCompute, sim.tiledReverseCompute, sim.tiledStepCompute]);
  } finally {
    sim.dispose();
  }
});

test('missing device limits disable the tiled candidate without disabling snow', () => {
  const renderer = { backend: { isWebGPUBackend: true }, compute() {} };
  const sim = new GpuSnowDeformSim({ renderer, tiledStencil: true });
  try {
    assert.equal(sim.tilePlan, null);
    assert.equal(sim.tiledStepCompute, null);
    assert.ok(sim.stepCompute);
    assert.ok(sim.copyCompute);
  } finally {
    sim.dispose();
  }
});

test('binned brush selection is opt-in and resets to direct fallback for oversized brushes', () => {
  const renderer = { backend: { isWebGPUBackend: true, device: { limits: {
    maxUniformBufferBindingSize: 65536,
  } } }, compute() {} };
  const sim = new GpuSnowDeformSim({ renderer, binnedBrushes: true });
  const player = { x: 0, z: 0 };
  try {
    assert.ok(sim.brushBins);
    sim.brush({ ...player, seed: 1 });
    sim.update(0.01, player, player);
    assert.equal(sim.brushBins.enabled.value, 1);
    sim.brush({ ...player, radius: 20, seed: 2 });
    sim.update(0.01, player, player);
    assert.equal(sim.brushBins.enabled.value, 0);
  } finally {
    sim.dispose();
  }
});

test('sparse stationary brushes use matching dirty step and copy; movement and failure reset to full', () => {
  const calls = [];
  const renderer = { backend: { isWebGPUBackend: true, device: { limits: {
    maxComputeInvocationsPerWorkgroup: 256, maxComputeWorkgroupSizeX: 256,
    maxUniformBufferBindingSize: 65536, maxComputeWorkgroupsPerDimension: 65535,
  } } }, compute: node => calls.push(node) };
  const sim = new GpuSnowDeformSim({ renderer, sparseBrushes: true });
  const player = { x: 1, z: 1 };
  try {
    assert.ok(sim.sparse);
    sim.brush({ ...player, seed: 1 });
    sim.update(0.01, player, player);
    assert.deepEqual(calls.splice(0), [sim.stepCompute, sim.copyCompute]);
    sim.brush({ ...player, seed: 2 });
    sim.update(0.01, player, player);
    assert.deepEqual(calls.splice(0), [sim.sparseStepCompute, sim.sparseCopyCompute]);
    assert.deepEqual(sim.sparseStepCompute.dispatchSize, [16, 1, 1]);
    assert.deepEqual(sim.sparseCopyCompute.dispatchSize, [16, 1, 1]);
    const moved = { x: 1.125, z: 1 };
    sim.update(0.01, moved, moved);
    assert.deepEqual(calls.splice(0), [sim.stepCompute, sim.copyCompute]);
    sim.brush({ ...moved, seed: 3 });
    renderer.compute = node => { if (node === sim.sparseCopyCompute) throw new Error('copy failed'); };
    assert.throws(() => sim.update(0.01, moved, moved), /copy failed/);
    assert.equal(sim.center, null);
    renderer.compute = node => calls.push(node);
    sim.update(0.01, moved, moved);
    assert.deepEqual(calls.splice(0), [sim.stepCompute, sim.copyCompute]);
    for (let i = 0; i < 3; i++) sim.update(0.15, moved, moved);
    assert.deepEqual(calls.splice(0), [sim.stepCompute, sim.copyCompute]);
  } finally {
    sim.dispose();
  }
  const pingPong = new GpuSnowDeformSim({ renderer, sparseBrushes: true, pingPong: true });
  try {
    assert.equal(pingPong.sparse, null);
    assert.equal(pingPong.brushBins, null);
  } finally {
    pingPong.dispose();
  }
});
