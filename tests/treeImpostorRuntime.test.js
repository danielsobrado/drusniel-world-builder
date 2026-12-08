import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { rebuildTreeLod } from '../src/editor/stylized/TreeLodAssembler.js';
import { TreeImpostorAssetLoader } from '../src/editor/stylized/impostor/TreeImpostorAssets.js';
import { TREE_IMPOSTOR_MANIFEST_VERSION } from '../src/editor/stylized/impostor/TreeImpostorManifest.js';
import { TreeImpostorBatch } from '../src/editor/stylized/impostor/TreeImpostorBatch.js';
import { StylizedTreeView } from '../src/editor/stylized/StylizedTreeView.js';
import { withAuxiliaryScene } from '../src/render/reflections/ReflectionScene.js';

test('CPU fallback and auxiliary views both receive the ambient composer',()=>{
  const atlas={...prototype(0),albedo:new THREE.Texture(),normal:new THREE.Texture()};
  const batch=new TreeImpostorBatch({renderer:{backend:{isWebGLBackend:true}},scene:new THREE.Scene(),atlas,
    capacity:1,name:'atmosphere-test',gpuCulling:true,auxiliaryViews:true,ambientEffects:{enabled:true,jungleMist:{}}});
  assert.equal(batch.batch.material.userData.jungleMistApplied,true);
  assert.equal(batch.auxiliary.material.userData.jungleMistApplied,true);
  batch.dispose();atlas.albedo.dispose();atlas.normal.dispose();
});

function createRenderer(capacity = 4) {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  // Fade, seed and colour variation share one vec3 so the pipeline stays under the
  // 8 vertex buffer limit — see createGeometry in StylizedLodRuntime.
  geometry.setAttribute(
    'instanceDither',
    new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3),
  );
  return new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), capacity);
}

function disposeRenderer(renderer) {
  renderer.geometry.dispose();
  renderer.material.dispose();
  renderer.dispose();
}

function prototype(index) {
  return {
    prototypeIndex: index,
    columns: 8,
    rows: 2,
    tileSize: 128,
    gutter: 4,
    lowElevationDegrees: 12,
    highElevationDegrees: 58,
    width: 8,
    height: 10,
    depth: 5,
    centerY: 5,
    radius: 5,
    albedo: `/assets/impostors/trees/prototype-${index}-albedo.png`,
    normal: `/assets/impostors/trees/prototype-${index}-normal.png`,
  };
}

test('tree impostor batches share the camera cull inputs within each render pass', () => {
  const scene = new THREE.Scene();
  const atlas = { ...prototype(0), albedo: new THREE.Texture(), normal: new THREE.Texture() };
  const submissions = [];
  const renderer = { backend: { isWebGPUBackend: true }, compute: nodes => submissions.push(nodes) };
  const impostorBatches = Array.from({ length: 3 }, (_, index) => {
    const batch = new TreeImpostorBatch({
      renderer, scene, atlas, capacity: 1, name: `tree-${index}`, gpuCulling: true, auxiliaryViews: true,
    });
    batch.setRecords([{ x: 0, y: 0, z: -6, scale: 1, yaw: 0, fade: 1, seed: 0, radius: 1 }]);
    return batch;
  });
  const makeCamera = (x, coordinateSystem) => {
    const camera = new THREE.PerspectiveCamera(55, 1.7, 0.1, 100);
    camera.coordinateSystem = coordinateSystem;
    camera.updateProjectionMatrix();
    camera.position.x = x;
    const update = camera.updateMatrixWorld.bind(camera);
    let count = 0;
    camera.updateMatrixWorld = () => { count++; update(); };
    return { camera, updates: () => count };
  };
  try {
    const view = { terrainView: { renderer }, impostorBatches };
    const main = makeCamera(0, THREE.WebGPUCoordinateSystem);
    const reflection = makeCamera(35, THREE.WebGPUCoordinateSystem);
    const origin = { x: 0, z: 0 };
    const update = () => StylizedTreeView.prototype.updateImpostorVisibility.call(view, main.camera, origin, 2000);
    update();
    assert.equal(main.updates(), 1);
    assert.equal(submissions.length, 1);
    assert.equal(submissions[0].length, 6);
    const projection = new THREE.Matrix4().multiplyMatrices(main.camera.projectionMatrix, main.camera.matrixWorldInverse);
    const planes = new THREE.Frustum().setFromProjectionMatrix(projection, main.camera.coordinateSystem).planes;
    const expected = new Float32Array(planes.flatMap(plane => [...plane.normal, plane.constant]));
    for (const entry of impostorBatches) assert.deepEqual(entry.batch.planeBuffer.array, expected);

    withAuxiliaryScene({ treeView: view }, reflection.camera, origin, 2000, () => {
      assert.ok(impostorBatches.every(entry => !entry.batch.mesh.visible && !entry.auxiliary.mesh.visible));
    });
    assert.equal(reflection.updates(), 1);
    assert.ok(impostorBatches.every(entry => entry.batch.mesh.visible));
    update();
    assert.equal(submissions.length, 1);
    origin.x = 128;
    update();
    assert.equal(submissions.length, 2);
  } finally {
    impostorBatches.forEach(batch => batch.dispose());
    atlas.albedo.dispose();
    atlas.normal.dispose();
  }
});

test('falls back to low-poly proxy geometry while textured impostors are unavailable', () => {
  const near = createRenderer();
  const proxy = createRenderer();
  const fallback = createRenderer();
  const cluster = createRenderer();

  try {
    rebuildTreeLod({
      plan: {
        entries: [{
          chunkX: 0,
          chunkZ: 0,
          chunkDistance: 4,
          representations: [{ band: 'impostor', fade: 1 }],
        }],
      },
      rockSource: null,
      manifestStore: {
        getOrSchedule: () => [{
          prototypeIndex: 0,
          x: 4,
          height: 2,
          z: -6,
          scale: 1,
          rotationY: 0.25,
          priority: 0.5,
        }],
        setActive() {},
      },
      prototypeCount: 1,
      prototypeWidth: 8,
      prototypeHeight: 10,
      impostorAtlases: [],
      impostorBatches: [],
      renderers: [[near]],
      proxyRenderers: [[proxy]],
      fallbackImpostorRenderers: [[fallback]],
      clusterRenderers: [[cluster]],
    });

    // Prototypes without a baked atlas reuse the low-poly tree proxy, so the
    // impostor band never goes empty.
    assert.equal(near.count, 0);
    assert.equal(proxy.count, 0);
    assert.equal(fallback.count, 1);
    assert.equal(cluster.count, 0);
  } finally {
    [near, proxy, fallback, cluster].forEach(disposeRenderer);
  }
});

test('starts every versioned atlas texture request concurrently', async () => {
  const generatedAt = '2026-07-23T15:19:44.972Z';
  const manifest = {
    version: TREE_IMPOSTOR_MANIFEST_VERSION,
    generatedAt,
    sourceSignature: 'tree-impostor-v1-12345678',
    prototypes: [prototype(0), prototype(1)],
  };
  const calls = [];
  const pending = [];
  const loader = {
    loadAsync(url) {
      calls.push(url);
      return new Promise((resolve) => pending.push(resolve));
    },
  };
  const assetLoader = new TreeImpostorAssetLoader({
    baseUrl: '/',
    loader,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => manifest,
    }),
    expectedPrototypeCount: 2,
    expectedSourceSignature: manifest.sourceSignature,
  });

  const loading = assetLoader.load('/assets/impostors/trees/manifest.json');
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(calls.length, 4);
  assert.ok(calls.every((url) => url.includes(`v=${encodeURIComponent(generatedAt)}`)));

  for (const resolve of pending) {
    resolve({ dispose() {} });
  }
  const atlases = await loading;
  assert.equal(atlases.length, 2);
});

test('StylizedTreeView.createImpostorBatch shares GPU and CPU materials across prototypes', () => {
  const scene = new THREE.Scene();
  const renderer = { backend: { isWebGPUBackend: true } };
  const makeAtlas = (prototypeIndex, width) => ({
    prototypeIndex,
    albedo: new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1),
    normal: new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1),
    columns: 16,
    rows: 4,
    tileSize: 64,
    gutter: 2,
    width,
    height: 10,
    centerY: 5,
    lowElevationDegrees: -10,
    highElevationDegrees: 60,
  });
  const view = {
    terrainView: { renderer, scene, drawPreparation: null },
    config: { ambientEffects: null, lod: { gpuCulling: { enabled: true } }, enhancements: { waterReflections: { enabled: true } }, sky: null },
    prepareImpostorBatch() {},
  };
  const atlasA = makeAtlas(0, 6);
  const atlasB = makeAtlas(1, 9);
  const batchA = StylizedTreeView.prototype.createImpostorBatch.call(view, atlasA, 16);
  const batchB = StylizedTreeView.prototype.createImpostorBatch.call(view, atlasB, 16);
  try {
    assert.equal(batchA.batch.material, batchB.batch.material);
    assert.equal(batchA.auxiliary.material, batchB.auxiliary.material);
    assert.notEqual(batchA.batch.material, batchA.auxiliary.material);
    assert.notEqual(batchA.batch.uniforms.cameraRight, batchB.batch.uniforms.cameraRight);
    assert.notEqual(batchA.auxiliary.uniforms.cameraRight, batchB.auxiliary.uniforms.cameraRight);
    assert.equal(batchA.batch.mesh.userData.treeImpostorBatch.atlasSize.x, 6);
    assert.equal(batchB.batch.mesh.userData.treeImpostorBatch.atlasSize.x, 9);
    assert.equal(batchA.batch.ownsMaterial, false);
    assert.equal(batchB.batch.ownsMaterial, false);
    // Different albedo colorSpace must not collide in the shared material cache.
    const atlasLinear = makeAtlas(2, 7);
    atlasLinear.albedo.colorSpace = THREE.SRGBColorSpace;
    const batchC = StylizedTreeView.prototype.createImpostorBatch.call(view, atlasLinear, 16);
    try {
      assert.notEqual(batchC.batch.material, batchA.batch.material);
      assert.notEqual(batchC.auxiliary.material, batchA.auxiliary.material);
    } finally {
      batchC.dispose();
      atlasLinear.albedo.dispose();
      atlasLinear.normal.dispose();
    }
  } finally {
    batchA.dispose();
    batchB.dispose();
    for (const entry of view.sharedImpostorMaterials.values()) entry.dispose();
    atlasA.albedo.dispose();
    atlasA.normal.dispose();
    atlasB.albedo.dispose();
    atlasB.normal.dispose();
  }
});
