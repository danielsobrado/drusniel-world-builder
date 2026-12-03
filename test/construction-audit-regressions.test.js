import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { ConstructionLodCache } from '../src/editor/construction/render/ConstructionLodCache.js';
import { ConstructionModuleBuilder } from '../src/editor/construction/render/ConstructionModuleBuilder.js';
import { ConstructionView } from '../src/editor/construction/render/ConstructionView.js';
import { CONSTRUCTION_MATERIAL_SLOT } from '../src/editor/construction/render/ConstructionMaterialSlots.js';

test('ConstructionLodCache passes drawPreparation to disposeRenderableObject on eviction/invalidation', () => {
  const canceled = [];
  const disposedEvents = [];
  const drawPreparation = { cancel: (obj) => canceled.push(obj) };
  const cache = new ConstructionLodCache({
    maxEntries: 2,
    getDrawPreparation: () => drawPreparation,
  });

  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  mesh.addEventListener('dispose', () => disposedEvents.push(mesh));
  cache.put('k1', 'c1', 'm1', { meshes: [mesh] });
  cache.invalidate('c1', 'm1');

  assert.deepEqual(canceled, [mesh]);
  assert.deepEqual(disposedEvents, [mesh]);
});

test('ConstructionModuleBuilder.dispose dispatches dispose and cancels drawPreparation on cached/batch meshes', () => {
  const canceled = [];
  const disposedEvents = [];
  const drawPreparation = { cancel: (obj) => canceled.push(obj) };
  const builder = new ConstructionModuleBuilder({ terrainView: { drawPreparation } });

  const cachedMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  const batchMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  const growthMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  for (const m of [cachedMesh, batchMesh, growthMesh]) {
    m.addEventListener('dispose', () => disposedEvents.push(m));
  }

  builder.dispose({
    cancelled: false,
    cachedMasonry: { meshes: [cachedMesh] },
    batches: [{ meshes: [batchMesh] }],
    growth: growthMesh,
    ownsGrowth: true,
  });

  assert.deepEqual(canceled, [cachedMesh, batchMesh, growthMesh]);
  assert.deepEqual(disposedEvents, [cachedMesh, batchMesh, growthMesh]);
});

test('ConstructionView.rebuildHandles dispatches dispose and cancels drawPreparation without disposing shared handleGeometry', () => {
  const canceled = [];
  const disposedEvents = [];
  const view = Object.create(ConstructionView.prototype);
  view.terrainView = { drawPreparation: { cancel: (obj) => canceled.push(obj) } };
  view.root = new THREE.Group();
  view.handleGeometry = new THREE.SphereGeometry(0.2);
  view.tangentHandleGeometry = new THREE.SphereGeometry(0.15);
  let sharedDisposed = false;
  view.handleGeometry.dispose = () => { sharedDisposed = true; };

  const handleMesh = new THREE.Mesh(view.handleGeometry);
  const handleLine = new THREE.Line(new THREE.BufferGeometry());
  handleMesh.addEventListener('dispose', () => disposedEvents.push(handleMesh));
  handleLine.addEventListener('dispose', () => disposedEvents.push(handleLine));
  view.root.add(handleMesh, handleLine);
  view.handleMeshes = [handleMesh];
  view.handleLines = [handleLine];
  view.selectedId = null;

  view.rebuildHandles();

  assert.equal(sharedDisposed, false);
  assert.deepEqual(canceled, [handleMesh, handleLine]);
  assert.deepEqual(disposedEvents, [handleMesh, handleLine]);
  assert.equal(view.root.children.length, 0);
});

test('ConstructionView.buildModule preserves active material hover preview on existing modules and applies it to the new module', () => {
  const previewStone = { name: 'preview-stone' };
  const previewMortar = { name: 'preview-mortar' };
  const baseStone = { name: 'base-stone' };
  const baseMortar = { name: 'base-mortar' };
  const baseGrowth = { name: 'base-growth' };

  const existingStone = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), previewStone);
  existingStone.userData.constructionMaterialSlot = CONSTRUCTION_MATERIAL_SLOT.STONE;

  const newStone = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), baseStone);
  newStone.userData.constructionMaterialSlot = CONSTRUCTION_MATERIAL_SLOT.STONE;
  const newMortar = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), baseMortar);
  newMortar.userData.constructionMaterialSlot = CONSTRUCTION_MATERIAL_SLOT.MORTAR;
  const newGrowth = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), baseGrowth);
  newGrowth.userData.constructionMaterialSlot = CONSTRUCTION_MATERIAL_SLOT.GROWTH;

  const view = Object.create(ConstructionView.prototype);
  view.terrainView = { drawPreparation: null, contentRevision: 1 };
  view.selectedId = null;
  view.previewedMaterialId = 'c1';
  view.previewMaterials = { stone: previewStone, mortar: previewMortar };
  view.shellMaterials = { forRecord: () => ({ name: 'shell' }) };
  view.stats = {
    lodTransitionsCompleted: 0,
    lodCacheHits: 0,
    nearBuilds: 0,
    coarseBuilds: 0,
  };
  view.updateShellVisibility = () => {};
  view.moduleBuilder = {
    createState: () => ({ key: 'k', placements: [], cacheHit: false }),
    advance: () => ({ done: true, built: { meshes: [newStone, newMortar, newGrowth], stats: {} } }),
    dispose: () => {},
  };
  view.lodCache = { take: () => null, put: () => {} };

  const otherResident = { id: 'm0', meshes: [existingStone], stats: {} };
  const targetResident = {
    id: 'm1',
    hash: 'h1',
    meshes: [],
    stats: {},
    band: 'near',
    requestedBand: 'near',
    buildState: null,
  };
  const entry = {
    record: { id: 'c1', revision: 1, style: { id: 'dry-stone' } },
    structuralRevision: 1,
    group: new THREE.Group(),
    origin: { x: 0, z: 0 },
    arcTable: {},
    materials: { stone: baseStone, mortar: baseMortar, growth: baseGrowth, selectedStone: baseStone, selectedMortar: baseMortar },
    modules: new Map([['m0', otherResident], ['m1', targetResident]]),
  };

  const completed = view.buildModule(entry, { id: 'm1', contentHash: 'h1', placements: [{}] });
  assert.equal(completed, true);
  // Existing module must NOT have been clobbered back to baseStone.
  assert.equal(existingStone.material, previewStone);
  // Newly built module receives preview stone/mortar while keeping growth untouched.
  assert.equal(newStone.material, previewStone);
  assert.equal(newMortar.material, previewMortar);
  assert.equal(newGrowth.material, baseGrowth);
});
