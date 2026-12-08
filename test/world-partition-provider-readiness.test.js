import test from 'node:test';
import assert from 'node:assert/strict';
import { objectRenderReadiness } from '../src/world-partition/providers/ObjectRenderReadiness.js';
import { ObjectCellProvider } from '../src/world-partition/providers/ObjectCellProvider.js';
import { vegetationRenderReadiness, settlementRenderReadiness } from '../src/world-partition/providers/SceneryRenderReadiness.js';

function objectFixture() {
  const object = { id: 1, definitionKey: 'house', x: 0, z: 0 };
  const material = {};
  const matrix = { version: 2, isStorageInstancedBufferAttribute: true };
  const mesh = { visible: true, count: 1, material, instanceMatrix: matrix, userData: { objectIds: [1] } };
  const record = { signature: JSON.stringify(object) };
  const renderer = { parts: [{}], meshes: [mesh], placementRecords: new Map([[1, record]]) };
  const attributes = new Map([[matrix, { version: 2 }]]);
  const prep = { settings: { enabled: true }, isMaterialReady: () => true, bypassedVariants: new Map() };
  const view = { renderers: new Map([['house', renderer]]), terrainView: {
    drawPreparation: prep, renderer: { backend: { isWebGPUBackend: true }, _attributes: attributes },
  } };
  return { object, mesh, record, renderer, attributes, matrix, prep, view };
}

test('object readiness requires model, current placement and published instance membership', () => {
  const { object, mesh, renderer, record, view } = objectFixture();
  assert.equal(objectRenderReadiness(view, []).ready, true);
  assert.equal(objectRenderReadiness(view, [object]).published, true);
  renderer.parts = [];
  assert.equal(objectRenderReadiness(view, [object]).reason, 'object-model-pending');
  renderer.parts = [{}];
  record.signature = 'old';
  assert.equal(objectRenderReadiness(view, [object]).reason, 'object-placement-pending');
  record.signature = JSON.stringify(object);
  mesh.userData.objectIds = [99, 1];
  assert.equal(objectRenderReadiness(view, [object]).reason, 'object-instances-pending');
  mesh.userData.objectIds = [1];
  record.foundationMatrix = {};
  assert.equal(objectRenderReadiness(view, [object]).reason, 'object-foundation-pending');
});

test('object readiness distinguishes material and direct matrix submission from unknown uploads', () => {
  const { object, mesh, view, matrix, attributes, prep } = objectFixture();
  prep.isMaterialReady = () => false;
  assert.equal(objectRenderReadiness(view, [object]).reason, 'object-material-pending');
  prep.isMaterialReady = () => true;
  attributes.get(matrix).version--;
  assert.equal(objectRenderReadiness(view, [object]).reason, 'object-matrix-upload-pending');
  attributes.get(matrix).version++;
  const evidence = objectRenderReadiness(view, [object]);
  assert.equal(evidence.ready, null);
  assert.equal(evidence.materialsPrepared, true);
  assert.equal(evidence.matricesSubmitted, true);
  prep.bypassedVariants.set(mesh, new Set([mesh.material]));
  assert.equal(objectRenderReadiness(view, [object]).materialsPrepared, false);
  matrix.isStorageInstancedBufferAttribute = false;
  assert.equal(objectRenderReadiness(view, [object]).matricesSubmitted, null);
});

test('object provider reads live cell contents, not stale load payloads', async () => {
  const { object, view } = objectFixture();
  let contents = [];
  const map = { queryBounds(bounds) {
    assert.deepEqual(bounds, { minX: -64, minZ: 64, maxX: -1, maxZ: 127 });
    return contents;
  } };
  const provider = new ObjectCellProvider({ objectMap: map, objectView: view });
  const cell = { cx: -1, cz: 1, key: '-1:1' };
  const old = await provider.loadCell(cell);
  assert.equal(old.payload.objectCount, 0);
  contents = [object];
  assert.equal(provider.getRenderReadiness(cell, old.payload).published, true);
  assert.equal(provider.getRenderReadiness(cell, old.payload).ready, null);
});

test('regional readiness is diagnostic only and never certifies a cell', () => {
  let reads = 0;
  const surface = { enabled: true, getPreparationStatus: () => {
    reads++;
    return { blockers: ['tree', 'towns', 'minimap'], errors: [], pendingProceduralPrototypes: 1 };
  } };
  assert.equal(vegetationRenderReadiness(surface), null);
  assert.equal(reads, 0);
  const vegetation = vegetationRenderReadiness(surface, true);
  assert.equal(vegetation.ready, null);
  assert.equal(vegetation.windowReady, false);
  assert.deepEqual(vegetation.blockers, ['tree', 'prototypes']);
  const view = { enabled: false, terrainView: { townRuntime: {
    getPreparationStatus: () => ({ ready: false, errors: ['kit failed'] }),
  } }, getPreparationStatus: () => ({ ready: true }) };
  const settlement = settlementRenderReadiness(view, true);
  assert.equal(settlement.ready, null);
  assert.deepEqual(settlement.blockers, ['kit-towns']);
  assert.deepEqual(settlement.errors, ['kit failed']);
  assert.equal(settlementRenderReadiness({ enabled: false }).ready, true);
  assert.equal(vegetationRenderReadiness({ enabled: false }).ready, true);
});
