import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import { installVariants } from '../src/editor/stylized/VariantInstallation.js';
import { StylizedRockView } from '../src/editor/stylized/StylizedRockView.js';
import { StylizedBushView } from '../src/editor/stylized/StylizedBushView.js';
import { StylizedGroundDetailView } from '../src/editor/stylized/StylizedGroundDetailView.js';
import { StylizedVariantResidency } from '../src/editor/stylized/StylizedVariantResidency.js';

function fixture(t, kind) {
  const config = yaml.load(readFileSync(new URL('../editor.config.yaml', import.meta.url), 'utf8')).stylizedSurface;
  config.rocks.perChunk = 1; config.bushes.perChunk = 1;
  const terrainView = { scene: new THREE.Scene(), getCanonicalHeight: () => 0,
    worldStore: { chunkSize: 64, tileSize: 2, generatorConfig: { seed: 7 } } };
  const options = { config, terrainView, revisionTracker: { signature: () => '' } };
  const create = () => kind === 'rock' ? new StylizedRockView(options)
    : kind === 'bush' ? new StylizedBushView(options)
      : new StylizedGroundDetailView({ ...options, layerName: 'groundDetail', priorityChannel: 41,
        layerConfig: { enabled: true, residentRadius: 0, perChunk: 1, castShadow: false } });
  const view = create(), reference = create();
  const scene = new THREE.Group(), geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial();
  for (let i = 0; i < 3; i++) {
    const mesh = new THREE.Mesh(geometry, material); mesh.name = `part${i}`;
    mesh.position.set(i * 3, i, 0); scene.add(mesh);
  }
  const variants = [{ scene, definition: { id: 'test', scene: 'test.glb', scale: 1, tileIds: [4],
    prototypeGroups: [['part0'], ['part1', 'part2']] } }];
  t.after(() => { view.dispose(); reference.dispose(); geometry.dispose(); material.dispose(); });
  return { view, reference, variants, geometry };
}

for (const kind of ['rock', 'bush', 'detail']) test(`${kind} installation yields and publishes unchanged geometry and registries atomically`, t => {
  const { view, reference, variants } = fixture(t, kind);
  reference.appendVariants(variants);
  const arrays = [view.prototypes, view.meshes, view.prototypeBiomeRules];
  const job = installVariants(view, variants);
  let steps = 0;
  for (;;) {
    const result = job.next(); steps++;
    if (result.done) break;
    assert.equal(view.prototypes.length, 0);
    assert.equal(view.meshes.length, 0);
    assert.equal(view.root.children.length, 0);
    assert.equal(view.prototypeIndicesByAsset.size, 0);
    assert.ok(steps < 200);
  }
  assert.ok(steps > 10);
  assert.equal(view.prototypes, arrays[0]); assert.equal(view.meshes, arrays[1]);
  assert.equal(view.prototypeBiomeRules, arrays[2]);
  assert.equal(view.prototypes.length, reference.prototypes.length);
  assert.deepEqual(view.prototypeBiomeRules, reference.prototypeBiomeRules);
  assert.deepEqual(view.prototypeIndicesByAsset, reference.prototypeIndicesByAsset);
  assert.equal(view.root.children.length, reference.root.children.length);
  const parts = value => value.flatMap(part => Array.isArray(part) ? part : [part]);
  const actual = parts(view.prototypes), expected = parts(reference.prototypes);
  for (let i = 0; i < actual.length; i++) {
    for (const name of Object.keys(expected[i].geometry.attributes)) {
      assert.deepEqual(actual[i].geometry.attributes[name].array, expected[i].geometry.attributes[name].array);
    }
    assert.equal(actual[i].material.alphaTest, expected[i].material.alphaTest);
    assert.equal(actual[i].material.side, expected[i].material.side);
  }
});

test('bush instance colors preserve seed variation and leave canopy shading to the material', t => {
  const { view } = fixture(t, 'bush');
  const placement = { x: 16, z: -12, height: 0, rotationY: 0, scale: 1, priority: 0.5, tileId: 6 };
  const sample = t.mock.fn(() => ({ patchCoverage: 1 }));
  view.forestFieldProvider = () => ({ sample });
  const shaded = view.instanceRows.placementRows(placement).appearance;
  assert.equal(shaded.seed, 0.5);
  assert.equal(shaded.colorVariation, 1);
  assert.equal(sample.mock.callCount(), 0);
  assert.equal(view.instanceRows.placementRows({ ...placement, priority: 0 }).appearance.colorVariation, 0.84);
});

for (const kind of ['rock', 'bush']) test(`cancelled ${kind} installation disposes extracted geometry without changing the live view`, t => {
  const { view, variants } = fixture(t, kind);
  const created = [], clone = THREE.BufferGeometry.prototype.clone;
  t.mock.method(THREE.BufferGeometry.prototype, 'clone', function () {
    const geometry = clone.call(this);
    const record = { geometry, disposed: false };
    geometry.addEventListener('dispose', () => { record.disposed = true; });
    created.push(record); return geometry;
  });
  const job = installVariants(view, variants);
  for (let step = 0; step < 10; step++) job.next();
  assert.ok(created.length);
  // Run past the procedural (fractured rock / winter flora) prototypes, which are built in-job.
  for (let step = 0; step < 30; step++) job.next();
  job.return();
  assert.ok(created.every(record => record.disposed));
  assert.equal(view.prototypes.length, 0);
  assert.equal(view.root.children.length, 0);
});

test('a rock install cancelled just before publication leaves ellipses and snow caps untouched', t => {
  const { view, reference, variants } = fixture(t, 'rock');
  const count = installVariants(reference, variants);
  let steps = 0;
  while (!count.next().done) steps++;
  assert.equal(reference.prototypeEllipses.length, reference.prototypes.length);
  assert.equal(reference.snowCapMeshes.length, reference.prototypes.length);
  // The last yield comes after the whole job has run, just before publication.
  const job = installVariants(view, variants);
  for (let step = 0; step < steps; step++) job.next();
  job.return();
  assert.equal(view.prototypes.length, 0);
  assert.equal(view.prototypeEllipses.length, 0);
  assert.equal(view.snowCapGeometries.length, 0);
  assert.equal(view.snowCapMeshes.length, 0);
});

test('variant residency retains an unfinished job across deadlines and cancels it on disposal', () => {
  let steps = 0, published = false, closed = false;
  const layer = { id: 'test', *apply() {
    try { for (let i = 0; i < 5; i++) { steps++; yield; } published = true; return []; }
    finally { closed = true; }
  } };
  const residency = new StylizedVariantResidency({ terrainView: {}, layers: [layer] });
  residency.pendingApplies.push({ layer, definition: { scene: 'test.glb' }, scene: {}, id: 'test|test' });
  let deadline = 2;
  residency.pumpApplies(() => steps >= deadline);
  assert.equal(steps, 2); assert.equal(published, false);
  assert.equal(residency.getPreparationStatus().pending, 1);
  deadline = 4;
  residency.pumpApplies(() => steps >= deadline);
  assert.equal(steps, 4); assert.equal(published, false);
  residency.dispose();
  assert.equal(closed, true); assert.equal(published, false);
  assert.equal(residency.getPreparationStatus().pending, 0);
});

test('leaving a biome rolls back the active install before releasing its lease', () => {
  const events = [];
  const layer = { requiredKeys: new Set(), urgentKeys: new Set(), *apply() {
    try { yield; events.push('published'); }
    finally { events.push('rollback'); }
  } };
  const residency = new StylizedVariantResidency({ terrainView: {}, layers: [layer], manageRequests: true });
  const id = 'rock|near';
  residency.requested.add(id);
  residency.pendingApplies.push({ layer, definition: { scene: 'near.glb' }, id, key: 'near',
    lease: { release: () => events.push('release') } });
  residency.pumpApplies(() => true);
  residency.updateRequestPriorities();
  assert.deepEqual(events, ['rollback', 'release']);
  assert.equal(residency.requested.has(id), false);
  assert.equal(residency.getPreparationStatus().pending, 0);
});

test('failed installs release after cleanup and successful installs transfer the lease', () => {
  const events = [];
  const lease = { release: () => events.push('release') };
  const failure = { *apply() {
    try { throw new Error('Broken variant'); }
    finally { events.push('rollback'); }
  } };
  const success = { apply: () => [], retainLease: actual => events.push(actual) };
  const residency = new StylizedVariantResidency({ terrainView: {}, layers: [failure, success] });
  residency.pendingApplies.push({ layer: failure, definition: { scene: 'broken.glb' }, lease, id: 'broken' });
  residency.pendingApplies.push({ layer: success, definition: { scene: 'good.glb' }, lease, id: 'good' });
  residency.pumpApplies();
  residency.pumpApplies();
  assert.deepEqual(events, ['rollback', 'release', lease]);
  assert.deepEqual(residency.getPreparationStatus().errors, ['broken']);
});

test('failed material extraction leaves the live registry and existing renderers intact', t => {
  const { view, variants } = fixture(t, 'detail');
  view.appendVariants(variants);
  const prototypes = view.prototypes.slice(), meshes = view.meshes.slice();
  const indices = new Map(view.prototypeIndicesByAsset);
  const broken = { ...variants[0], definition: { ...variants[0].definition, id: 'broken' } };
  broken.scene.children[2].material = null;
  const job = installVariants(view, [broken]);
  assert.throws(() => { while (!job.next().done) { /* exercise all pre-publication slices */ } }, /without a material/);
  assert.deepEqual(view.prototypes, prototypes);
  assert.deepEqual(view.meshes, meshes);
  assert.deepEqual(view.prototypeIndicesByAsset, indices);
  assert.equal(view.root.children.length, meshes.flat().length);
});

test('a staged rock install sizes snow caps for the same rocks as the near meshes', t => {
  const { view, reference, variants } = fixture(t, 'rock');
  reference.appendVariants(variants);
  const job = installVariants(view, variants);
  while (!job.next().done) { /* publish */ }
  assert.equal(view.snowCapCapacity, reference.snowCapCapacity);
  assert.equal(view.snowCapCapacity, view.meshes[0][0].instanceMatrix.count);
});

for (const kind of ['rock', 'bush']) test(`${kind} procedural prototypes install once across published installs`, t => {
  const { view, variants } = fixture(t, kind);
  const run = list => { const job = installVariants(view, list); while (!job.next().done) { /* publish */ } };
  run(variants);
  const after = view.prototypes.length;
  run([{ ...variants[0], definition: { ...variants[0].definition, id: 'second', scene: 'second.glb' } }]);
  // The second install adds its three authored meshes only, not the procedural set again.
  assert.equal(view.prototypes.length - after, 3);
});

// Models install in the order they finish loading. A pick that followed that order planted a termite
// mound in one run where bones lay in the next (2026-12-24).
for (const kind of ['rock', 'bush', 'detail']) test(`${kind}: what grows where does not depend on which model loaded first`, t => {
  const { view, reference, variants } = fixture(t, kind);
  const named = ['bones', 'mound', 'stump'].map(id => ({ ...variants[0], definition: { ...variants[0].definition, id } }));
  for (const variant of named) view.appendVariants([variant]);
  for (const variant of [...named].reverse()) reference.appendVariants([variant]);
  const selector = target => target.prototypeIndexForRoll ?? target.createPrototypeSelector?.();
  const assetAt = (target, ...at) => {
    const index = selector(target)(...at);
    for (const [asset, indices] of target.prototypeIndicesByAsset) if (indices.includes(index)) return `${asset}:${indices.indexOf(index)}`;
    return assert.fail(`prototype ${index} belongs to no asset`);
  };
  const seen = new Set();
  for (let step = 0; step < 200; step++) {
    const at = [(step * 0.618) % 1, 4, step * 7.3, step * -11.9], asset = assetAt(view, ...at);
    assert.equal(assetAt(reference, ...at), asset);
    seen.add(asset);
  }
  assert.ok(seen.size >= 4, 'the pieces are mixed');
});

test('a rock of a geological family keeps its smooth shape, draws its lighter one far off and stands without the fractured set', t => {
  const { view, variants: [{ scene }] } = fixture(t, 'rock');
  view.config.rocks.fractured = false;
  view.appendVariants([{ scene, definition: { id: 'lab', scene: 'lab.glb', scale: 1, tileIds: [4], family: 'mossyBasalt',
    flatShading: false, rootNames: ['part0'], farRootNames: ['part1'] } }]);
  assert.equal(view.prototypes.length, 1);
  assert.equal(view.prototypes[0].material.flatShading, false);
  assert.equal(view.proxyPrototypes.length, 1);
  assert.notDeepEqual(view.proxyPrototypes[0][0].geometry, view.prototypes[0].geometry);
  assert.ok(view.proxyPrototypes[0][0].geometry.attributes.snowNormal, 'the far shape takes snow as the near one does');
});
