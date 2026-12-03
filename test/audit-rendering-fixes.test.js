import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { ScreenSpaceShaftNode } from '../src/render/postprocessing/nodes/ScreenSpaceShaftNode.js';
import { OceanFftRuntime } from '../src/editor/water/fft/OceanFftRuntime.js';
import { RippleField } from '../src/editor/water/RippleField.js';
import { UnderwaterCausticsPostProcess } from '../src/editor/water/UnderwaterCausticsPostProcess.js';
import { TownMesh } from '../src/editor/towns/TownMesh.js';
import { TOWN_LOD_SPLIT } from '../src/editor/towns/TownLod.js';
import { ConstructionLodCache } from '../src/editor/construction/render/ConstructionLodCache.js';

test('ScreenSpaceShaftNode tracks live sunDirection mutations and guards perpendicular sun NaN', () => {
  const sourceNode = { sample: () => ({ rgb: { add: () => ({}) }, a: 1 }) };
  const depthNode = { sample: () => ({ r: 1 }) };
  const liveSun = new THREE.Vector3(0, 0.2, -1).normalize();
  const node = new ScreenSpaceShaftNode({
    sourceNode,
    depthNode,
    sunDirection: liveSun,
    settings: {
      resolutionScale: 0.5,
      samples: 8,
      intensity: 0.5,
      reach: 0.8,
      decay: 0.95,
      highSunFadeStartDegrees: 35,
      highSunFadeEndDegrees: 55,
    },
  });
  const camera = new THREE.PerspectiveCamera(60, 1.5, 0.1, 100);
  camera.position.set(0, 0, 0);
  camera.lookAt(0, 0, -10);
  camera.updateMatrixWorld();

  try {
    node.updateUniforms({ camera });
    assert.ok(node.intensity.value > 0);
    const initialU = node.sunUv.value.x;

    // Mutating the live sun vector in place must move the projected sun UV.
    liveSun.set(0.3, 0.2, -1).normalize();
    node.updateUniforms({ camera });
    assert.notEqual(node.sunUv.value.x, initialU);

    // Sun directly on the camera's view plane (forward === 0 -> clip w === 0) must stay finite.
    liveSun.set(1, 0, 0);
    node.updateUniforms({ camera });
    assert.equal(node.intensity.value, 0);
    assert.ok(Number.isFinite(node.sunUv.value.x));
    assert.ok(Number.isFinite(node.sunUv.value.y));
  } finally {
    node.dispose();
  }
});

test('OceanFftRuntime pops validation error scope when first dispatch throws synchronously', () => {
  let pushed = 0;
  let popped = 0;
  const device = {
    pushErrorScope: () => { pushed += 1; },
    popErrorScope: () => { popped += 1; return Promise.resolve(null); },
  };
  const runtime = Object.create(OceanFftRuntime.prototype);
  runtime.state = 'ready';
  runtime.device = device;
  runtime.renderer = { backend: { device } };
  runtime.configGeneration = 1;
  runtime.spectrumRevision = 1;
  runtime.field = 0;
  runtime.applied = null;
  runtime.warming = null;
  runtime.failed = null;
  runtime.counters = { skipped: 0 };
  runtime.dispatch = () => { throw new Error('sync boom'); };
  runtime.fail = (reason) => { runtime.failed = reason; runtime.state = 'failed'; };

  const ok = runtime.prepare(1.5);
  assert.equal(ok, false);
  assert.equal(pushed, 1);
  assert.equal(popped, 1);
  assert.match(runtime.failed, /sync boom/);
});

test('RippleField starts active on WebGPU so residual singleton heights decay on recreation', () => {
  const gpuField = new RippleField({ renderer: { backend: { isWebGPUBackend: true } } });
  const glField = new RippleField({ renderer: { backend: { isWebGPUBackend: false } } });
  try {
    assert.equal(gpuField.quiet, 0);
    assert.equal(glField.quiet, Infinity);
  } finally {
    gpuField.dispose();
    glField.dispose();
  }
});

test('UnderwaterCausticsPostProcess updates wrapped canonical offset on floating-origin rebase', () => {
  let origin = { x: 0, z: 0 };
  const post = new UnderwaterCausticsPostProcess({
    renderer: {},
    scene: new THREE.Scene(),
    config: { enabled: true, scale: 0.5, speed: 1, contrast: 2, intensity: 0.4, depthFadeStart: 2, depthFadeEnd: 12, maxDistance: 40, color: '#ffffff' },
    floatingOrigin: { getState: () => origin },
  });
  const camera = new THREE.PerspectiveCamera(60, 1.5, 0.1, 100);
  camera.updateMatrixWorld();

  post.updateCamera(camera);
  assert.equal(post.causticOriginOffset.value.x, 0);
  assert.equal(post.causticOriginOffset.value.y, 0);

  origin = { x: 1024, z: -512 };
  post.updateCamera(camera);
  const period = (Math.PI * 2) / 0.5;
  assert.ok(post.causticOriginOffset.value.x >= 0 && post.causticOriginOffset.value.x < period);
  assert.ok(post.causticOriginOffset.value.y >= 0 && post.causticOriginOffset.value.y < period);
  assert.ok(Math.abs(post.causticOriginOffset.value.x - (((1024 % period) + period) % period)) < 1e-5);
});

test('TownMesh.setLodFocus disables split fade mode when fadeBand <= 0', () => {
  const mesh = Object.create(TownMesh.prototype);
  mesh.lod = TOWN_LOD_SPLIT;
  mesh.nearKit = { userData: { townKit: { lodFocus: { value: new THREE.Vector4() }, lodFade: { value: new THREE.Vector4(1, 1, 1, 0.25) } } } };
  mesh.farKit = { userData: { townKit: { lodFocus: { value: new THREE.Vector4() }, lodFade: { value: new THREE.Vector4(1, 1, -1, 0.25) } } } };

  mesh.setLodFocus(10, 20, 130, 0);
  assert.equal(mesh.nearKit.userData.townKit.lodFade.value.y, 0);
  assert.equal(mesh.farKit.userData.townKit.lodFade.value.y, 0);

  mesh.setLodFocus(10, 20, 130, 12);
  assert.equal(mesh.nearKit.userData.townKit.lodFade.value.y, 1);
  assert.equal(mesh.farKit.userData.townKit.lodFade.value.y, 1);
});

test('ConstructionLodCache dispatches dispose event on evicted meshes for WebGPU RenderObject cleanup', () => {
  const cache = new ConstructionLodCache({ maxEntries: 1 });
  const material = new THREE.MeshBasicMaterial();
  const makeProduct = () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
    let meshDisposed = 0;
    mesh.addEventListener('dispose', () => { meshDisposed += 1; });
    return { product: { meshes: [mesh], stats: {}, placements: [] }, disposedCount: () => meshDisposed };
  };
  const first = makeProduct();
  const second = makeProduct();
  cache.put('a', 'c1', 'm1', first.product);
  cache.put('b', 'c1', 'm2', second.product);
  assert.equal(first.disposedCount(), 1);
  assert.equal(second.disposedCount(), 0);
  cache.clear();
  assert.equal(second.disposedCount(), 1);
  material.dispose();
});
