import test from 'node:test';
import assert from 'node:assert/strict';
import { PlaneGeometry } from 'three/webgpu';
import { MeshoptSimplifier } from 'meshoptimizer';
import { HlodHorizonCuller } from '../src/world-partition/HlodHorizonCuller.js';
import { resolveHlodOptions } from '../src/world-partition/HlodOptions.js';
import { committedDetail, clusterPublished } from '../src/editor/stylized/hlod/ProxyCoverage.js';
import { rockProxyIndices } from '../src/editor/stylized/hlod/RockProxyIndices.js';
import { HlodBudget } from '../src/editor/stylized/hlod/HlodBudget.js';

test('demand culling reuses only aligned unchanged cells and agrees with a full build', () => {
  let calls = 0, revision = 0;
  const sampleHeight = (x, z) => { calls++; return Math.sin(x) + z * 0.1; };
  const culler = new HlodHorizonCuller({ sampleHeight, radiusMeters: 1024, demandDriven: true,
    getRevision: () => revision });
  const eye = { x: 0, z: 0, y: 1 };
  culler.advance(eye);
  assert.equal(calls, 0);
  assert.equal(culler.isSphereOccluded('a', { x: 900, y: 10, z: 0 }, 2, eye), false);
  culler.advance(eye);
  assert.ok(calls > 0);
  culler.buildNow(eye);
  const full = calls;
  for (const x of [1024, 0, -1024]) {
    calls = 0;
    culler.buildNow({ x, z: 0 });
    assert.equal(calls, 32 * 65 * 5);
    const reference = new HlodHorizonCuller({ sampleHeight, radiusMeters: 1024 });
    reference.buildNow({ x, z: 0 });
    assert.deepEqual(culler.pyramid.levels, reference.pyramid.levels);
  }
  revision++;
  calls = 0;
  culler.buildNow(eye);
  assert.equal(calls, full);
});

test('missing, stale, dropped, culled and unprepared detail cannot retire a proxy', () => {
  const ready = { published: true, current: true, placements: 1, bands: ['proxy'],
    sharedDrawEvidence: { draws: 1, materialsPrepared: true } };
  assert.ok(committedDetail(ready));
  for (const patch of [{ published: false }, { current: false }, { capacityUncertain: true },
    { bands: ['culled'] }, { sharedDrawEvidence: { draws: 1, materialsPrepared: false } },
    { sharedDrawEvidence: { draws: 1, instanceBuffersSubmitted: false } }]) {
    assert.equal(committedDetail({ ...ready, ...patch }), false);
  }
  const chunks = new Map(), rows = { chunks };
  const rockView = { instanceRows: rows, scatterPublication: { chunks, rows, generation: 0,
    revision: 0, prototypes: '0:0:0:0' } };
  for (const key of ['0:0', '0:1', '1:0', '1:1']) {
    assert.equal(clusterPublished({ rockView }, false, 0, 0, 2), false);
    chunks.set(key, { manifest: [], representations: [] });
  }
  assert.ok(clusterPublished({ rockView }, false, 0, 0, 2));
  rockView.prototypeRevision = 1;
  assert.equal(clusterPublished({ rockView }, false, 0, 0, 2), false);
});

test('one rock index buffer keeps an exact fallback and a smaller valid far range', async () => {
  await MeshoptSimplifier.ready;
  const plane = new PlaneGeometry(10, 10, 12, 12);
  const indices = plane.index.array;
  const ranges = rockProxyIndices({ positions: plane.attributes.position.array, indices, geometricError: 1 }, 0.5);
  assert.deepEqual(ranges.combined.slice(0, indices.length), indices);
  assert.ok(ranges.reduced < indices.length && ranges.error >= 1);
  assert.ok(ranges.combined.every(index => index < plane.attributes.position.count));
  plane.dispose();
});

test('adaptive error stays bounded, ignores suspension and recovers', () => {
  assert.throws(() => resolveHlodOptions({ adaptive: true }));
  const budget = new HlodBudget(resolveHlodOptions({ adaptive: true, frameTargetMs: 16,
    maxErrorScale: 1.5, responseFrames: 10 }));
  for (let i = 0; i < 100; i++) budget.update(i * 35);
  assert.ok(budget.scale > 1.49 && budget.scale <= 1.5);
  const previous = budget.scale;
  assert.equal(budget.update(6000), previous);
  for (let i = 1; i <= 100; i++) budget.update(6000 + i * 16);
  assert.ok(budget.scale < 1.01);
});
