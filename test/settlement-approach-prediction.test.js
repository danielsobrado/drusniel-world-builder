import assert from 'node:assert/strict';
import test from 'node:test';

import { ApproachPredictor } from '../src/editor/world/settlements/approachPrediction.js';
import { SettlementSkyline } from '../src/editor/world/settlements/view/SettlementSkyline.js';
import * as THREE from 'three/webgpu';

test('ApproachPredictor returns focus when stationary and projects bounded lookahead while moving', () => {
  const predictor = new ApproachPredictor({ lookaheadSeconds: 8, maxLookaheadMetres: 140, minSpeedMps: 1.5, smoothing: 1 });
  assert.deepEqual(predictor.update({ x: 0, z: 0 }, 1000), { x: 0, z: 0 });
  // Stationary
  assert.deepEqual(predictor.update({ x: 0, z: 0 }, 2000), { x: 0, z: 0 });
  // Moving at 10 m/s along +x -> 8s * 10 = 80 m lookahead
  const ahead = predictor.update({ x: 10, z: 0 }, 3000);
  assert.ok(ahead.x > 80 && ahead.x <= 100, `expected lookahead ~90 m, got ${ahead.x}`);
  assert.equal(ahead.z, 0);
  // Moving at 30 m/s -> clamped to maxLookaheadMetres (140 m)
  const fast = predictor.update({ x: 40, z: 0 }, 4000);
  assert.ok(Math.abs((fast.x - 40) - 140) < 1e-6, `expected clamped 140 m lead, got ${fast.x - 40}`);
  // Teleport (> 120 m/s) resets velocity instead of projecting wildly
  const teleported = predictor.update({ x: 5000, z: 0 }, 4500);
  assert.deepEqual(teleported, { x: 5000, z: 0 });
});

test('SettlementSkyline material provides PBR roughnessNode and normalNode alongside colorNode', () => {
  const scene = new THREE.Scene();
  const skyline = new SettlementSkyline({ scene });
  assert.ok(skyline.material.colorNode, 'skyline material must have colorNode');
  assert.ok(skyline.material.roughnessNode, 'skyline material must have roughnessNode');
  assert.ok(skyline.material.normalNode, 'skyline material must have normalNode');
  skyline.dispose();
});
