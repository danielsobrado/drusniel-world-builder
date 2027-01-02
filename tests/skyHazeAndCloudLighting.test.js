import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveSunHazeConfig, SUN_HAZE_DEFAULTS } from '../src/editor/stylized/sky/sunHaze.js';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { SunHazeFog } from '../src/editor/stylized/sky/sunHaze.js';
import { CLOUD_LIGHTING_DEFAULTS, resolveCloudLightingConfig } from '../src/editor/stylized/sky/cloudLighting.js';

test('sun haze resolves defaults and overrides', () => {
  assert.deepEqual({ ...resolveSunHazeConfig({}) }, { ...SUN_HAZE_DEFAULTS });
  assert.equal(resolveSunHazeConfig({ sunHaze: { tightStrength: 0.8 } }).tightStrength, 0.8);
  assert.equal(resolveSunHazeConfig({ sunHaze: { enabled: false } }).enabled, false);
});

test('sun haze rejects unsafe values', () => {
  assert.throws(() => resolveSunHazeConfig({ sunHaze: [] }), TypeError);
  assert.throws(() => resolveSunHazeConfig({ sunHaze: { enabled: 'yes' } }), TypeError);
  assert.throws(() => resolveSunHazeConfig({ sunHaze: { tightStrength: -1 } }), RangeError);
  assert.throws(() => resolveSunHazeConfig({ sunHaze: { broadFalloff: 0 } }), RangeError);
  // A full shade would turn the far side of the haze black.
  assert.throws(() => resolveSunHazeConfig({ sunHaze: { awayShade: 1 } }), RangeError);
});

test('a cloud lid hides the blue from the haze, and a clear sky gives it back', () => {
  const skyFog = new THREE.FogExp2('#91bfd9', 0.00002), scene = { fog: skyFog };
  const haze = new SunHazeFog({ scene, skyFog, sunDirection: uniform(new THREE.Vector3(0, 1, 0)), glowColor: uniform(new THREE.Color()),
    settings: resolveSunHazeConfig({}), sky: { high: uniform(new THREE.Color('#4a80b8')), fogged: uniform(0), line: 0.05, spread: 0.15 } });
  haze.sync({ overcast: 1.4 });
  assert.equal(haze.lid.value, 1);
  haze.sync({});
  assert.equal(haze.lid.value, 0);
});

test('cloud lighting resolves defaults and rejects unsafe values', () => {
  assert.deepEqual({ ...resolveCloudLightingConfig({}) }, { ...CLOUD_LIGHTING_DEFAULTS });
  assert.equal(resolveCloudLightingConfig({ cloudLighting: { sunShading: 0.3 } }).sunShading, 0.3);
  assert.throws(() => resolveCloudLightingConfig({ cloudLighting: { sunShading: 2 } }), RangeError);
  assert.throws(() => resolveCloudLightingConfig({ cloudLighting: { slopeScale: 0 } }), RangeError);
  assert.throws(() => resolveCloudLightingConfig({ cloudLighting: { horizonFade: 0 } }), RangeError);
  assert.throws(() => resolveCloudLightingConfig({ cloudLighting: { enabled: 1 } }), TypeError);
});
