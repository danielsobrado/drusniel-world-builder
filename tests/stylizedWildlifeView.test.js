import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import * as WEBGPU from 'three/webgpu';
import {
  DistantBirdFlockTier,
  MIN_BIRD_DRAW_COUNT,
} from '../src/editor/stylized/StylizedWildlifeView.js';
import { withSceneWarmup } from '../src/render/preparation/SceneWarmup.js';
import { buildNodeMaterial, runObjectEvents } from '../test/helpers/nodeMaterialBuild.js';

const CONFIG = Object.freeze({
  maxBirds: 10,
  flockSizeMin: 4,
  flockSizeMax: 4,
  initialDelayMin: 0,
  initialDelayMax: 0,
  intervalMin: 1,
  intervalMax: 1,
  durationMin: 14,
  durationMax: 14,
  radiusMin: 80,
  radiusMax: 80,
  altitudeMin: 30,
  altitudeMax: 30,
  size: 1,
  color: '#18212b',
});

test('distant flock allocates morph storage for its full instance capacity', () => {
  const root = new THREE.Group();
  const tier = new DistantBirdFlockTier({
    terrainView: {
      floatingOrigin: { getState: () => ({ x: 0, z: 0 }) },
      getCanonicalHeight: () => 0,
    },
    config: CONFIG,
    seed: 123,
    root,
  });
  const camera = new THREE.PerspectiveCamera();

  try {
    tier.spawn(0, camera);
    assert.doesNotThrow(() => tier.update(16, camera));
    assert.equal(tier.mesh.count, 4);
    assert.equal(tier.mesh.morphTexture.source.data.data.length, (2 + 1) * CONFIG.maxBirds);
  } finally {
    tier.dispose(root);
  }
});

const SCRATCH_MATRIX = new THREE.Matrix4();

test('distant flock always draws through its morph texture, even for one bird', () => {
  const scene = new WEBGPU.Scene();
  const tier = new DistantBirdFlockTier({
    terrainView: {
      floatingOrigin: { getState: () => ({ x: 0, z: 0 }) },
      getCanonicalHeight: () => 0,
    },
    config: { ...CONFIG, maxBirds: 1, flockSizeMin: 1, flockSizeMax: 1 },
    seed: 7,
    root: scene,
  });
  const camera = new THREE.PerspectiveCamera();
  const draw = () => runObjectEvents(buildNodeMaterial(tier.mesh), tier.mesh);

  try {
    assert.equal(tier.mesh.count, MIN_BIRD_DRAW_COUNT);
    assert.equal(tier.mesh.visible, false);
    // Warmup reveals the idle flock; its build must read the morph texture.
    withSceneWarmup(scene, () => assert.doesNotThrow(draw));
    assert.equal(tier.mesh.morphTargetInfluences, undefined);

    tier.spawn(0, camera);
    tier.update(16, camera);
    assert.equal(tier.mesh.count, MIN_BIRD_DRAW_COUNT);
    tier.mesh.getMatrixAt(1, SCRATCH_MATRIX);
    assert.equal(SCRATCH_MATRIX.determinant(), 0, 'padding instance is hidden');
    assert.doesNotThrow(draw);
  } finally {
    tier.dispose(scene);
  }
});
