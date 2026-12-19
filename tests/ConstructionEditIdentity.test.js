import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeConstructionRecord } from '../src/editor/construction/ConstructionSchema.js';
import { planConstruction } from '../src/editor/construction/planning/ConstructionPlanner.js';
import { moduleBuildKey } from '../src/editor/construction/compile/ConstructionLodState.js';
import { executeConstructionCommand } from '../src/editor/construction/ConstructionCommands.js';
import { baseRecord, storeWith, plan, moduleMap, samePlacements, placementsMatch, assertSameGeometry, moduleGeometryFingerprint, farPairs, segmentIdsOf } from './helpers/constructionEditIdentity.js';

test('a sequence of path edits keeps distant modules bit-identical where their parameterisation is preserved', () => {
  const store = storeWith();
  const record = () => store.get('construction-1');

  // --- insert an anchor on the first segment -------------------------------
  // The split preserves the curve exactly, so a module wholly on a *downstream*
  // segment must keep its id, its hash and its stones.
  {
    const before = plan(store);
    const segments = segmentIdsOf(record());
    executeConstructionCommand(store, {
      type: 'insert_anchor',
      constructionId: 'construction-1',
      segmentId: segments[0],
      t: 0.5,
    });
    const after = plan(store);
    const downstream = segmentIdsOf(record()).slice(2); // skip the split pair
    const pairs = farPairs(before, after, downstream);
    assert.ok(pairs.length >= 2, `expected downstream modules, got ${pairs.length}`);
    for (const [b, a] of pairs) {
      assert.equal(a.contentHash, b.contentHash, `${b.id} hash moved`);
      assertSameGeometry(a.placements, b.placements, 1e-9, `${b.id} placement`);
    }
    // The edit really did something: the plan changed and a segment was added.
    assert.notEqual(after.contentHash, before.contentHash, 'the split must change the plan');
    assert.equal(
      segmentIdsOf(record()).length,
      segments.length + 1,
      'the split must add a segment',
    );
  }

  // --- move the first anchor -----------------------------------------------
  // The move re-solves the handles through the moved anchor and the segment
  // beyond it. Because the masonry lattice resolves in *absolute* arc
  // coordinates it also re-parameterises every downstream module, so a distant
  // module's stones can move without its own centreline changing. What must hold
  // is the cache-key contract, no matter how far the re-parameterisation
  // reaches: a module whose generated geometry moved must carry a new hash, so
  // the renderer can never keep a stale mesh and swap it in later.
  {
    const before = plan(store);
    const anchorId = record().path.anchors[0].id;
    executeConstructionCommand(store, {
      type: 'move_anchor',
      constructionId: 'construction-1',
      anchorId,
      position: { x: 0, z: -3 },
    });
    const after = plan(store);

    const beforeMap = moduleMap(before);
    let compared = 0;
    let moved = 0;
    for (const module of after.modules) {
      const original = beforeMap.get(module.id);
      if (!original) continue;
      compared += 1;
      if (placementsMatch(module.placements, original.placements)) continue;
      moved += 1;
      assert.notEqual(
        module.contentHash,
        original.contentHash,
        `${module.id} moved its stones but kept its hash`,
      );
    }
    assert.ok(compared >= 4, `expected surviving modules, got ${compared}`);
    // Something must actually change, or the assertion above is vacuous.
    assert.ok(moved > 0, 'the anchor move must reach some module');
  }

  // --- extend the far end --------------------------------------------------
  {
    const before = plan(store);
    const anchorId = record().path.anchors.at(-1).id;
    executeConstructionCommand(store, {
      type: 'move_anchor',
      constructionId: 'construction-1',
      anchorId,
      position: { x: 44, z: 0 },
    });
    const after = plan(store);
    const segments = segmentIdsOf(record());
    const pairs = farPairs(before, after, segments.slice(0, 2));
    assert.ok(pairs.length >= 2, `expected upstream modules, got ${pairs.length}`);
    for (const [b, a] of pairs) {
      assert.equal(a.contentHash, b.contentHash, `${b.id} identity moved with a distant extension`);
    }
  }
});

test('trimming a control point keeps distant module identity where the parameterisation survives', () => {
  const store = storeWith();
  const before = plan(store);
  const segments = segmentIdsOf(store.get('construction-1'));
  // Delete an interior anchor, merging the two segments around it. The surviving
  // end segments keep their identity and their stones; the merge re-parameterises
  // the tail, and any module it re-grids must re-hash.
  executeConstructionCommand(store, {
    type: 'delete_anchor',
    constructionId: 'construction-1',
    anchorId: store.get('construction-1').path.anchors[2].id,
  });
  const after = plan(store);
  const pairs = farPairs(before, after, [segments[0], segments.at(-1)]);
  assert.ok(pairs.length >= 2, `expected surviving distant modules, got ${pairs.length}`);
  let preserved = 0;
  for (const [b, a] of pairs) {
    if (placementsMatch(a.placements, b.placements)) {
      preserved += 1;
      assert.equal(a.contentHash, b.contentHash, `${b.id} kept its stones but moved its hash`);
      continue;
    }
    assert.notEqual(a.contentHash, b.contentHash, `${b.id} re-gridded without moving its hash`);
  }
  // The leading segment's parameterisation is untouched, so it must be preserved
  // rather than merely sound — otherwise the assertions above are vacuous.
  assert.ok(preserved > 0, 'the leading segment must survive the trim untouched');
});

test('raising a top control point leaves every other module and its geometry untouched', () => {
  const lastSegment = baseRecord().path.segments.at(-1).id;
  const profile = (peak) => [
    { segmentId: lastSegment, arcFraction: 0.5, height: 3.5 },
    { segmentId: lastSegment, arcFraction: 0.65, height: 3.5 },
    { segmentId: lastSegment, arcFraction: 0.8, height: peak },
    { segmentId: lastSegment, arcFraction: 0.95, height: 3.5 },
  ];
  // The gesture always emits bracketing control points; the base profile is
  // present on both sides of the edit so only the peak height changes.
  const store = storeWith(baseRecord({ top: { style: 'flat', base: 3.5, profile: profile(5) } }));
  const before = plan(store);
  executeConstructionCommand(store, {
    type: 'set_top_profile',
    constructionId: 'construction-1',
    top: { style: 'flat', base: 3.5, profile: profile(6) },
  });
  const after = plan(store);

  const segments = segmentIdsOf(store.get('construction-1'));
  const far = segments.slice(0, -1); // everything but the raised end
  const pairs = farPairs(before, after, far);
  assert.ok(pairs.length >= 4, `expected several far modules, got ${pairs.length}`);

  const beforeRecord = baseRecord({ top: { style: 'flat', base: 3.5, profile: profile(5) } });
  const afterRecord = store.get('construction-1');
  for (const [b, a] of pairs) {
    assert.equal(a.contentHash, b.contentHash, `${b.id} hash moved with a distant raise`);
    assert.equal(
      moduleGeometryFingerprint(afterRecord, a),
      moduleGeometryFingerprint(beforeRecord, b),
      `${b.id} mesh geometry moved with a distant raise`,
    );
  }
  // The raised end itself must change.
  const endBefore = before.modules.at(-1);
  const endAfter = moduleMap(after).get(endBefore.id);
  assert.notEqual(endAfter.contentHash, endBefore.contentHash, 'the raised end must rebuild');
});

// The stone shaping field normalises each stone's height against a height
// reference, which drives `heightRatio` — a weathering/shading input. Deriving
// that reference from the wall-wide *tallest* point meant raising a distant
// control point re-shaded every far stone even though its position and mesh were
// untouched, breaking the phase-11 clause "a local edit preserves unaffected cell
// identities, colors and decoration keys". The planner now normalises against
// the stable authored height instead, so a distant raise cannot move a far
// stone's ratio: this asserts the guarantee rather than documenting the drift.
test('a distant top raise leaves every far stone, its geometry and its shading ratio untouched', () => {
  const lastSegment = baseRecord().path.segments.at(-1).id;
  const profile = (peak) => [
    { segmentId: lastSegment, arcFraction: 0.5, height: 3.5 },
    { segmentId: lastSegment, arcFraction: 0.65, height: 3.5 },
    { segmentId: lastSegment, arcFraction: 0.8, height: peak },
    { segmentId: lastSegment, arcFraction: 0.95, height: 3.5 },
  ];
  const store = storeWith(baseRecord({ top: { style: 'flat', base: 3.5, profile: profile(5) } }));
  const beforePlan = plan(store);
  const beforeRecord = baseRecord({ top: { style: 'flat', base: 3.5, profile: profile(5) } });
  executeConstructionCommand(store, {
    type: 'set_top_profile',
    constructionId: 'construction-1',
    top: { style: 'flat', base: 3.5, profile: profile(6) },
  });
  const afterPlan = plan(store);
  const afterRecord = store.get('construction-1');

  const far = segmentIdsOf(afterRecord).slice(0, -1);
  const pairs = farPairs(beforePlan, afterPlan, far);
  assert.ok(pairs.length >= 4, `expected several far modules, got ${pairs.length}`);

  let compared = 0;
  for (const [b, a] of pairs) {
    assert.equal(a.contentHash, b.contentHash, `${b.id} hash moved with a distant raise`);
    assert.equal(
      moduleGeometryFingerprint(afterRecord, a),
      moduleGeometryFingerprint(beforeRecord, b),
      `${b.id} meshed geometry moved with a distant raise`,
    );
    // Style, shape and *weathering ratio* alike: byte-identical placements.
    assert.ok(
      samePlacements(a.placements, b.placements),
      `${b.id} placements drifted with a distant raise`,
    );
    compared += (a.placements ?? []).length;
  }
  assert.ok(compared > 100, `expected many far stones, got ${compared}`);

  // The raised end itself must still change, or the assertions above are vacuous.
  const endBefore = beforePlan.modules.at(-1);
  const endAfter = moduleMap(afterPlan).get(endBefore.id);
  assert.notEqual(endAfter.contentHash, endBefore.contentHash, 'the raised end must rebuild');
});

test('changing thickness preserves every stone identity and face geometry, changing only its depth', () => {
  const store = storeWith();
  const before = plan(store);
  executeConstructionCommand(store, {
    type: 'set_dimensions',
    constructionId: 'construction-1',
    dimensions: { thickness: 1.2 },
  });
  const after = plan(store);

  const beforeByKey = new Map();
  for (const module of before.modules) {
    for (const placement of module.placements ?? []) {
      beforeByKey.set(`${module.id}:${placement.stableIndex}`, placement);
    }
  }

  let compared = 0;
  let depthChanged = 0;
  for (const module of after.modules) {
    for (const placement of module.placements ?? []) {
      const original = beforeByKey.get(`${module.id}:${placement.stableIndex}`);
      if (!original) continue;
      compared += 1;
      // Identity and face geometry (arc position, course, cell, quad) survive a
      // thickness change; only the stone's depth into the wall moves.
      for (const key of ['stableIndex', 'cellIndex', 'courseIndex', 's', 'y', 'width', 'height', 'corners']) {
        assertSameGeometry(placement[key], original[key], 1e-9, `${module.id}.${key}`);
      }
      if (Math.abs(placement.depth - original.depth) > 1e-9) depthChanged += 1;
    }
  }
  assert.ok(compared > 100, `expected many matched stones, got ${compared}`);
  assert.ok(depthChanged > 0, 'thickness must change the stone depth');
});

// A distant path edit re-parameterises the wall's arc length, and the masonry
// grid is keyed on that absolute coordinate, so a far module's stones are
// re-rolled even though its own centreline never moved. The cache-key contract
// has to survive that: a module whose stones were re-gridded must carry a new
// hash, or the renderer keeps the stale stones and swaps them in the next
// rebuild. This is the phase-11 §9 question ("do length changes disturb
// unaffected stones?") answered — a length change may disturb them (the locality
// goal, `ConstructionPlanner.test.js`'s ideal), but it must never do so
// silently.
test('a distant endpoint move that re-grids a far module moves its hash with it', () => {
  const store = storeWith();
  const before = plan(store);
  const anchorId = store.get('construction-1').path.anchors[0].id;
  executeConstructionCommand(store, {
    type: 'move_anchor',
    constructionId: 'construction-1',
    anchorId,
    position: { x: 0, z: -3 },
  });
  const after = plan(store);

  const beforeMap = moduleMap(before);
  const afterMap = moduleMap(after);
  const distant = after.modules.filter((module) => module.segmentId.includes('segment-3'));
  assert.ok(distant.length > 0, 'fixture must have a distant segment-3 module');

  let reGridded = 0;
  for (const module of distant) {
    const original = beforeMap.get(module.id);
    if (!original) continue;
    if (placementsMatch(module.placements, original.placements)) {
      // Equal hash ⇒ equal geometry: a module that did not move is safe to reuse.
      assert.equal(
        module.contentHash,
        original.contentHash,
        `${module.id} kept its stones but moved its hash`,
      );
      continue;
    }
    reGridded += 1;
    // The soundness fix: the renderer's key moved with the stones.
    assert.notEqual(
      module.contentHash,
      original.contentHash,
      `${module.id} re-gridded without changing its hash`,
    );
    assert.notEqual(
      module.placements.length,
      original.placements.length,
      `${module.id} changed without changing its stone count`,
    );
  }
  assert.ok(reGridded > 0, 'the re-parameterisation must actually re-grid a far module');

  // The renderer rebuilds through the build key: both the revision and the (now
  // moved) content hash take part.
  const keyBefore = moduleBuildKey({
    constructionId: before.constructionId,
    revision: before.constructionRevision,
    moduleId: distant[0].id,
    contentHash: beforeMap.get(distant[0].id).contentHash,
    requestedBand: 'near',
  });
  const keyAfter = moduleBuildKey({
    constructionId: after.constructionId,
    revision: after.constructionRevision,
    moduleId: distant[0].id,
    contentHash: afterMap.get(distant[0].id).contentHash,
    requestedBand: 'near',
  });
  assert.notEqual(keyAfter, keyBefore, 'an edit must force a rebuild through the revision');
});

// ---------------------------------------------------------------------------
// 2. Hash soundness
// ---------------------------------------------------------------------------

test('equal contentHash implies byte-identical generated geometry across a representative sweep', () => {
  const lastSegment = baseRecord().path.segments.at(-1).id;
  const profile = (peak) => [
    { segmentId: lastSegment, arcFraction: 0.5, height: 3.5 },
    { segmentId: lastSegment, arcFraction: 0.65, height: 3.5 },
    { segmentId: lastSegment, arcFraction: 0.8, height: peak },
    { segmentId: lastSegment, arcFraction: 0.95, height: 3.5 },
  ];

  const variants = [
    baseRecord(),
    // Revision and material ids are metadata: geometry may not move.
    { ...baseRecord(), revision: 9 },
    { ...baseRecord(), style: { key: 'coursed-rubble', version: 1, materials: { stone: 'granite-masonry', mortar: null, roof: null } } },
    // Geometry-affecting inputs must move the hash.
    baseRecord({ seed: 12 }),
    baseRecord({ thickness: 1.1 }),
    baseRecord({ styleKey: 'rounded-fieldstone' }),
    baseRecord({ top: { style: 'flat', base: 3.5, profile: profile(5) } }),
    baseRecord({ top: { style: 'flat', base: 3.5, profile: profile(6) } }),
  ].map((record) => normalizeConstructionRecord(record));

  const byHash = new Map();
  let moduleCount = 0;
  for (const record of variants) {
    const planned = planConstruction(record, { maxModuleLength: 8 });
    for (const module of planned.modules) {
      moduleCount += 1;
      const entry = byHash.get(module.contentHash);
      if (entry) entry.push({ record, module });
      else byHash.set(module.contentHash, [{ record, module }]);
    }
  }

  assert.ok(moduleCount > 40, `sweep must cover many modules, got ${moduleCount}`);
  const shared = [...byHash.values()].filter((group) => group.length > 1);
  assert.ok(shared.length > 0, 'the sweep must actually share hashes to be non-vacuous');
  assert.notEqual(byHash.size, moduleCount, 'the sweep must also produce distinct hashes');

  let compared = 0;
  for (const group of shared) {
    const reference = moduleGeometryFingerprint(group[0].record, group[0].module);
    for (const { record, module } of group.slice(1)) {
      assert.equal(
        moduleGeometryFingerprint(record, module),
        reference,
        `${module.id} shares a hash but not its geometry`,
      );
      compared += 1;
    }
  }
  assert.ok(compared > 0, 'at least one shared hash must have been compared');
});

test('an upstream insert does not re-roll or re-hash distant module stones', () => {
  // The exact shape defect #2 had: the per-module seed used to be the module's
  // index in the flat module array, so splitting an early segment silently
  // re-rolled every later module while its hash stayed put.
  const source = baseRecord({ lastAnchorX: 40 });
  const splitSegment = source.path.segments[0].id;
  const options = { maxModuleLength: 5 };
  const before = planConstruction(source, options);
  const downstream = new Set(source.path.segments.slice(2).map(({ id }) => id));

  const store = storeWith(source);
  executeConstructionCommand(store, {
    type: 'insert_anchor',
    constructionId: 'construction-1',
    segmentId: splitSegment,
    t: 0.5,
  });
  const after = planConstruction(store.get('construction-1'), options);

  const beforeMap = moduleMap(before);
  const beforeGeometry = new Map(before.modules.map((m) => [m.id, m.placements]));
  let compared = 0;
  for (const module of after.modules) {
    if (!downstream.has(module.segmentId)) continue;
    const original = beforeMap.get(module.id);
    assert.ok(original, `${module.id} lost its stable id`);
    assert.equal(module.contentHash, original.contentHash, `${module.id} hash was re-rolled`);
    assertSameGeometry(module.placements, beforeGeometry.get(module.id), 1e-9, `${module.id}`);
    compared += 1;
  }
  assert.ok(compared >= 4, `expected several downstream modules, got ${compared}`);
});

// ---------------------------------------------------------------------------
// 3. LOD agreement
// ---------------------------------------------------------------------------

