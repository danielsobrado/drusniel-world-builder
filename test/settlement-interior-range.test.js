import assert from 'node:assert/strict';
import test from 'node:test';
import { Mesh, Sphere, Vector3, BufferGeometry } from 'three/webgpu';
import { SettlementSite } from '../src/editor/world/settlements/view/SettlementSite.js';

function batch(x, z, radius) {
  const geometry = new BufferGeometry();
  geometry.boundingSphere = new Sphere(new Vector3(x, 0, z), radius);
  return new Mesh(geometry);
}

test('room batches draw only near their cell, with hysteresis', () => {
  const near = batch(0, 0, 50), far = batch(400, 0, 50);
  const site = { centre: { x: 1000, z: -1000 }, interiorMeshes: [near, far] };
  const cull = focus => SettlementSite.prototype.cullInteriors.call(site, focus, 60, 10);
  cull({ x: 1000 + 100, z: -1000 });
  assert.deepEqual([near.visible, far.visible], [true, false]);
  cull({ x: 1000 + 115, z: -1000 });
  assert.equal(near.visible, true, '65 m from the cell stays drawn inside the hysteresis band');
  cull({ x: 1000 + 125, z: -1000 });
  assert.equal(near.visible, false);
  cull({ x: 1000 + 115, z: -1000 });
  assert.equal(near.visible, false, 'coming back, it waits for the plain range');
});
