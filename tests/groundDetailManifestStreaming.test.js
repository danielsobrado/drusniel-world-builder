import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { StylizedGroundDetailView } from '../src/editor/stylized/StylizedGroundDetailView.js';

test('ground-detail resumes with the same inputs and invalidates when an obstacle moves', () => {
  let tree = { x: -10, z: 10, scale: 1 };
  let version = 1;
  let reads = 0;
  let trees = [tree];
  const detail = new StylizedGroundDetailView({
    terrainView: {
      scene: new THREE.Scene(),
      worldStore: { chunkSize: 64, tileSize: 2 },
      tileMap: { get: () => 4 },
      getCanonicalHeight: () => 5,
    },
    config: {},
    layerName: 'groundDetail',
    layerConfig: { perChunk: 4, tileIds: [4], minScale: 1, maxScale: 1, radius: 0.2 },
    revisionTracker: { revision: 0, signature: () => 'unchanged' },
    treePlacementsProvider: (x, z) => {
      reads++;
      return x === 0 && z === 0 ? trees : null;
    },
    obstacleVersionProvider: () => version,
  });
  detail.pathClearance = { signature: 'clear', blocks: () => false };
  detail.prototypes = [[]];
  detail.prototypeIndexForRoll = () => 0;
  for (let slice = 0; slice < 10; slice++) {
    let checks = 0;
    assert.equal(detail.manifestForChunk(0, 0, () => ++checks > 1), null);
  }
  assert.equal(reads, 9);
  const placements = detail.manifestForChunk(0, 0);
  assert.ok(placements.length);
  assert.strictEqual(detail.manifestForChunk(0, 0), placements);
  assert.equal(reads, 9);

  version++;
  assert.strictEqual(detail.manifestForChunk(0, 0), placements);
  assert.equal(reads, 18);

  const blocked = placements[0];
  tree = { ...tree, x: blocked.x, z: blocked.z };
  trees = [tree];
  version++;
  const replacement = detail.manifestForChunk(0, 0);
  assert.ok(replacement.every(placement => placement.stableId !== blocked.stableId));
  assert.strictEqual(detail.manifestForChunk(0, 0), replacement);
  assert.equal(reads, 27);
  detail.dispose();
});
