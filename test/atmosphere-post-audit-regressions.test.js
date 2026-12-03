import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { SnowFieldPass } from '../src/editor/weather/storm/snowField/SnowFieldPass.js';
import { snowFieldUniforms } from '../src/editor/weather/storm/snowField/snowFieldState.js';
import { createMoonDiscNode } from '../src/editor/stylized/sky/starField.js';
import { SkyLookController } from '../src/editor/stylized/sky/SkyLookController.js';
import { placeCameraFacingBillboard } from '../src/editor/weather/weather_camera_billboard.js';
import { RainWeatherSystem } from '../src/editor/weather/rain_system.js';
import { CinematicDofNode } from '../src/render/postprocessing/nodes/CinematicDofNode.js';
import { vec3 } from 'three/tsl';

test('SnowFieldPass updates its shader windowCenter before drawing and disposes sampling & active flag', () => {
  const pass = new SnowFieldPass({
    config: {
      enabled: true,
      resolution: 8,
      windowMetres: 64,
      flatGain: 1,
      leeGain: 0.4,
      hollowGain: 0.3,
      steepLoss: 0.6,
      driftAlongMetres: 24,
      driftAcrossMetres: 12,
      driftContrast: 0.3,
      driftSpeed: 1,
      sunMelt: 0.5,
      groundPadMetres: 8,
      groundStepMetres: 4,
    },
    getHeight: () => 0,
    getRevision: () => '0:0',
  });

  let samplingDisposed = false;
  pass.sampling = { dispose: () => { samplingDisposed = true; } };
  pass.origin = { x: 100, z: -50 };
  pass.nextCenter = { x: 132, z: -18 };
  pass.nextKey = 'k1';

  let windowCenterAtRender = null;
  pass.quad = {
    render: () => {
      windowCenterAtRender = pass.uniforms.windowCenter.value.clone();
    },
  };
  const fakeRenderer = {
    getRenderTarget: () => null,
    setRenderTarget: () => {},
    getMRT: () => null,
    setMRT: () => {},
  };

  pass.draw(fakeRenderer);
  assert.equal(windowCenterAtRender.x, 32);
  assert.equal(windowCenterAtRender.y, 32);
  assert.equal(snowFieldUniforms.active.value, 1);

  pass.dispose();
  assert.equal(samplingDisposed, true);
  assert.equal(snowFieldUniforms.active.value, 0);
});

test('SkyLookController initializes blendKey to null so initial repeat setPreset is a no-op', () => {
  const controller = new SkyLookController({
    skyView: { config: { sky: {} }, applyLook: () => {} },
    preset: 'midday',
  });
  assert.equal(controller.blendKey, null);
  assert.equal(controller.progress, 1);
  controller.setPreset('midday');
  assert.equal(controller.progress, 1);
});

test('placeCameraFacingBillboard computes finite scale for OrthographicCamera', () => {
  const ortho = new THREE.OrthographicCamera(-20, 20, 10, -10, 0.1, 100);
  ortho.zoom = 2;
  ortho.updateMatrixWorld();
  const mesh = new THREE.Mesh();
  placeCameraFacingBillboard({
    camera: ortho,
    cameraPosition: new THREE.Vector3(0, 0, 0),
    scratchDirection: new THREE.Vector3(),
    mesh,
    distance: 5,
    widthScale: 1.5,
    heightScale: 1.25,
  });
  assert.equal(mesh.scale.x, 20 * 1.5);
  assert.equal(mesh.scale.y, 10 * 1.25);
  assert.equal(Number.isFinite(mesh.scale.x), true);
  assert.equal(Number.isFinite(mesh.scale.y), true);
});

test('RainWeatherSystem invalidates placementCenter when transitioning from hidden to visible', () => {
  const system = Object.create(RainWeatherSystem.prototype);
  system.group = { visible: false };
  system.placementCenter = new THREE.Vector3(10, 0, 10);
  system.rainSettings = { levels: { hardSplashes: { low: 1, medium: 2, high: 3 }, waterSplashes: { low: 1, medium: 2, high: 3 } } };
  system.rainMaterial = { setIntensity: () => {}, setVisibility: () => {}, setWind: () => {}, setOpacity: () => {}, setStrength: () => {}, setDropScale: () => {}, setDensity: () => {} };
  system.hardSplashMaterial = { ...system.rainMaterial };
  system.waterSplashMaterial = { ...system.rainMaterial };
  system.hardSplashMesh = { geometry: { instanceCount: 0 } };
  system.waterSplashMesh = { geometry: { instanceCount: 0 } };

  system.applySettings({ enabled: true, intensity: 0.8 });
  assert.equal(system.group.visible, true);
  assert.equal(Number.isNaN(system.placementCenter.x), true);
});

test('CinematicDofNode clamps non-positive focusDistance to positive minimum', () => {
  const dof = Object.create(CinematicDofNode.prototype);
  dof.focusDistance = { value: 10 };
  dof.maxCoCPixels = { value: 4 };
  dof.nearStartRatio = { value: 0.5 };
  dof.nearFullRatio = { value: 0.25 };
  dof.farStartMeters = { value: 30 };
  dof.farFullMeters = { value: 100 };
  dof.cameraNear = { value: 0.1 };
  dof.cameraFar = { value: 1000 };
  dof.isPerspective = { value: 1 };

  dof.updateUniforms(
    { focusDistance: 0, camera: { near: 0.1, far: 1000, isPerspectiveCamera: true } },
    { nearFullRatio: 0.25, nearStartRatio: 0.5, farStartMeters: 30, farFullMeters: 100, maxCoCPixels: 4 },
  );
  assert.ok(dof.focusDistance.value > 0);
});

test('createMoonDiscNode constructs cleanly for zenith moonDirection', () => {
  const node = createMoonDiscNode({
    direction: vec3(0, 1, 0),
    moonDirection: vec3(0, 1, 0),
  });
  assert.ok(node);
});
