import test from 'node:test';
import assert from 'node:assert/strict';
import { cachedLodPlan } from '../src/editor/stylized/lod/CachedLodPlan.js';

test('same projection and key keep the existing fade sampling cadence', () => {
  const view = {}, camera = { fov: 60, zoom: 1 };
  let calls = 0;
  const create = () => ({ id: ++calls });
  const first = cachedLodPlan(view, 'a', 100, 50, create, camera);
  camera.position = { x: 10, y: 1, z: 0 };
  assert.equal(cachedLodPlan(view, 'a', 149, 50, create, camera), first);
  assert.notEqual(cachedLodPlan(view, 'a', 150, 50, create, camera), first);
  assert.equal(calls, 2);
});

test('orthographic extent and camera replacement invalidate immediately', () => {
  const view = {}, camera = { isOrthographicCamera: true, top: 100, bottom: -100, zoom: 1 };
  const create = () => ({});
  const first = cachedLodPlan(view, 'a', 100, 50, create, camera);
  camera.top = 50;
  const second = cachedLodPlan(view, 'a', 101, 50, create, camera);
  assert.notEqual(second, first);
  const third = cachedLodPlan(view, 'a', 102, 50, create, { ...camera });
  assert.notEqual(third, second);
});

test('clock rewind and key changes do not return a future cached plan', () => {
  const view = {}, create = () => ({});
  const first = cachedLodPlan(view, 'a', 100, 50, create);
  const second = cachedLodPlan(view, 'a', 10, 50, create);
  assert.notEqual(second, first);
  assert.equal(cachedLodPlan(view, 'a', 11, 50, create), second);
  assert.notEqual(cachedLodPlan(view, 'b', 12, 50, create), second);
});
