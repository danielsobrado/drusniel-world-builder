import test from 'node:test';
import assert from 'node:assert/strict';
import { publishedTerrainDescriptor, isCurrentScatterJob } from '../src/editor/stylized/PublishedTerrainSlot.js';
import { directAttributeSubmission, drawSubmissionEvidence } from '../src/world-partition/providers/DrawSubmissionEvidence.js';
import { treeDrawEvidence } from '../src/world-partition/providers/VegetationCellPublication.js';
import { slotVegetationPublication, meadowCellPublication } from '../src/world-partition/providers/GroundVegetationPublication.js';

const cell = { key: '-1:1', cx: -1, cz: 1, bounds: { minX: -64, maxX: 0, minZ: -128, maxZ: -64 } };

test('scatter builds use the published terrain page and reject superseded jobs', () => {
  const active = { key: cell.key }, incoming = { key: '2:1' };
  const page = {};
  const slot = { activeDescriptor: active, descriptor: incoming, mesh: { visible: true }, page, pageRevision: 3 };
  const job = { descriptor: active, page, revision: 3 };
  assert.equal(publishedTerrainDescriptor(slot), active);
  assert.equal(isCurrentScatterJob(slot, job), true);
  assert.equal(isCurrentScatterJob(slot, { ...job, descriptor: incoming }), false);
  slot.activeDescriptor = incoming;
  assert.equal(isCurrentScatterJob(slot, job), false);
  slot.activeDescriptor = active;
  slot.page = {};
  assert.equal(isCurrentScatterJob(slot, job), false);
  slot.mesh.visible = false;
  assert.equal(publishedTerrainDescriptor(slot), null);
});

function rendererFixture() {
  const attribute = { isBufferAttribute: true, isInstancedBufferAttribute: true, version: 2, updateRanges: [] };
  const manager = new Map([[attribute, { version: 2 }]]);
  const data = new Map([[attribute, { buffer: {} }]]);
  const backend = { isWebGPUBackend: true, getBufferAttribute: value => value,
    has: value => data.has(value), get: value => data.get(value) };
  const renderer = { backend, _attributes: manager };
  const material = {};
  const mesh = { visible: true, material, geometry: { attributes: { instanceBase: attribute }, instanceCount: 4 } };
  const preparation = { settings: { enabled: true }, isMaterialReady: () => true, bypassedVariants: new Map() };
  const terrainView = { renderer, drawPreparation: preparation, focusChunk: { chunkX: -1, chunkZ: 1 } };
  return { attribute, manager, data, backend, renderer, material, mesh, preparation, terrainView };
}

test('direct submission distinguishes stale, missing and wrapped GPU buffers', () => {
  const { attribute, manager, data, backend, renderer } = rendererFixture();
  assert.equal(directAttributeSubmission(renderer, attribute), true);
  manager.get(attribute).version--;
  assert.equal(directAttributeSubmission(renderer, attribute), false);
  manager.get(attribute).version++;
  attribute.updateRanges.push({ start: 0, count: 1 });
  assert.equal(directAttributeSubmission(renderer, attribute), false);
  attribute.updateRanges.length = 0;
  data.delete(attribute);
  assert.equal(directAttributeSubmission(renderer, attribute), false);
  backend.getBufferAttribute = () => ({});
  assert.equal(directAttributeSubmission(renderer, attribute), null);
  backend.isWebGPUBackend = false;
  assert.equal(directAttributeSubmission(renderer, attribute), null);
});

test('shared draw evidence deduplicates draws and rejects bypassed materials', () => {
  const { mesh, material, preparation, terrainView } = rendererFixture();
  assert.deepEqual(drawSubmissionEvidence(terrainView, [mesh, mesh]),
    { draws: 1, materialsPrepared: true, instanceBuffersSubmitted: true });
  preparation.bypassedVariants.set(mesh, new Set([material]));
  assert.equal(drawSubmissionEvidence(terrainView, [mesh]).materialsPrepared, null);
  mesh.instanceMatrix = { isBufferAttribute: true };
  assert.equal(drawSubmissionEvidence(terrainView, [mesh]).instanceBuffersSubmitted, null);
});

test('clump and flower diagnostics report current empty or published slots, never an incoming page', () => {
  const { mesh, terrainView } = rendererFixture();
  const page = {};
  const terrainSlot = { activeDescriptor: { key: cell.key }, descriptor: { key: '9:9' },
    mesh: { visible: true }, page, pageRevision: 3 };
  const slot = { terrainSlot, readyKey: cell.key, readyRevision: 3, readyPage: page, geometry: mesh.geometry, mesh };
  const settings = { residentRadius: 2 };
  const read = () => slotVegetationPublication([slot], cell, settings, terrainView, 'flowers');
  assert.equal(read().published, true);
  assert.equal(read().instanceBuffersSubmitted, true);
  slot.pendingRebuild = {};
  assert.equal(read().published, false);
  slot.pendingRebuild = null;
  slot.geometry.instanceCount = 0;
  mesh.visible = false;
  assert.equal(read().instances, 0);
  terrainSlot.page = {};
  assert.equal(read().published, false);
  terrainSlot.page = page;
  terrainSlot.pageRevision++;
  assert.equal(read().published, false);
  assert.equal(slotVegetationPublication([slot], { key: '9:9' }, settings, terrainView, 'flowers').published, null);
  slot.hasEligibleGrass = false;
  slot.eligibilityPage = page;
  slot.eligibilityRevision = terrainSlot.pageRevision;
  assert.equal(slotVegetationPublication([slot], cell, settings, terrainView, 'grass').instances, 0);
});

test('meadow evidence maps canonical signed coordinates to actual batch pages', () => {
  const { mesh, terrainView } = rendererFixture();
  const tile = { band: 'near', builtBand: 'near', revision: 3, builtRevision: 3, output: { count: 4 } };
  const empty = { ...tile, output: { count: 0 } };
  const layer = { tileSize: 64, tiles: new Map([['-1:-2', tile], ['0:-2', empty]]),
    batches: { batches: new Map([['near', { slots: new Map([[tile, { mesh }]]) }]]), isPublished: () => true } };
  const read = () => meadowCellPublication(layer, cell, terrainView);
  assert.equal(read().requested, 1);
  assert.equal(read().published, true);
  assert.equal(read().current, true);
  assert.equal(read().instanceBuffersSubmitted, true);
  tile.builtRevision--;
  assert.equal(read().current, false);
  layer.batches.isPublished = () => false;
  assert.equal(read().published, false);
  tile.output = { count: 0 };
  assert.equal(read().emptyTiles, 1);
  layer.tiles.clear();
  assert.equal(read().published, null);
});

test('tree draw groups resolve actual prototype and impostor meshes and expose missing batches', () => {
  const { mesh, terrainView } = rendererFixture();
  const view = { terrainView, renderers: [[mesh]], impostorBatches: [{ batch: { mesh } }] };
  const groups = { near: new Set([0, 1]), impostor: new Set([0]), proxy: new Set() };
  const evidence = treeDrawEvidence(view, groups);
  assert.equal(evidence.draws, 1);
  assert.equal(evidence.missingGroups, 1);
  assert.equal(evidence.materialsPrepared, true);
  assert.equal(treeDrawEvidence(view, null), null);
});
