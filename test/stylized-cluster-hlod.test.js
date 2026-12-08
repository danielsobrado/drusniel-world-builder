import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRockClusterHlod } from '../src/editor/stylized/hlod/RockClusterHlodBuilder.js';
import {
  buildCanopyStandCluster,
  buildOpaqueCanopyStandGeometry,
} from '../src/editor/stylized/hlod/CanopyStandHlodView.js';
import { HlodClusterCodec } from '../src/cache/HlodClusterCodec.js';

test('buildRockClusterHlod merges landmark tors in 256 m clusters, simplifies via meshoptimizer <= 600 tris, and honors Azgaar biomes', async () => {
  const formations = new Float32Array(256);
  formations[10] = 1.0; // Azgaar Tundra/Alpine standard biome 10
  formations[32] = 1.0; // Custom regional biome 32 (e.g. Stonehold Badlands)
  const rock = new Float32Array(256 * 4).fill(1);
  rock.set([0.75, 0.72, 0.68, 0.5], 32 * 4);
  const snowGround = new Float32Array(256);
  snowGround[10] = 0.85;

  const payload = await buildRockClusterHlod({
    bx: 0,
    bz: 0,
    clusterMeters: 256,
    maxTriangles: 360,
    seaLevel: -1.5,
    sampleHeight: (x, z) => 120 + Math.sin(x * 0.02) * 8 + Math.cos(z * 0.02) * 8,
    sampleTileId: (x) => (x < 128 ? 10 : 32),
    biomeLooks: {
      formations,
      rock,
      snow: { ground: snowGround },
    },
    snowBand: { snowLine: 700, snowFade: 250 },
  });

  assert.ok(payload, 'produces simplified rock outcrop cluster');
  assert.equal(payload.kind, 'geology');
  assert.equal(payload.clusterId, 'hlod:geology:L1:0:0');
  const triCount = payload.indices.length / 3;
  assert.ok(triCount > 0 && triCount <= 360, `triangle budget respected (${triCount} <= 360)`);
  assert.ok(payload.geometricError >= 1.25);

  const decoded = HlodClusterCodec.decode(HlodClusterCodec.encode(payload));
  assert.deepEqual(decoded.positions, payload.positions);
  assert.deepEqual(decoded.indices, payload.indices);

  // An ocean / zero-formation cell returns null with zero wasted allocations
  const empty = await buildRockClusterHlod({
    bx: 5,
    bz: 5,
    sampleHeight: () => -10,
    sampleTileId: () => 0,
    biomeLooks: { formations },
  });
  assert.equal(empty, null);
});

test('buildCanopyStandCluster aggregates 512 m forest stands across Azgaar biomes into opaque non-alpha-tested canopy lobes', () => {
  const snowCanopy = new Float32Array(256);
  snowCanopy[9] = 0.7; // Taiga snow collar/crown

  const payload = buildCanopyStandCluster({
    rx: 1,
    rz: -1,
    clusterCells: 4,
    cellSizeMeters: 128,
    seaLevel: -1.5,
    sampleHeight: () => 42,
    sampleTileId: (x) => (x < 768 ? 7 : 9), // Tropical rainforest (7) -> Taiga (9)
    biomeLooks: {
      canopy: { 7: '#2d5a27', 9: '#2a4736', 33: '#4a6b31' },
      vegetationRamp: {
        7: { shadow: '#183615', body: '#2d5a27', sun: '#4b863e' },
        9: { shadow: '#192b21', body: '#2a4736', sun: '#3e644e' },
      },
      snow: { canopy: snowCanopy },
    },
    snowBand: { snowLine: 700, snowFade: 250 },
  });

  assert.ok(payload, 'produces 512 m canopy stand lobe table');
  assert.equal(payload.kind, 'canopy');
  assert.equal(payload.clusterId, 'hlod:canopy:L2:1:-1');
  assert.ok(payload.lobeCount > 4);
  assert.equal(payload.lobeData.length, payload.lobeCount * payload.lobeStride);

  const decoded = HlodClusterCodec.decode(HlodClusterCodec.encode(payload));
  assert.equal(decoded.lobeCount, payload.lobeCount);
  assert.deepEqual(decoded.lobeData, payload.lobeData);

  const geometry = buildOpaqueCanopyStandGeometry(decoded);
  assert.ok(geometry.getAttribute('position').count > 0);
  assert.equal(geometry.getAttribute('position').count, geometry.getAttribute('color').count);
  assert.ok(geometry.index.count > 0);
  geometry.dispose();
});
