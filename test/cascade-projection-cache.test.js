import assert from 'node:assert/strict';
import test from 'node:test';
import { CascadedSunShadows } from '../src/render/shadows/CascadedSunShadows.js';

test('cascade frustum cache updates only on camera identity or projection changes', () => {
  let updates = 0;
  const controller = Object.assign(Object.create(CascadedSunShadows.prototype), {
    node: { mainFrustum: null, updateFrustums: () => updates++ },
    projection: new Float64Array(16), cameraId: null, near: null, far: null,
  });
  const camera = { uuid: 'first', near: 0.1, far: 100, projectionMatrix: { elements: new Array(16).fill(1) } };
  controller.prepare(camera);
  assert.equal(updates, 0);
  controller.node.mainFrustum = {};
  controller.prepare(camera);
  for (let i = 0; i < 100; i++) controller.prepare(camera);
  assert.equal(updates, 1);
  camera.projectionMatrix.elements[5] = 2;
  controller.prepare(camera);
  assert.equal(updates, 2);
  camera.near = 0.2;
  controller.prepare(camera);
  assert.equal(updates, 3);
  camera.far = 200;
  controller.prepare(camera);
  assert.equal(updates, 4);
  const next = { ...camera, uuid: 'next' };
  controller.prepare(next);
  assert.equal(updates, 5);
  assert.equal(controller.node.camera, next);
  controller.prepare(next);
  assert.equal(updates, 5);
});
