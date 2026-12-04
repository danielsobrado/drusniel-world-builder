import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { vec3, float } from 'three/tsl';
import { buildShader } from './helpers/buildShader.js';
import { getSettlementVisualQualityConfig, registerSettlementVisualQualityConfig, resolveSettlementVisualQualityConfig } from '../src/config/SettlementVisualQualityConfig.js';
import { townBounceHueCpu, townSurfaceAmbientCpu } from '../src/editor/stylized/worldSurfaceContext/TownSurfaceAmbient.js';
import { worldSurfaceAmbientCpu } from '../src/editor/stylized/worldSurfaceContext/WorldSurfaceAmbient.js';
import { SettlementGroundBounce } from '../src/editor/world/settlements/view/SettlementGroundBounce.js';
import { buildingShadeEmission } from '../src/editor/stylized/forest/foliageLight.js';

const settings = { enabled: true, earthTint: 0.65 };
const ground = [0.06, 0.08, 0.04];
const luma = rgb => rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
const sample = (albedo, canopy = 0, validity = 1) => ({ validity, albedo, canopy, contact: 0 });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);

function withSpatialBounce(run) {
  const previous = getSettlementVisualQualityConfig();
  registerSettlementVisualQualityConfig({ ...previous, lighting: { ...previous.lighting, spatialGroundBounce: settings } });
  try { run(); }
  finally { registerSettlementVisualQualityConfig(previous); }
}

test('town hue correction preserves linear luminance and zero-energy darkness', () => {
  for (const rgb of [ground, [0.4, 0.2, 0.1], [0, 0, 0], [1, 1, 1]]) {
    for (const strength of [0, 0.65, 1]) close(luma(townBounceHueCpu(rgb, strength)), luma(rgb));
  }
  assert.deepEqual(townBounceHueCpu(ground, 0), ground);
  assert.deepEqual(townBounceHueCpu([0, 0, 0], 1), [0, 0, 0]);
  assert.ok(townBounceHueCpu(ground, 1)[0] > townBounceHueCpu(ground, 1)[1]);
});

test('spatial town bounce keeps regional reflectance and canopy response with bounded fallback', () => {
  const dark = townSurfaceAmbientCpu(sample([0.08, 0.11, 0.06]), ground, settings);
  const pale = townSurfaceAmbientCpu(sample([0.36, 0.31, 0.26]), ground, settings);
  const covered = townSurfaceAmbientCpu(sample([0.36, 0.31, 0.26], 1), ground, settings);
  assert.ok(luma(dark.groundBounce) < luma(pale.groundBounce));
  assert.ok(luma(covered.groundBounce) < luma(pale.groundBounce));
  assert.ok(covered.skyVisibility < pale.skyVisibility);
  const fallback = townSurfaceAmbientCpu(null, ground, settings);
  assert.deepEqual(townSurfaceAmbientCpu(sample([1, 0, 1], 1, 0), ground, settings), fallback);
  assert.deepEqual(townSurfaceAmbientCpu(sample([0.2, 0.3, 0.1]), ground, { ...settings, earthTint: 0 }),
    worldSurfaceAmbientCpu(sample([0.2, 0.3, 0.1]), ground));
  assert.deepEqual(townSurfaceAmbientCpu(sample([1, 1, 1]), [0, 0, 0], settings).groundBounce, [0, 0, 0]);
});

test('spatial lighting preserves scene hemisphere colour while retaining urban directional shadow policy', () => {
  withSpatialBounce(() => {
    const light = new THREE.HemisphereLight('#fff', '#696b53', 1);
    const original = light.groundColor.clone();
    const sun = new THREE.DirectionalLight();
    sun.shadow.intensity = 0.5;
    const bounce = new SettlementGroundBounce(() => light, () => sun);
    bounce.update({ distance: 0, radius: 100 });
    assert.ok(light.groundColor.equals(original));
    assert.equal(sun.shadow.intensity, getSettlementVisualQualityConfig().lighting.urbanShadowIntensity);
    bounce.update(null);
    assert.ok(light.groundColor.equals(original));
    assert.equal(sun.shadow.intensity, 0.5);
  });
});

test('spatial town ambient keeps WSC reads in vertex stage and far proxies fetch none', () => {
  withSpatialBounce(() => {
    const shader = options => {
      const geometry = new THREE.BoxGeometry();
      const material = new THREE.MeshStandardNodeMaterial();
      try {
        material.emissiveNode = buildingShadeEmission(vec3(0.3), options);
        return buildShader(new THREE.Mesh(geometry, material));
      } finally { geometry.dispose(); material.dispose(); }
    };
    const near = shader({});
    assert.match(near.vertexShader, /buildingAmbient/);
    assert.match(near.vertexShader, /textureLoad/);
    assert.doesNotMatch(near.fragmentShader, /textureLoad/);
    const far = shader({ ambient: false });
    assert.doesNotMatch(far.vertexShader, /buildingAmbient|textureLoad/);
    assert.doesNotMatch(far.fragmentShader, /textureLoad/);
    assert.match(shader({ snowCover: float(0.7) }).vertexShader, /buildingAmbient/);
  });
});

test('spatial lighting rejects invalid settings and stays disabled by default', () => {
  const config = getSettlementVisualQualityConfig();
  assert.equal(config.lighting.spatialGroundBounce.enabled, false);
  for (const invalid of [{ enabled: 'yes', earthTint: 0.65 }, { enabled: true, earthTint: 2 }]) {
    assert.throws(() => resolveSettlementVisualQualityConfig({ ...config, lighting: { ...config.lighting, spatialGroundBounce: invalid } }));
  }
});
