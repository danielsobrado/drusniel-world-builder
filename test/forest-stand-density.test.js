import assert from 'node:assert/strict';
import test from 'node:test';
import { StylizedChunkRevisionTracker } from '../src/editor/stylized/StylizedChunkRevisionTracker.js';
import { TreeManifestStore } from '../src/editor/stylized/TreeManifestStore.js';
import { resolveForestCandidateBudget } from '../src/editor/stylized/forest/ForestRuntimeConfig.js';
import { auditWorld } from '../scripts/lib/placement-audit/world.mjs';

const CHUNK = 64, TILE = 2, CHUNKS_A_SIDE = 3;
/** Trees to 1,000 m² of the shipped woods, glades and edges included: closer than this they read as woods, not as scattered trees. */
const LEAST = { 6: 8, 7: 8, 8: 8, 9: 10 };

const { surface } = auditWorld();
const trees = { ...surface.trees, tileIds: new Set(surface.trees.tileIds) };

/** Level country of one biome, so that only the biome's rows and the seed decide. */
function treesIn(tileId, seed) {
  const worldStore = { chunkSize: CHUNK, tileSize: TILE, seed, generator: { seed }, sampleHeight: () => 12, subscribe: () => () => {} };
  const store = new TreeManifestStore({
    terrainView: {
      worldStore, chunkWorldSize: CHUNK * TILE, slots: [],
      tileMap: { get: () => tileId },
      getCanonicalHeight: () => 12,
    },
    config: { ...surface, trees },
    revisionTracker: new StylizedChunkRevisionTracker({ worldStore }),
    prototypeCount: 1,
  });
  let count = 0;
  for (let x = 0; x < CHUNKS_A_SIDE; x += 1) for (let z = 0; z < CHUNKS_A_SIDE; z += 1) {
    let manifest = null;
    while (!manifest) manifest = store.build(x + seed % 97, z, { manifestStore: { get: () => [] } });
    count += manifest.length;
  }
  return count / (CHUNKS_A_SIDE ** 2 * (CHUNK * TILE) ** 2 / 1000);
}

for (const [tileId, least] of Object.entries(LEAST)) {
  test(`the wood of biome ${tileId} is close on any seed`, () => {
    for (const seed of [918273, 7, 42]) {
      const density = treesIn(Number(tileId), seed);
      assert.ok(density >= least, `seed ${seed}: ${density.toFixed(1)} trees to 1,000 m²`);
    }
  });
}

test('the shipped candidate budget is the one that applies', () => {
  const { candidateBudgetPerChunk } = trees.habitat;
  assert.equal(resolveForestCandidateBudget(trees.perChunk, candidateBudgetPerChunk), candidateBudgetPerChunk);
});
