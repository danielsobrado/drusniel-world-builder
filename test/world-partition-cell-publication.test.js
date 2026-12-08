import test from 'node:test';
import assert from 'node:assert/strict';
import { stepViewRebuild, cancelStagedViewRebuild } from '../src/editor/stylized/StagedViewRebuild.js';
import { scatterCellPublication, treeCellPublication } from '../src/world-partition/providers/VegetationCellPublication.js';
import { settlementCellPublication, settlementsTouchingCell } from '../src/world-partition/providers/SettlementCellPublication.js';

const cell = { key: '-1:1', cx: -1, cz: 1, bounds: { minX: -64, maxX: 0, minZ: -128, maxZ: -64 } };
const entry = { manifest: [], representations: [{ band: 'near', fade: 1 }] };

test('scatter evidence changes only after rebuild finishes, not on request or cancellation', () => {
  const view = { terrainView: { preparationGeneration: 1 }, instanceRows: { chunks: new Map() } };
  const job = { updateKey: 'one' };
  const rebuild = function* () {
    yield;
    view.instanceRows.chunks = new Map([[cell.key, entry]]);
    return true;
  };
  let calls = 0;
  assert.equal(stepViewRebuild(view, job, () => ++calls > 3, rebuild), false);
  assert.equal(scatterCellPublication(view, cell).published, false);
  cancelStagedViewRebuild(view);
  assert.equal(scatterCellPublication(view, cell).published, false);
  assert.equal(stepViewRebuild(view, job, null, rebuild), true);
  assert.equal(scatterCellPublication(view, cell).current, true);
  assert.equal(scatterCellPublication(view, cell).placements, 0);
  view.terrainView.preparationGeneration++;
  assert.equal(scatterCellPublication(view, cell).current, false);
  view.instanceRows = { chunks: new Map() };
  assert.equal(scatterCellPublication(view, cell).published, false);
});

test('tree publication distinguishes retained manifests from current ones and capacity uncertainty', () => {
  const manifest = [{}];
  const view = { terrainView: { preparationGeneration: 1 }, impostorVersion: 0,
    manifestStore: { peek: () => manifest, pendingKeys: new Set() },
    cellPublication: { generation: 1, revision: 0, prototypeRevision: 0, paletteRevision: 0,
      impostorVersion: 0, rockPrototypeRevision: 0, capacity: { geometryDropped: 1 },
      cells: new Map([[cell.key, { manifest, current: true, representations: [{ band: 'cluster' }] }]]) } };
  assert.equal(treeCellPublication(view, cell).current, true);
  assert.equal(treeCellPublication(view, cell).capacityUncertain, true);
  view.manifestStore.pendingKeys.add(cell.key);
  assert.equal(treeCellPublication(view, cell).current, false);
  view.manifestStore.pendingKeys.clear();
  view.manifestStore.peek = () => [];
  assert.equal(treeCellPublication(view, cell).current, false);
  assert.equal(treeCellPublication(view, { key: '99:99' }).published, false);
});

function settlementFixture() {
  const near = { settlement: { id: 1, cellX: 1, cellZ: 48 }, reachCells: 2 };
  const far = { settlement: { id: 2, cellX: 50, cellZ: 50 }, reachCells: 1 };
  const field = { entriesNear: () => [near, far].map(entry => ({ entry })) };
  const generator = { settlementField: field };
  const root = { visible: true };
  const mesh = { visible: true, parent: root };
  const skyline = { root, towns: new Map([[1, { mesh }]]), isDrawn: () => false };
  const view = { generator, terrainView: { worldStore: { generator, tileSize: 2 } },
    skyline, sites: new Map() };
  return { view, field, mesh, skyline, generator };
}

test('settlement reach crosses cell boundaries with inverted canonical Z', () => {
  const { field } = settlementFixture();
  assert.deepEqual(settlementsTouchingCell(field, cell.bounds, 2).map(e => e.settlement.id), [1]);
});

test('settlement evidence follows actual skyline/detail handoffs and rejects stale worlds', () => {
  const { view, mesh, skyline } = settlementFixture();
  assert.equal(settlementCellPublication(view, cell).settlements[0].representation, 'skyline');
  mesh.visible = false;
  assert.equal(settlementCellPublication(view, cell).settlements[0].representation, 'pending');
  skyline.isDrawn = () => true;
  assert.equal(settlementCellPublication(view, cell).settlements[0].representation, 'detail');
  assert.equal(settlementCellPublication(view, cell).ready, null);
  view.generator = {};
  assert.equal(settlementCellPublication(view, cell).reason, 'settlement-renderer-generation-pending');
});

test('mixed district coverage and published kit towns are reported without claiming GPU readiness', () => {
  const { view, mesh, skyline, generator } = settlementFixture();
  skyline.towns.get(1).districts = [
    { key: 'a', mesh: { visible: false, parent: mesh } },
    { key: 'b', mesh: { visible: true, parent: mesh } },
  ];
  skyline.isDistrictDrawn = (_id, key) => key === 'a';
  assert.equal(settlementCellPublication(view, cell).settlements[0].representation, 'districts');
  const scene = { visible: true };
  view.terrainView.townRuntime = { streamer: { generator, scene, collisionSource: { owners: new Map([['town:1', []]]) }, ownerId: id => `town:${id}`,
    towns: new Map([[1, { mesh: { group: { visible: true, parent: scene } } }]]) } };
  const evidence = settlementCellPublication(view, cell);
  assert.equal(evidence.settlements[0].representation, 'kit-town');
  assert.equal(evidence.settlements[0].collisionRegisteredAtPublication, true);
  assert.equal(evidence.ready, null);
  view.terrainView.townRuntime.streamer.collisionSource.owners.clear();
  assert.equal(settlementCellPublication(view, cell).settlements[0].collisionRegisteredAtPublication, false);
});
