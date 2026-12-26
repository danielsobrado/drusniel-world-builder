import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { AlpineRockView } from '../src/editor/stylized/alpine/AlpineRockView.js';
import { GlacierSeracView } from '../src/editor/stylized/ice/GlacierSeracView.js';
import { IcebergView } from '../src/editor/stylized/ice/IcebergView.js';

for (const View of [AlpineRockView, GlacierSeracView, IcebergView]) {
  test(`${View.name} sculpts one shape a turn and publishes only when all stand`, () => {
    const registered = [], drawPreparation = { register: (mesh) => registered.push(mesh) };
    const view = Object.assign(Object.create(View.prototype), {
      meshes: [], snowCapMeshes: [], farGeometries: new Map(), root: new THREE.Group(),
      sunDirection: new THREE.Vector3(0, 1, 0), seaLevel: 0,
      lodBatches: { count: 3, kind: (batch) => batch % 2, isFarBatch: (batch) => batch === 2 },
      residency: { values: () => [{ kind: 0 }] },
      getDrawPreparation: () => drawPreparation, terrainView: { drawPreparation },
    });
    const busy = () => true;
    assert.equal(view.write(null, busy), false, 'nothing is published from half a set');
    assert.equal(view.meshes.length, 1);
    assert.equal(view.ensureMeshes(busy), false);
    assert.equal(view.ensureMeshes(busy), true);
    assert.equal(view.meshes.length, 3);
    assert.equal(view.ensureMeshes(busy), true, 'and nothing is built twice');
    assert.equal(registered.length, 3);
    assert.equal(new Set(view.meshes.map((mesh) => mesh.material)).size, 1);
  });
}
