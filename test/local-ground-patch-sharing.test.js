import assert from 'node:assert/strict';
import test from 'node:test';
import { LocalGroundHeight } from '../src/editor/stylized/ambient/LocalGroundHeight.js';
import { GroundPatchCache } from '../src/editor/stylized/ambient/GroundPatchCache.js';

test('matching ground owners avoid duplicate sampling but publish independently', () => {
  const cache = new GroundPatchCache();
  let calls = 0, revision = '1:2';
  const options = { patchCache: cache, getRevision: () => revision, getHeight: (x, z) => { calls++; return x * 0.1 + z * 0.3; } };
  const a = new LocalGroundHeight(options), b = new LocalGroundHeight(options);
  try {
    assert.equal(a.rebuild({ x: 10, z: 20 }, { x: 0, z: 0 }), true);
    assert.equal(calls, 4097);
    assert.equal(b.rebuild({ x: -990, z: 1020 }, { x: 1000, z: -1000 }), true);
    assert.equal(calls, 4097);
    assert.equal(a.data, b.data);
    assert.notEqual(a.texture, b.texture);
    assert.equal(a.uniforms.corner.value.x - b.uniforms.corner.value.x, 1000);
    revision = '1:3';
    b.rebuild({ x: 10, z: 20 }, { x: 0, z: 0 });
    assert.equal(calls, 8194);
    assert.notEqual(a.data, b.data);
  } finally { a.dispose(); b.dispose(); }
});

test('cache hit still respects dependency readiness and publication budget', () => {
  const cache = new GroundPatchCache();
  const a = new LocalGroundHeight({ patchCache: cache, getHeight: () => 2 });
  let ready = false, allowed = false;
  const b = new LocalGroundHeight({ patchCache: cache, getHeight: () => { throw Error('duplicate sample'); }, prepareBounds: () => ready });
  const point = { x: 0, z: 0 };
  try {
    a.rebuild(point, point);
    b.update(point, point, () => false, { canPublish: () => allowed });
    assert.equal(b.ready, false);
    ready = true;
    b.update(point, point, () => false, { canPublish: () => allowed });
    assert.equal(b.ready, false);
    allowed = true;
    b.update(point, point, () => false, { canPublish: () => allowed });
    assert.equal(b.ready, true);
    assert.equal(b.data, a.data);
  } finally { a.dispose(); b.dispose(); }
});
