import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { FOREST_SIGHTLINES, forestCardSource, forestSightlinesOccluded } from '../../src/editor/stylized/meadow/cardForestVisibility.js';
import { eligibleCardReductions } from '../../src/editor/stylized/meadow/cardVisibilityReach.js';
import { DEFAULT_VEGETATION_RESPONSE_SETTINGS } from '../../src/editor/stylized/forest/vegetationResponseSettings.js';

const camera = ({ y = 1.7, yaw = 0 } = {}) => {
  const c = new THREE.PerspectiveCamera(68, 16 / 9, 0.1, 1000);
  c.position.set(0, y, 0);
  c.rotation.set(0, yaw, 0);
  c.updateMatrixWorld(true);
  return c;
};
const field = (canopyAt, { valid = () => true, height = 0 } = {}) => (x, z) => ({ valid: valid(x, z), height, canopy: canopyAt(x, z) });

test('closed canopy on every sightline below the crowns proves the outer band occluded', () => {
  assert.equal(forestSightlinesOccluded(camera(), { sample: field(() => 0.95) }), true);
  const signals = { canopy: 0.95, outerBandOccluded: true };
  assert.deepEqual(eligibleCardReductions(signals, DEFAULT_VEGETATION_RESPONSE_SETTINGS.cards).map(([r]) => r), ['forest']);
});

test('one open sightline, an eye above the crowns or missing data give no proof', () => {
  // A clearing 30 m ahead and slightly left (camera looks down -z).
  const clearing = field((x, z) => (z < -24 && z > -40 && x < 0 && x > -12 ? 0.1 : 0.95));
  assert.equal(forestSightlinesOccluded(camera(), { sample: clearing }), false);
  assert.equal(forestSightlinesOccluded(camera({ y: FOREST_SIGHTLINES.maxEyeAboveGroundMetres + 3 }), { sample: field(() => 0.95) }), false);
  assert.equal(forestSightlinesOccluded(camera(), { sample: field(() => 0.95, { valid: (x, z) => z > -40 }) }), undefined);
  assert.equal(forestSightlinesOccluded(new THREE.OrthographicCamera(), { sample: field(() => 0.95) }), undefined);
});

test('the turn margin covers sightlines just outside the view', () => {
  // A gap behind the camera's right edge but inside the margin.
  const half = Math.atan(Math.tan((68 * Math.PI) / 360) * (16 / 9));
  const edge = half + FOREST_SIGHTLINES.marginRadians / 2;
  const gap = field((x, z) => {
    const angle = Math.atan2(x, -z);
    return Math.abs(angle - edge) < 0.05 && Math.hypot(x, z) > 20 ? 0 : 0.95;
  });
  // Camera at yaw 0 looks along -z; angle measured clockwise toward +x: right edge = +half.
  assert.equal(forestSightlinesOccluded(camera(), { sample: gap, lines: { ...FOREST_SIGHTLINES, rays: 41 } }), false);
});

test('the source reports nothing inside an interior and only a boolean outside', () => {
  const inside = forestCardSource({ terrainView: { interiorCells: { budget: { active: true } } } }, { sample: field(() => 0.95) });
  assert.deepEqual(inside(camera()), {});
  const outside = forestCardSource({ terrainView: {} }, { sample: field(() => 0.95) });
  assert.deepEqual(outside(camera()), { outerBandOccluded: true });
  const unknown = forestCardSource({ terrainView: {} }, { sample: field(() => 0.95, { valid: () => false }) });
  assert.deepEqual(unknown(camera()), {});
});
