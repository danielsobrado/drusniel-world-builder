import test from 'node:test';
import assert from 'node:assert/strict';
import { objectResidencyState } from '../src/editor/placement/ObjectResidencyState.js';
import { collectResidentObjects, residentObjectQueries, residentDescriptorSignature } from '../src/editor/world/residentObjectQueries.js';
const slot = (x,z) => ({ descriptor: { originCellX:x, originCellZ:z } });
test('distant and duplicate slots produce bounded, sorted distinct queries', () => {
  const queries = residentObjectQueries([slot(8000000,-3000000), slot(-8000000,3000000), slot(8000000,-3000000)], 64);
  assert.equal(queries.length,2);
  for (const b of queries) assert.equal((b.maxX-b.minX+1)*(b.maxZ-b.minZ+1),4096);
  assert.equal(queries[0].minZ,-3000000);
});
test('overlaps and selection are deduplicated and finite worlds retain their path', () => {
  const calls=[];
  const map={ queryBounds:b=>(calls.push(b),[{id:2},{id:1}]), getById:id=>({id}), list:()=>[{id:99}] };
  assert.deepEqual(collectResidentObjects({slots:[slot(-64,-64),slot(0,0)],chunkSize:64,objectMap:map,selectedObjectId:4}).map(o=>o.id),[1,2,4]);
  assert.equal(calls.length,2);
  assert.deepEqual(collectResidentObjects({slots:[],chunkSize:64,objectMap:map,selectedObjectId:4}),[{id:4}]);
  assert.deepEqual(collectResidentObjects({objectMap:map}),[{id:99}]);
  assert.notEqual(residentDescriptorSignature([slot(0,0)]),residentDescriptorSignature([slot(64,0)]));
});

test('retained terrain keeps its objects until the replacement actually publishes', () => {
  const active = slot(0, 0).descriptor;
  const requested = slot(64, -64).descriptor;
  const streaming = { descriptor: requested, activeDescriptor: active, mesh: { visible: true } };
  const map = { revision: 1, queryBounds: b => [{ id: b.minX === 0 ? 1 : 2 }],
    signatureForBounds: b => String(b.minX), getById: id => ({ id }) };
  const view = { terrainView: { slots: [streaming], worldStore: { chunkSize: 64 } },
    objectMap: map, selectedObjectId: null };
  const args = { slots: [streaming], chunkSize: 64, objectMap: map };
  const before = objectResidencyState(view);
  assert.deepEqual(collectResidentObjects(args), [{ id: 1 }]);
  streaming.activeDescriptor = requested;
  const after = objectResidencyState(view);
  assert.notEqual(before.key, after.key);
  assert.deepEqual(collectResidentObjects(args), [{ id: 2 }]);
  streaming.mesh.visible = false;
  assert.equal(objectResidencyState(view).key, '');
  assert.deepEqual(collectResidentObjects(args), []);
  assert.deepEqual(collectResidentObjects({ ...args, selectedObjectId: 7 }), [{ id: 7 }]);
});

test('pending and retained slots never expand queries to incoming invisible chunks', () => {
  const active = slot(-64, 64).descriptor;
  const incoming = slot(8000000, -8000000).descriptor;
  const slots = [
    { descriptor: incoming, activeDescriptor: active, mesh: { visible: true } },
    { descriptor: incoming, activeDescriptor: null, mesh: { visible: false } },
  ];
  assert.deepEqual(residentObjectQueries(slots, 64), [
    { minX: -64, minZ: 64, maxX: -1, maxZ: 127 },
  ]);
  assert.equal(residentDescriptorSignature(slots), '-64:64');
});
