import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeConstructionRecord } from '../src/editor/construction/ConstructionSchema.js';
import { createCubicBezierPathFromStroke } from '../src/editor/construction/curve/CubicBezierPath.js';
import {
  compileConstructionCompoundHlod,
  constructionCompoundCellForRecord,
} from '../src/editor/construction/compile/ConstructionCompoundHlod.js';
import { HlodClusterCodec } from '../src/cache/HlodClusterCodec.js';

function makeWallRecord(id, x0, z0, x1, z1, features = []) {
  const path = createCubicBezierPathFromStroke([
    [x0, z0],
    [(x0 * 2 + x1) / 3, (z0 * 2 + z1) / 3 + 0.02],
    [(x0 + x1 * 2) / 3, (z0 + z1 * 2) / 3 - 0.02],
    [x1, z1],
  ], { simplifyTolerance: 0.001 });
  return normalizeConstructionRecord({
    version: 1,
    id,
    revision: 1,
    seed: 101,
    kind: 'wall',
    style: { key: 'coursed-rubble', version: 1, materials: {} },
    dimensions: { height: 6.5, thickness: 1.6 },
    path,
    features: features.map(f => ({ ...f, segmentId: path.segments[0].id })),
  });
}

test('compileConstructionCompoundHlod compiles multi-wall castles and semantic workshop volumes without stone meshing', () => {
  const northWall = makeWallRecord('wall-north', 10, 10, 90, 10, [
    { id: 'gate', kind: 'door', arcFraction: 0.5, width: 3.4, height: 4.0, sill: 0, profile: 'flat' },
  ]);
  const eastWall = makeWallRecord('wall-east', 90, 10, 90, 90);
  const cell = constructionCompoundCellForRecord(northWall);
  assert.equal(cell.clusterId, 'hlod:construction:L2:0:0');

  const payload = compileConstructionCompoundHlod({
    clusterId: cell.clusterId,
    origin: cell.origin,
    records: [northWall, eastWall],
    workshopEnvelopes: [
      { shape: 'cylinder', x: 90, z: 10, radius: 4.2, height: 11, roofRise: 3.5 },
      { shape: 'rect', x: 50, z: 50, width: 14, depth: 10, height: 8, roofRise: 3.2 },
    ],
    sampleHeight: () => 12,
  });

  assert.ok(payload);
  assert.equal(payload.kind, 'construction');
  assert.ok(payload.indices.length > 0 && payload.indices.length / 3 < 500, 'low-poly compound budget');
  assert.ok(payload.geometricError > 0);
  assert.ok(payload.aabb.maxY - payload.aabb.minY >= 14);

  // Round-trips cleanly through HlodClusterCodec binary envelope
  const decoded = HlodClusterCodec.decode(HlodClusterCodec.encode(payload));
  assert.deepEqual(decoded.positions, payload.positions);
  assert.deepEqual(decoded.normals, payload.normals);
  assert.deepEqual(decoded.colors, payload.colors);
  assert.deepEqual(decoded.indices, payload.indices);
});
