import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { frameGroup, objectGroup } from 'three/tsl';
import { createVfxLightingUniforms } from '../src/editor/vfx/render/VfxLightingUniforms.js';
import { GrassTuning } from '../src/editor/stylized/GrassTuning.js';
import { blownStreakUniforms } from '../src/editor/stylized/ambient/BlownStreaks.js';
import { jungleMistUniforms } from '../src/editor/stylized/ambient/JungleMist.js';
import { createCpuTreeImpostorMaterial } from '../src/editor/stylized/impostor/TreeImpostorMaterial.js';
import { TreeImpostorCamera } from '../src/editor/stylized/impostor/TreeImpostorCamera.js';
import { createSnowfallField } from '../src/editor/weather/snowfall/SnowfallField.js';
import { StylizedTreeView } from '../src/editor/stylized/StylizedTreeView.js';
import { registerTreeWindTime, treeWindTimeFor } from '../src/editor/stylized/forest/TreeWindTime.js';

test('world weather and live grass settings share the frame uniform group', () => {
  for (const node of [
    ...Object.values(blownStreakUniforms),
    ...Object.values(jungleMistUniforms),
    ...Object.values(new GrassTuning({}).uniforms),
  ]) assert.equal(node.groupNode, frameGroup);
});

test('the clock shared by tree meshes and proxies keeps the TreeWindTime exclusion', () => {
  const config = { trees: { leafTop: '#ffffff', weathering: { enabled: false } } };
  const view = new StylizedTreeView({ terrainView: { scene: new THREE.Scene() }, config });
  try {
    registerTreeWindTime(config, view.time);
    assert.equal(treeWindTimeFor(config), view.time);
    assert.equal(view.time.groupNode, objectGroup);
    view.time.value = 2;
    assert.equal(treeWindTimeFor(config).value, 2);
  } finally { view.dispose(); }
});

test('impostor camera state and reflection clocks remain per render', () => {
  const albedo = new THREE.DataTexture(new Uint8Array([100, 80, 60, 255]), 1, 1);
  const normal = new THREE.DataTexture(new Uint8Array([128, 128, 255, 128]), 1, 1);
  const { material, uniforms } = createCpuTreeImpostorMaterial({
    width: 4, height: 20, centerY: 10, columns: 1, rows: 1, tileSize: 16,
    lowElevationDegrees: 12, highElevationDegrees: 58, albedo, normal,
  });
  try {
    for (const key of ['cameraRight', 'cameraUp', 'sphericalBlend', 'time']) {
      assert.equal(uniforms[key].groupNode, objectGroup, key);
    }
    assert.equal(uniforms.windStrength.groupNode, frameGroup);
    const camera = new THREE.PerspectiveCamera();
    const cameraView = new TreeImpostorCamera();
    cameraView.prepare(camera, 1000).applyUniforms(uniforms);
    const right = uniforms.cameraRight.value.clone();
    camera.rotation.y = Math.PI / 2;
    cameraView.prepare(camera, 2000).applyUniforms(uniforms);
    assert.ok(uniforms.cameraRight.value.distanceTo(right) > 1);
    assert.equal(uniforms.time.value, 2);
  } finally { material.dispose(); albedo.dispose(); normal.dispose(); }
});

test('snowfall keeps camera position per render while its clock joins the frame group', () => {
  const field = createSnowfallField();
  try {
    assert.equal(field.uniforms.center.groupNode, objectGroup);
    assert.equal(field.uniforms.time.groupNode, frameGroup);
    field.setCenter(new THREE.Vector3(10, 20, 30));
    assert.deepEqual(field.uniforms.center.value.toArray(), [10, 20, 30]);
  } finally { field.dispose(); }
});

test('tree impostor CPU and GPU culling share the exact same camera frustum', () => {
  const camera = new THREE.PerspectiveCamera(60, 1.5, 0.1, 1000);
  const view = new TreeImpostorCamera();
  for (const x of [0, 100]) {
    camera.position.x = x;
    view.prepare(camera);
    const packed = view.gpuPlaneValues;
    const frustum = view.cpuFrustum;
    for (let index = 0; index < 6; index++) {
      const { normal, constant } = frustum.planes[index];
      assert.deepEqual([...packed.subarray(index * 4, index * 4 + 4)],
        [normal.x, normal.y, normal.z, constant].map(Math.fround));
    }
    assert.equal(view.gpuPlaneValues, packed);
  }
});

test('spell lighting and animation share frame groups without moving camera state', () => {
  const lighting = createVfxLightingUniforms();
  for (const key of ['sunDirection', 'sunColor', 'ambientSky', 'ambientGround', 'emissionScale', 'time', 'lightPositions', 'lightColors']) {
    assert.equal(lighting[key].groupNode, frameGroup, key);
  }
  for (const key of ['cameraPosition', 'cameraRight', 'cameraUp']) {
    assert.equal(lighting[key].groupNode, objectGroup, key);
  }
  assert.equal(lighting.lightPositions.array, lighting.lightPositionValues);
  assert.equal(lighting.lightColors.array, lighting.lightColorValues);
});
