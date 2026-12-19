import assert from 'node:assert/strict';
import test from 'node:test';
import { planConstruction } from '../src/editor/construction/planning/ConstructionPlanner.js';
import { ConstructionStore } from '../src/editor/construction/ConstructionStore.js';
import { executeConstructionCommand } from '../src/editor/construction/ConstructionCommands.js';
import { SEGMENT_PREFIX, baseRecord, storeWith, plan } from './helpers/constructionEditIdentity.js';

test('a saved document survives load with identical authored state and identical plans', () => {
  const authored = baseRecord({
    features: [{
      id: 'door-1',
      kind: 'door',
      segmentId: `${SEGMENT_PREFIX}-2`,
      arcFraction: 0.5,
      width: 1.4,
      height: 2.2,
      sill: 0,
      profile: 'flat',
      dressed: true,
      group: null,
    }],
    top: { style: 'flat', base: 3.5, profile: [{ segmentId: `${SEGMENT_PREFIX}-4`, arcFraction: 0.5, height: 4.2 }] },
  });
  const store = storeWith(authored);
  const document = store.toDocument();
  assert.equal(document.length, 1);

  const reloaded = new ConstructionStore();
  reloaded.loadDocument(structuredClone(document));

  const original = store.get('construction-1');
  const loaded = reloaded.get('construction-1');
  // Authored state round-trips exactly (revision is allowed to move: the store
  // keeps it monotic across a world replacement).
  const authoredState = ({ revision, ...rest }) => rest;
  assert.deepEqual(authoredState(loaded), authoredState(original));

  const beforePlan = planConstruction(original, { maxModuleLength: 8 });
  const afterPlan = planConstruction(loaded, { maxModuleLength: 8 });
  assert.ok(beforePlan.modules.length > 0, 'the fixture must plan into modules');
  assert.deepEqual(afterPlan.modules, beforePlan.modules);
  assert.equal(afterPlan.contentHash, beforePlan.contentHash);
});

test('undo restores the previous authored state and plan, and redo re-applies them', () => {
  const store = storeWith();
  const originalPlan = plan(store);
  const anchorId = store.get('construction-1').path.anchors[1].id;

  const moved = executeConstructionCommand(store, {
    type: 'move_anchor',
    constructionId: 'construction-1',
    anchorId,
    position: { x: 8, z: 6 },
  });
  const movedPlan = plan(store);
  assert.notEqual(movedPlan.contentHash, originalPlan.contentHash, 'the edit must change the plan');

  const authoredState = ({ revision, ...rest }) => rest;

  store.applyChange(moved, 'undo');
  const undone = store.get('construction-1');
  assert.ok(undone.revision > moved.after.revision, 'undo must bump the monotonic watermark');
  assert.deepEqual(authoredState(undone), authoredState(moved.before));
  assert.deepEqual(plan(store).modules, originalPlan.modules);

  store.applyChange(moved, 'redo');
  const redone = store.get('construction-1');
  assert.ok(redone.revision > undone.revision, 'redo must stay monotonic');
  assert.deepEqual(authoredState(redone), authoredState(moved.after));
  assert.deepEqual(plan(store).modules, movedPlan.modules);
});

// ---------------------------------------------------------------------------
// 5. A save carries no generated masonry
// ---------------------------------------------------------------------------

test('a saved document carries only authored fields, never generated masonry', () => {
  const store = storeWith(baseRecord({
    features: [{
      id: 'door-1',
      kind: 'door',
      segmentId: `${SEGMENT_PREFIX}-2`,
      arcFraction: 0.5,
      width: 1.4,
      height: 2.2,
      sill: 0,
      profile: 'flat',
      dressed: true,
      group: null,
    }],
  }));
  // Make some masonry exists, so "the save has none" is not vacuous.
  assert.ok((plan(store).modules[0].placements ?? []).length > 0, 'the wall must generate masonry');

  const document = store.toDocument();
  assert.ok(document.length > 0, 'the document must contain the wall');

  const RECORD_KEYS = [
    'dimensions', 'features', 'id', 'kind', 'label', 'path', 'revision', 'seed', 'style', 'top', 'version',
  ];
  const PATH_KEYS = ['anchors', 'closed', 'features', 'segments', 'type', 'version'];
  const FEATURE_KEYS = ['arcFraction', 'dressed', 'group', 'height', 'id', 'kind', 'profile', 'segmentId', 'sill', 'width'];
  for (const record of document) {
    assert.deepEqual(Object.keys(record).sort(), RECORD_KEYS, 'a save record gained a derived key');
    assert.deepEqual(Object.keys(record.path).sort(), PATH_KEYS, 'a save path gained a derived key');
    assert.deepEqual(Object.keys(record.features[0]).sort(), FEATURE_KEYS, 'a save feature gained a derived key');
  }

  const serialized = JSON.stringify(document);
  for (const forbidden of [
    'placements', 'mortarCorners', 'corners', 'stableIndex', 'cellIndex', 'courseIndex',
    'contentHash', 'geometry', 'positions', 'indices', 'meshes', 'stones',
  ]) {
    assert.ok(
      !serialized.includes(`"${forbidden}"`),
      `a save must not persist generated field ${forbidden}`,
    );
  }
});
