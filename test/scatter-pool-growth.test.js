import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';
import { completeIterator } from '../src/editor/stylized/ResumableIterator.js';
import { StylizedBushView } from '../src/editor/stylized/StylizedBushView.js';
import { StylizedGroundDetailView } from '../src/editor/stylized/StylizedGroundDetailView.js';
import { installVariants } from '../src/editor/stylized/VariantInstallation.js';
import { InstanceLodRows } from '../src/editor/stylized/lod/InstanceLodRows.js';
import { SCATTER_START_CAPACITY } from '../src/editor/stylized/lod/ScatterInstanceRows.js';

const BUDGET = { canPublish: () => true, remainingUploadBytes: () => Infinity, recordUpload() {} };
const FULL = 1600;

/** A real view holding installed prototypes, whose chunks are whatever `chunks` says. */
function fixture(t, kind, { staged = false, visibility = false } = {}) {
  const config = structuredClone(yaml.load(readFileSync(new URL('../editor.config.yaml', import.meta.url), 'utf8')).stylizedSurface);
  config.bushes.perChunk = FULL / 25;
  config.lod.bush = { ...config.lod.bush, meshRadius: 1, proxyRadius: 1 };
  config.enhancements = { ...config.enhancements, detailVisibility: visibility };
  const origin = { x: 0, z: 0 };
  const terrainView = { scene: new THREE.Scene(), getCanonicalHeight: () => 0, tileMap: null,
    floatingOrigin: { getState: () => origin }, worldStore: { chunkSize: 64, tileSize: 2, generatorConfig: { seed: 7 } } };
  const options = { config, terrainView, revisionTracker: { signature: () => '' } };
  const view = kind === 'bush' ? new StylizedBushView(options)
    : new StylizedGroundDetailView({ ...options, layerName: 'groundDetail', priorityChannel: 41,
      layerConfig: { enabled: true, residentRadius: 1, perChunk: Math.ceil(FULL / 9), castShadow: false } });
  const scene = new THREE.Group(), geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial();
  for (let index = 0; index < 2; index++) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `part${index}`;
    scene.add(mesh);
  }
  // The staged install is how the game adds prototypes; anything it fails to publish is lost here too.
  const install = installVariants(view, [{ scene, definition: { id: 'test', scene: 'test.glb', scale: 1, tileIds: [4],
    prototypeGroups: [['part0'], ['part1']] } }]);
  while (!install.next().done);
  if (staged) view.sceneryPublicationBudget = BUDGET;
  const chunks = new Map();
  view.manifestForChunk = (chunkX, chunkZ) => chunks.get(`${chunkX}:${chunkZ}`) ?? EMPTY;
  const near = [{ band: 'near', fade: 1, ditherDirection: 1 }];
  const entries = [];
  for (let chunkZ = -1; chunkZ <= 1; chunkZ++) for (let chunkX = -1; chunkX <= 1; chunkX++) entries.push({ chunkX, chunkZ, representations: near });
  const iterate = () => kind === 'bush' ? view.iterateRebuild({ chunkX: 0, chunkZ: 0 }, 1, { entries }, null)
    : view.iterateRebuild({ chunkX: 0, chunkZ: 0 });
  t.after(() => { view.dispose(); geometry.dispose(); material.dispose(); });
  return { view, chunks, iterate, rebuild: () => completeIterator(iterate()), representations: near };
}

const EMPTY = Object.freeze([]);
// Compare meshes with `assert.ok(a === b)`: a failed `assert.equal` prints both, and each holds the whole scene.
const plants = (count, first, prototypeIndex = 0) => Array.from({ length: count }, (_, index) => ({
  x: first + index, z: 0, height: 0, groundFitHeight: 0, scale: 1, rotationY: 0, priority: 0.5, tileId: 4, prototypeIndex,
}));
const drawnX = mesh => Array.from({ length: mesh.count }, (_, row) => Math.round(mesh.instanceMatrix.array[row * 16 + 12])).sort((a, b) => a - b);
const capacities = parts => parts.map(mesh => mesh.instanceMatrix.count);

for (const kind of ['bush', 'detail']) {
  for (const staged of [false, true]) {
    const mode = `${kind}, ${staged ? 'staged' : 'direct'}`;

    test(`${mode}: growing keeps every plant of the chunks that did not change`, t => {
      const { view, chunks, rebuild } = fixture(t, kind, { staged });
      assert.ok(view.meshes.every(parts => capacities(parts).every(capacity => capacity === SCATTER_START_CAPACITY)));
      const children = view.root.children.length, other = view.meshes[1], before = view.meshes[0];
      chunks.set('0:0', plants(1000, 0)).set('-1:0', plants(5, 5000, 1));
      rebuild();
      assert.ok(view.meshes[0] === before, 'a pool that fits does not grow');
      const dropped = PerfCounters.get('stylizedInstancesDroppedByCapacity');
      chunks.set('1:0', plants(500, 1000));
      rebuild();
      assert.ok(view.meshes[0] !== before, 'an overflowing pool grows');
      for (const mesh of view.meshes[0]) {
        assert.equal(mesh.instanceMatrix.count, Math.min(2048, view.maxInstances()));
        assert.deepEqual(drawnX(mesh), Array.from({ length: 1500 }, (_, index) => index));
        assert.ok(mesh.visible && mesh.parent === view.root);
        assert.ok(mesh.boundingSphere.radius > 700, `bounds hold every plant, not ${mesh.boundingSphere.radius} m`);
        // The other per-instance attributes must be written too, not left at their defaults.
        const dither = mesh.geometry.getAttribute('instanceDither').array;
        assert.ok(Array.from({ length: 1500 }, (_, row) => dither[row * 3]).every(fade => fade === 1));
      }
      assert.ok(view.meshes[1] === other, 'other prototypes keep their meshes');
      assert.deepEqual(drawnX(other[0]), [5000, 5001, 5002, 5003, 5004]);
      assert.ok(before.every(mesh => mesh.parent === null));
      assert.equal(view.root.children.length, children);
      assert.equal(PerfCounters.get('stylizedInstancesDroppedByCapacity'), dropped);
    });

    test(`${mode}: later edits to a grown pool still write only their rows`, t => {
      const { view, chunks, rebuild } = fixture(t, kind, { staged });
      chunks.set('0:0', plants(1000, 0)).set('1:0', plants(500, 1000));
      rebuild();
      const grown = view.meshes[0];
      chunks.delete('1:0');
      rebuild();
      assert.ok(view.meshes[0] === grown, 'a grown pool does not shrink');
      assert.deepEqual(drawnX(grown[0]), Array.from({ length: 1000 }, (_, index) => index));
      grown[0].instanceMatrix.clearUpdateRanges();
      chunks.set('0:1', plants(3, 2000));
      rebuild();
      assert.equal(grown[0].count, 1003);
      const uploaded = grown[0].instanceMatrix.updateRanges.reduce((total, range) => total + range.count, 0);
      assert.equal(uploaded, 3 * 16, 'only the three new rows are uploaded');
    });

    test(`${mode}: a rebuild cancelled while growing keeps the old plants and leaks nothing`, t => {
      const steps = (() => {
        const sample = fixture(t, kind, { staged });
        sample.chunks.set('0:0', plants(1000, 0));
        sample.rebuild();
        sample.chunks.set('1:0', plants(500, 1000));
        let count = 0;
        for (const iterator = sample.iterate(); !iterator.next().done; count++);
        assert.equal(sample.view.meshes[0][0].count, 1500);
        return count;
      })();
      const { view, chunks, rebuild, iterate } = fixture(t, kind, { staged });
      chunks.set('0:0', plants(1000, 0));
      rebuild();
      const kept = view.meshes[0], children = view.root.children.length;
      chunks.set('1:0', plants(500, 1000));
      // Growth happens near the end: the steps before it only read manifests.
      for (let stop = Math.max(1, steps - 60); stop <= steps; stop++) {
        const iterator = iterate();
        for (let step = 0; step < stop; step++) iterator.next();
        iterator.return();
        assert.ok(view.meshes[0] === kept, `stopped after ${stop} of ${steps}`);
        assert.ok(kept.every(mesh => mesh.count === 1000 && mesh.visible && mesh.parent === view.root));
        assert.equal(view.root.children.length, children, `stopped after ${stop} of ${steps}`);
      }
      rebuild();
      assert.equal(view.meshes[0][0].count, 1500);
      assert.deepEqual(drawnX(view.meshes[0][0]), Array.from({ length: 1500 }, (_, index) => index));
    });
  }
}

for (const kind of ['bush', 'detail']) test(`${kind}, direct: a rebuild cancelled between two growing prototypes discards the first`, t => {
  const { view, chunks, rebuild, iterate } = fixture(t, kind);
  chunks.set('0:0', [...plants(1000, 0), ...plants(1000, 5000, 1)]);
  rebuild();
  const kept = view.meshes.slice(), children = view.root.children.length;
  chunks.set('1:0', [...plants(100, 1000), ...plants(100, 6000, 1)]);
  const iterator = iterate();
  // Only the first replacement exists: the rebuild is paused before it creates the second.
  while (view.root.children.length === children) assert.equal(iterator.next().done, false);
  assert.ok(view.root.children.length < children + view.meshes.flat().length);
  iterator.return();
  assert.equal(view.root.children.length, children);
  assert.ok(view.meshes.every((parts, index) => parts === kept[index]));
  assert.ok(kept.flat().every(mesh => mesh.parent === view.root));
  // Bushes also have procedural prototypes, which this test leaves empty.
  assert.ok(kept.slice(0, 2).flat().every(mesh => mesh.count === 1000 && mesh.visible));
});

test('bush proxies grow on their own, and a plant can move between bands as they do', t => {
  const { view, chunks, rebuild, representations } = fixture(t, 'bush');
  chunks.set('0:0', plants(1000, 0)).set('1:0', plants(500, 1000));
  representations[0] = { band: 'proxy', fade: 1, ditherDirection: 1 };
  const near = view.meshes[0];
  rebuild();
  assert.ok(view.meshes[0] === near, 'the near pool does not grow');
  assert.equal(near[0].count, 0);
  assert.deepEqual(drawnX(view.proxyMeshes[0][0]), Array.from({ length: 1500 }, (_, index) => index));
  representations[0] = { band: 'near', fade: 1, ditherDirection: 1 };
  rebuild();
  assert.equal(view.proxyMeshes[0][0].count, 0);
  assert.deepEqual(drawnX(view.meshes[0][0]), Array.from({ length: 1500 }, (_, index) => index));
});

for (const staged of [false, true]) test(`detail culling, ${staged ? 'staged' : 'direct'}: a rebuild publishes its rows through the selection, and grows the pool`, t => {
  const { view, chunks, rebuild } = fixture(t, 'detail', { visibility: true, staged });
  assert.ok(view.visibility, 'the fixture must enable detail culling');
  chunks.set('0:0', plants(1000, 0));
  rebuild();
  assert.equal(view.meshes[0][0].count, 1000);
  chunks.set('1:0', plants(500, 1000));
  rebuild();
  assert.deepEqual(drawnX(view.meshes[0][0]), Array.from({ length: 1500 }, (_, index) => index));
  // Looking along +x from the start of the row: what lies behind is resident but not submitted.
  const camera = new THREE.PerspectiveCamera(60, 1.5, 0.1, 300);
  camera.position.set(700, 0, 0);
  camera.lookAt(701, 0, 0);
  view.visibility.update(camera);
  const shown = drawnX(view.meshes[0][0]);
  assert.ok(shown[0] >= 690 && shown.at(-1) <= 1010 && shown.length > 290, `${shown[0]} to ${shown.at(-1)}`);
  assert.equal(PerfCounters.get('groundDetailVisibilityEligible'), 1500);
  chunks.delete('1:0');
  rebuild();
  assert.ok(drawnX(view.meshes[0][0]).at(-1) === 999, 'a rebuild leaves with its own rows published');
});

test('countAfter predicts each band exactly', () => {
  const rows = new InstanceLodRows(['near', 'proxy']);
  const ids = Array.from({ length: 6 }, () => ({}));
  const row = (id, band) => ({ objectId: id, band, matrix: {}, quantizedFade: 1, ditherDirection: 1 });
  const apply = changes => {
    const expected = ['near', 'proxy'].map(band => rows.countAfter(band, changes));
    rows.patch(changes, 0);
    assert.deepEqual(expected, [rows.buckets.near.length, rows.buckets.proxy.length]);
  };
  apply(new Map(ids.slice(0, 4).map(id => [id, [row(id, 'near')]])));
  // Change, move between bands, cross-fade, remove, remove something absent, and add.
  apply(new Map([[ids[0], [row(ids[0], 'near')]], [ids[1], [row(ids[1], 'proxy')]],
    [ids[2], [row(ids[2], 'near'), row(ids[2], 'proxy')]], [ids[3], []], [ids[4], []], [ids[5], [row(ids[5], 'proxy')]]]));
  assert.deepEqual([rows.buckets.near.length, rows.buckets.proxy.length], [2, 3]);
});
