import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from 'three/webgpu';
import { SettlementSite } from '../src/editor/world/settlements/view/SettlementSite.js';

const foundation = () => ({ positions: new Float32Array(9), uvs: new Float32Array(6), colors: new Float32Array(9),
  footHeights: new Float32Array(3), indices: new Uint32Array([0, 1, 2]), normals: new Float32Array(9), boundingSphere: null });

test('a town shows its ground while its rooms are still being prepared', () => {
  const site = Object.assign(Object.create(SettlementSite.prototype), { id: 1, paving: new Group(), surfaces: {}, pavingArrays: null,
    job: {}, getDrawPreparation: () => null, releaseSurfaces() {}, disposed: false });
  try {
    assert.equal(site.installPaving(), false, 'nothing to show before the ground is prepared');
    Object.assign(site, { pavingArrays: [], foundationArrays: foundation() });
    assert.equal(site.installPaving(), false, 'the rooms are still to come');
    assert.equal(site.groundReady, true);
    assert.deepEqual(site.paving.children.map(mesh => mesh.name), ['settlement-foundations-1']);
    assert.ok(!site.pavingReady);
    Object.assign(site, { job: null, interiorArrays: [] });
    assert.equal(site.installPaving(), true);
    assert.equal(site.pavingReady, true);
    assert.equal(site.surfaceResidencyMeshes.length, 1, 'the ground stays with the site');
  } finally { site.job = null; site.dispose(); }
  assert.equal(site.paving.children.length, 0);
});
